#!/usr/bin/env node
import { appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { autoTagsPath, formatAutoTags, planTags, readAutoTags, readAutoTagsSafely, saveAutoTags } from '../src/lib/auto-tags.mjs';
import { loadTagRules } from '../src/lib/tag-rules.mjs';
import { classify } from './auto-tags/classify.mjs';
import { createProvider, DEFAULT_MODEL } from './auto-tags/providers.mjs';
import { readPosts } from './tags/read-posts.mjs';

/** 连续失败这么多篇就停下，多半是服务整体不可用，继续只是浪费时间 */
const MAX_FAILURES = 3;

const HELP = `
用法：
  npm run auto-tags                 为没有手写标签的新文章选标签，写入 src/data/auto-tags.json
  npm run auto-tags -- --dry-run    只列出会处理哪些文章，不联网、不修改文件

选项：
  --limit 50           一次最多处理多少篇，剩下的留给下一次
  --minutes 12         最多运行多久，到时间就保存已完成的，剩下的留给下一次
  --reuse 文件.json    先沿用另一份存档里已有的结果（供 GitHub Actions 使用）
  -h, --help           显示本帮助

平时由 .github/workflows/auto-tags.yml 自动运行，不需要手动执行。
环境变量（二选一）：
  Claude           ANTHROPIC_API_KEY，可选 AUTO_TAGS_MODEL（默认 ${DEFAULT_MODEL}）
  OpenAI 兼容接口  AUTO_TAGS_BASE_URL、AUTO_TAGS_API_KEY、AUTO_TAGS_MODEL
`.trim();

/** 发给 AI 的正文：去掉 Obsidian 的 %%隐藏注释%%，它们不会出现在网站上，也不该外传 */
const publicBody = (body) => body.replace(/%%[\s\S]*?%%/g, '').trim();

/** 没选过标签，或选过之后正文长度变化超过一半（如先发草稿再补全）才需要处理 */
function isStale(entry, chars) {
  if (!entry) return true;
  const change = Math.abs(chars - entry.chars);
  return change > 200 && change > entry.chars / 2;
}

function writeOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      limit: { type: 'string', default: '50' },
      minutes: { type: 'string', default: '12' },
      reuse: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) return console.log(HELP);
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit 应为正整数');
  const minutes = Number(values.minutes);
  if (!(minutes > 0)) throw new Error('--minutes 应为正数');
  const deadline = Date.now() + minutes * 60_000;

  const rules = loadTagRules();
  const savePath = autoTagsPath();
  // 存档损坏时直接报错退出，绝不能当成空的重写，否则已有标签会全部丢失
  const entries = readAutoTags(savePath);
  const before = formatAutoTags(entries);

  const { posts: all, broken } = readPosts(resolve(process.cwd(), 'src/content/posts'));
  for (const { file, error } of broken) console.warn(`[auto-tags] 跳过 ${file}：${error}`);
  const posts = all
    .filter((post) => post.data.draft !== true && post.key)
    .map((post) => ({ key: post.key, title: post.title, tags: post.rawTags, body: publicBody(post.body) }));
  let queue = posts.filter((post) => post.tags.length === 0 && isStale(entries[post.key], post.body.length));

  if (values.reuse && existsSync(values.reuse)) {
    // 读不出来就当没有，大不了重新选一次
    const reusable = readAutoTagsSafely(values.reuse);
    queue = queue.filter((post) => {
      if (isStale(reusable[post.key], post.body.length)) return true;
      entries[post.key] = reusable[post.key];
      return false;
    });
  }

  console.log(`[auto-tags] ${posts.length} 篇公开文章，${queue.length} 篇需要选标签`);
  if (values['dry-run']) {
    for (const post of queue) console.log(`  ${post.title}`);
    return;
  }

  const provider = queue.length > 0 ? createProvider(process.env) : null;
  if (provider) console.log(`[auto-tags] 使用 ${provider.name}`);
  let failures = 0;
  let configError = null;
  for (const post of queue.slice(0, limit)) {
    if (Date.now() > deadline) {
      console.warn(`[auto-tags] 已运行 ${minutes} 分钟，剩下的留给下一次`);
      break;
    }
    // 每篇都重新计算词表和提名，后面的文章能沿用前面刚提名的写法
    const { vocabulary, pending } = planTags(posts, rules, entries);
    try {
      const result = await classify(provider, post, { vocabulary, pending, rules });
      entries[post.key] = { ...result, chars: post.body.length };
      failures = 0;
      const note = result.proposed.length > 0 ? `（提名：${result.proposed.join('、')}）` : '';
      console.log(`  ✓ ${post.title} -> ${result.tags.join('、') || '无'}${note}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`::warning::自动标签：《${post.title}》失败，下次运行会重试：${message.replace(/\s+/g, ' ')}`);
      if (provider.isConfigError(err)) configError = err;
      if (++failures >= MAX_FAILURES) {
        console.warn(`[auto-tags] 连续 ${MAX_FAILURES} 篇失败，先停在这里`);
        break;
      }
    }
  }

  const previous = readAutoTags(savePath);
  const changed = Object.keys(entries).filter((key) => JSON.stringify(entries[key]) !== JSON.stringify(previous[key])).length;
  if (formatAutoTags(entries) !== before) saveAutoTags(entries, savePath);
  console.log(`[auto-tags] 更新了 ${changed} 篇`);
  writeOutput('changed', changed);
  // 成功的结果照常保存；密钥、额度这类问题另外标记出来，让工作流失败并发邮件提醒
  writeOutput('config_error', Boolean(configError));
}

main().catch((err) => {
  console.error(`::error::${err.message.replace(/\s+/g, ' ')}`);
  process.exit(1);
});
