#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { tagRulesPath } from '../src/lib/tag-rules.mjs';
import { startServer } from './tags/server.mjs';
import { createWorkspace } from './tags/workspace.mjs';

const HELP = `
用法：
  npm run tags                    打开标签面板（浏览器），合并重复、处理孤篇、补推荐标签
  npm run tags -- --check         只在终端列出问题，不修改文件

选项：
  --dir "D:/笔记/博客"            指定文章目录（默认 src/content/posts）
  --port 4330                     指定端口（被占用时自动换一个）
  --no-open                       不自动打开浏览器
  -h, --help                      显示本帮助
`.trim();

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  // 打不开浏览器（如远程终端）没关系，地址已经打印出来了
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function printReport(state) {
  const names = (tags) => tags.map((t) => `${t.name}（${t.count}）`).join(' / ');
  const section = (title, lines) => lines.length > 0 && console.log(`\n${title}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  const untagged = state.posts.filter((p) => p.tags.length === 0);

  console.log(`[tags] ${state.posts.length} 篇文章，${state.tags.length} 个标签`);
  section('疑似重复', state.groups.map((g) => `${names(g.tags)}  ${g.reason}`));
  section('文章里还写着旧名或重复标签', state.pending.map((p) => `${p.file}：${p.from.join('、')} -> ${p.to.join('、')}`));
  section(
    '只有一篇文章的标签',
    state.orphans.map((o) => `${o.tag}  《${o.title}》${o.into[0] ? `，可并入「${o.into[0]}」` : ''}`),
  );
  section(
    '没有标签的文章',
    untagged.map((p) => `${p.file}${p.suggest.length > 0 ? `  推荐：${p.suggest.map((s) => s.tag).join('、')}` : ''}`),
  );
  section('front-matter 有误，已跳过', state.broken.map((b) => `${b.file}：${b.error}`));

  if (state.groups.length + state.pending.length + state.orphans.length + untagged.length + state.broken.length === 0) {
    console.log('[tags] 没有要整理的标签。');
  } else {
    console.log('\n[tags] 运行 "npm run tags" 打开面板处理。');
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      port: { type: 'string', default: '4330' },
      check: { type: 'boolean', default: false },
      'no-open': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }

  const postsDir = resolve(process.cwd(), values.dir ?? 'src/content/posts');
  if (!existsSync(postsDir)) throw new Error(`找不到文章目录：${postsDir}`);
  const rulesPath = tagRulesPath();
  const workspace = createWorkspace({ postsDir, rulesPath });

  if (values.check) {
    printReport(workspace.getState());
    return;
  }
  const url = await startServer({ workspace, postsDir, rulesPath, port: Number(values.port) });
  console.log(`[tags] 标签面板：${url}\n[tags] 文章目录：${postsDir}\n[tags] 用完按 Ctrl+C 关闭`);
  if (!values['no-open']) openBrowser(url);
}

main().catch((err) => {
  console.error(`错误：${err.message}`);
  process.exit(1);
});
