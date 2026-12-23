# 写作与配置指南

本主题采用纯静态 Astro 内容集合管理文章，文章目录位于 `src/content/posts/`，可直接使用 Obsidian、VS Code 或任意 Markdown 编辑器打开写作。

## 一、常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run new -- "文章标题"` | 一键生成带模板与唯一 8 位 `abbrlink` 的 `.md` 文件 |
| `npm run new` | 进入中文交互式问答向导（依次填写标题、标签、版权类型、草稿状态） |
| `npm run abbrlink` | 为缺失 `abbrlink` 的文章自动补齐并写回 CRC32 短链（不改动已有短链） |
| `npm run abbrlink -- --check` | 仅检查是否缺失或重复 `abbrlink`，不修改文件 |
| `npm run tags` | 打开标签面板：合并重复标签、处理只有一篇文章的标签、按正文推荐标签 |
| `npm run tags -- --check` | 仅在终端列出标签问题，不修改文件 |
| `npm run auto-tags -- --dry-run` | 列出哪些文章会自动选标签，不联网、不修改文件（平时由 GitHub Actions 自动运行） |
| `npm run dev` | 启动本地预览服务器（`http://localhost:4321`） |
| `npm run check` | TypeScript 与 Astro 模板校验 |
| `npm run build` | 执行纯静态全量构建（输出到 `dist/`） |

## 二、新建文章示例

```bash
# 普通文章
npm run new -- "我的第一篇文章" -t "随笔,技术"

# 带 5:2 宽幅头图
npm run new -- "周末笔记" -t "生活" -c "https://example.com/cover.webp"

# 转载 / 翻译文章（自动生成 copyright 字段）
npm run new -- "好文转载" --reprint --author "原作者" --source "来源站" --url "https://example.com/post"
npm run new -- "译文标题" --translation --author "Author" --url "https://example.com/en"

# 草稿 / 置顶
npm run new -- "草稿文章" --draft
npm run new -- "置顶公告" --top
```

## 三、Front-matter 字段说明

```yaml
---
title: 文章标题                       # 必填：文章标题
date: 2025-01-01 12:00:00            # 必填：发布时间（YYYY-MM-DD HH:mm:ss 或 YYYY-MM-DD）
updated: 2025-01-05                  # 可选：更新日期
abbrlink: 1a2b3c4d                   # 可选：留空时构建/运行自动按 CRC32 生成唯一 8 位短链
tags:                                # 可选：标签列表
  - 随笔
  - 技术
cover: /images/cover.svg             # 可选：5:2 宽幅头图（支持站内路径或外链 URL）
description: 一句话自定义摘要         # 可选：不填则自动截取正文前 140 字
top: false                           # 可选：设为 true 置顶显示在首页最前
draft: false                         # 可选：设为 true 存为草稿，不会构建发布
---
```

### 自定义文末版权卡片（`copyright`）

不填写 `copyright` 时，默认显示 `src/config.ts` 中配置的作者名与许可协议。也可以在文章中覆盖：

```yaml
# 1. 隐藏版权卡片
copyright: false

# 2. 转载文章
copyright:
  type: reprint
  author: 原作者名
  authorUrl: https://example.com
  source: 原文来源名称
  sourceUrl: https://example.com/original-post
  license: CC BY-NC-SA 4.0
  licenseUrl: https://creativecommons.org/licenses/by-nc-sa/4.0/

# 3. 翻译文章
copyright:
  type: translation
  author: Original Author
  source: Original Site
  sourceUrl: https://example.com/original-post

# 4. 自定义说明
copyright:
  type: original
  notice: 本文内容仅代表个人观点，欢迎交流指正。
```

## 四、整理标签

写作时标签可以随便填，甚至不填，之后运行 `npm run tags`，在浏览器里统一处理：

- **待处理**：列出疑似重复的标签（`js` / `JavaScript`、`前端` / `前端开发`）、只有一篇文章的标签、没有标签的文章，逐个点选即可。
- **文章**：按正文为每篇文章推荐已有标签，点一下加上。
- **标签**：改名、合并、删除任意标签。

面板直接读写 `.md` 文件，只改 front-matter 里的 `tags`，每一步都能撤销（关闭面板后不能再撤销）。它不依赖任何编辑器：可以和 Obsidian 同时开着，保存文章后面板会自动刷新。文章放在别处时，用 `npm run tags -- --dir "D:/笔记/博客"` 指定目录。

合并过的旧名记录在 `src/data/tags.yml`。以后文章里再写旧名，网站上会自动显示成正式名，也可以手动编辑这份规则：

```yaml
aliases:
  JavaScript: [js, ES6]   # 写 js 或 ES6 都算 JavaScript
minPosts: 2               # 满 2 篇文章的标签才在网站上显示，改成 1 则全部显示
keep:                     # 只有一篇文章也照常显示的标签
  - 年终总结
distinct:                 # 看着像、其实不是一回事
  - [动漫, 动画]
```

合并、改名、删除或因篇数不足而隐藏后，对应的标签页面（`/tags/旧名/`）不再生成。

### 自动标签

启用后，文章里不写 `tags`（或留空）就行：推送到 `main` 后，GitHub Actions 会请 AI 为它选标签，并把结果提交到 `src/data/auto-tags.json`，网站随之更新。不会修改你的 `.md` 文件。

**启用**：

1. 准备一个 API 密钥（按用量付费，建议同时设置消费上限），在博客的 GitHub 仓库 Settings → Secrets and variables → Actions 里添加。Claude 和 OpenAI 兼容接口（OpenAI、DeepSeek、通义千问、Kimi、各种中转站等）选一种：

   | 名称 | 添加到 | Claude | OpenAI 兼容接口 |
   | :--- | :--- | :--- | :--- |
   | `ANTHROPIC_API_KEY` | Secrets | [Claude Console](https://platform.claude.com/) 创建的密钥 | 不填 |
   | `AUTO_TAGS_API_KEY` | Secrets | 不填 | 服务商给的密钥 |
   | `AUTO_TAGS_BASE_URL` | Variables | 不填 | 接口地址，如 `https://api.deepseek.com`、`https://api.openai.com/v1` |
   | `AUTO_TAGS_MODEL` | Variables | 可选，默认 `claude-opus-5-6` | 服务商文档里的模型名 |

   两种都填时使用 OpenAI 兼容接口。
2. 建议在 Settings → Actions → General 勾选「Allow GitHub Actions to create and approve pull requests」，改动较多时才能自动开 PR。

不添加密钥就不会启用。启用后，没有手写标签的公开文章正文会发给你选的服务商；草稿和 Obsidian 的 `%%注释%%` 不会发送。

**规则**：

- 手写的标签永远优先；想改某篇的自动标签，直接在文章里写 `tags`，或在 `npm run tags` 面板里改。
- 只从词表里选，最多 4 个。词表由你手写过两次以上的标签和 `src/data/tags.yml` 里的 `vocabulary` 组成。
- 词表里没有合适的主题时，AI 可以提名新标签；同一个提名攒够 3 篇文章才会启用。
- 每篇只选一次，正文长度变化很大时才重选。
- 不想再看到某个自动标签，在面板里删除它，它会记入 `tags.yml` 的 `blocked`。

**出问题时**：文章照常发布，暂时使用标题里出现的词表标签；失败的文章每天自动重试一次。密钥失效、余额用完或地址填错时，Actions 会显示失败。一次要改超过 10 篇时不会直接生效，而是推到 `auto-tags-review` 分支并开 PR，合并后才生效。

**注意**：自动标签会以仓库所有者的名义往 `main` 提交，所以每次写作前先拉取一次（Obsidian Git 可以开启启动时自动拉取）。换模型或换服务商不会改动已经选好的标签。

## 五、支持的扩展 Markdown / Obsidian 语法

- **Callout 提示框**：`> [!note]`、`> [!tip]`、`> [!info]`、`> [!warning]`、`> [!danger]`、`> [!quote]`、`> [!example]` 等。
- **文本高亮**：`==高亮内容==`。
- **隐藏注释**：`%% 仅在源码可见，不会渲染到页面与摘要 %%`。
- **LaTeX 数学公式**：行内 `$...$`、块级 `$$...$$`（按需加载 KaTeX 样式）。
- **单回车换行**：与 Obsidian 习惯一致，单次回车即换行。
