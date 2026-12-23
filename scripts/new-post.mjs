#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { collectExistingAbbrlinks, formatAbbrlinkYaml, generateUniqueAbbrlink } from '../src/lib/abbrlink.mjs';
import { createTagResolver, loadTagRules, resolveTags } from '../src/lib/tag-rules.mjs';

function formatLocalDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function sanitizeFileName(title) {
  return title
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim();
}

function yamlQuoteIfNeeded(val) {
  const s = String(val);
  if (/[:#[\]{}&*!|>'"%@`]|^\s|\s$/.test(s) || s === '') {
    return JSON.stringify(s);
  }
  return s;
}

function printHelp() {
  console.log(`
用法：
  npm run new -- "文章标题" [选项]
  npm run new                     （不带参数时进入交互式问答向导）

常用选项：
  -t, --tags "标签1,标签2"     预设标签（逗号或中文顿号/逗号分隔）
  -c, --cover "https://..."    设置 5:2 宽幅头图 URL
  -d, --draft                  标记为草稿（draft: true，暂不发布到线上）
  --top                        置顶文章（top: true）
  --reprint                    附带「转载」自定义版权模板
  --translation                附带「翻译」自定义版权模板
  --author "原作者"            配合转载/翻译使用
  --source "来源名称"          配合转载/翻译使用
  --url "https://..."          原文链接（配合转载/翻译使用）
  -f, --file "自定义文件名"    手动指定 .md 文件名（默认与标题一致）
  -h, --help                   显示本帮助

示例：
  npm run new -- "周末笔记" -t "生活,随笔"
  npm run new -- "好文转载" --reprint --author "原作者" --url "https://example.com/post"
`.trim());
}

function parseArgs(argv) {
  const opts = {
    title: '',
    tags: [],
    cover: '',
    draft: false,
    top: false,
    copyrightType: '',
    author: '',
    source: '',
    sourceUrl: '',
    file: '',
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => (i + 1 < argv.length ? argv[++i] : '');
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-t' || a === '--tags') {
      opts.tags.push(
        ...next()
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (a === '-c' || a === '--cover') opts.cover = next().trim();
    else if (a === '-d' || a === '--draft') opts.draft = true;
    else if (a === '--top') opts.top = true;
    else if (a === '--reprint') opts.copyrightType = 'reprint';
    else if (a === '--translation') opts.copyrightType = 'translation';
    else if (a === '--author') opts.author = next().trim();
    else if (a === '--source') opts.source = next().trim();
    else if (a === '--url' || a === '--source-url') opts.sourceUrl = next().trim();
    else if (a === '-f' || a === '--file') opts.file = next().trim();
    else if (!a.startsWith('-')) positional.push(a);
  }
  opts.title = positional.join(' ').trim();
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!opts.title) {
    if (!input.isTTY) {
      console.error('错误：请提供文章标题，例如：npm run new -- "我的新文章"');
      process.exit(1);
    }
    const rl = createInterface({ input, output });
    try {
      opts.title = (await rl.question('文章标题（必填）: ')).trim();
      if (!opts.title) {
        console.log('已取消：标题不能为空。');
        return;
      }
      const rawTags = (await rl.question('标签（可选，逗号分隔，如 随笔,技术）: ')).trim();
      if (rawTags) {
        opts.tags = rawTags
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      const typeAns = (await rl.question('文章类型（回车=原创 / r=转载 / t=翻译）: ')).trim().toLowerCase();
      if (typeAns === 'r' || typeAns === 'reprint') {
        opts.copyrightType = 'reprint';
        opts.author = (await rl.question('原作者名: ')).trim();
        opts.source = (await rl.question('来源名称（可选）: ')).trim();
        opts.sourceUrl = (await rl.question('原文链接（可选）: ')).trim();
      } else if (typeAns === 't' || typeAns === 'translation') {
        opts.copyrightType = 'translation';
        opts.author = (await rl.question('原作者名: ')).trim();
        opts.source = (await rl.question('来源名称（可选）: ')).trim();
        opts.sourceUrl = (await rl.question('原文链接（可选）: ')).trim();
      }
      const draftAns = (await rl.question('先存为草稿？(y/N): ')).trim().toLowerCase();
      opts.draft = draftAns === 'y' || draftAns === 'yes';
    } finally {
      rl.close();
    }
  }

  // 写了旧名的标签直接换成正式名
  opts.tags = resolveTags(opts.tags, createTagResolver(loadTagRules()));

  const postsDir = resolve(process.cwd(), 'src', 'content', 'posts');
  mkdirSync(postsDir, { recursive: true });

  const dateStr = formatLocalDate(new Date());
  const existingSet = new Set(Array.from(collectExistingAbbrlinks(postsDir).keys(), (k) => k.toLowerCase()));
  const abbrlink = generateUniqueAbbrlink({
    title: opts.title,
    date: dateStr,
    existingSet,
  });

  const baseName = sanitizeFileName(opts.file.replace(/\.mdx?$/i, '') || opts.title) || abbrlink;
  const targetPath = resolve(postsDir, `${baseName}.md`);
  if (existsSync(targetPath)) {
    console.error(`错误：文件已存在 -> ${targetPath}`);
    console.error('可用 --file "其他文件名" 指定不重名的文件名。');
    process.exit(1);
  }

  const lines = ['---', `title: ${yamlQuoteIfNeeded(opts.title)}`, `date: ${dateStr}`, `abbrlink: ${formatAbbrlinkYaml(abbrlink)}`];

  if (opts.tags.length > 0) {
    lines.push('tags:');
    for (const tag of opts.tags) {
      lines.push(`  - ${yamlQuoteIfNeeded(tag)}`);
    }
  } else {
    lines.push('tags: []');
  }

  if (opts.cover) lines.push(`cover: ${opts.cover}`);
  if (opts.top) lines.push('top: true');
  if (opts.draft) lines.push('draft: true');

  if (opts.copyrightType) {
    lines.push('copyright:');
    lines.push(`  type: ${opts.copyrightType}`);
    lines.push(`  author: ${yamlQuoteIfNeeded(opts.author || '原作者名')}`);
    if (opts.source) lines.push(`  source: ${yamlQuoteIfNeeded(opts.source)}`);
    else lines.push('  # source: 原文来源名称');
    if (opts.sourceUrl) lines.push(`  sourceUrl: ${opts.sourceUrl}`);
    else lines.push('  # sourceUrl: https://example.com/original-post');
    lines.push('  # license: CC BY-NC-SA 4.0');
    lines.push('  # licenseUrl: https://creativecommons.org/licenses/by-nc-sa/4.0/');
    lines.push('  # notice: 自定义底部说明（可选）');
  }

  lines.push('---', '', '');
  writeFileSync(targetPath, lines.join('\n'), 'utf8');

  console.log(`已创建文章：src/content/posts/${baseName}.md`);
  console.log(`固定短链：${abbrlink}  ->  /posts/${abbrlink}/`);
  if (opts.draft) console.log('当前为草稿（draft: true），正式发布前请删除该行或改为 false。');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
