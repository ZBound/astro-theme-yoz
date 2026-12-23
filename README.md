# astro-yoz

基于 **Astro 6 + Tailwind CSS v4** 构建的**纯静态**极简双栏个人博客主题。无任何服务端适配器依赖，构建产物为纯静态 `dist/`，可零改动部署至 GitHub Pages、Cloudflare Pages、Netlify、Vercel 或任意静态服务器。

## 设计来源与致谢 / Credits

本主题的视觉风格与 1px 细线双栏布局、`aspect-[5/2]` 宽幅头图卡片、CC 水印版权卡及明暗切换设计，参考了开发者 **[ChrAlpha](https://github.com/ChrAlpha)** 的个人博客（[blog.ichr.me](https://blog.ichr.me/)）2024 年 7 月的归档快照：

- Wayback Machine 归档参考：https://web.archive.org/web/20240707231240/https://blog.ichr.me/

本仓库代码使用 **Astro 6 + Tailwind CSS v4** 从零独立重构，并在此基础上新增了「温润纸面 (`paper`)」日间配色、自动 CJK 可变字体裁剪、Pagefind 全文搜索、Obsidian 语法扩展与自定义版权卡片等功能。视觉设计灵感归原作者所有，本仓库的 MIT 开源协议仅适用于本仓库独立编写的代码实现。

---

## 特性一览

- **纯静态零后端**：标准 `output: 'static'`，不依赖任何特定云平台适配器。
- **双日间配色 + 纯黑 OLED 夜间**：内置 `paper`（浅纸底色 + 浮卡）与 `pure`（原版纯白平铺）两种日间风格，夜间纯黑 OLED。
- **自动 CJK 可变字体裁剪**：基于 `subset-font`（HarfBuzz WASM）在构建期按站点实际汉字自动生成 `core/ext` 两档 `.woff2` 子集，并支持 `editorial` / `modern` / `system` 三套字体方案。
- **全文搜索**：集成 `astro-pagefind` 静态中文分词搜索（顶栏搜索按钮或 `Ctrl+K`）。
- **代码高亮与灯箱**：`astro-expressive-code`（亮/暗双主题 + 一键复制）与 `@fancyapps/ui`（Fancybox 6 按需懒加载）。
- **Obsidian 写作体验**：内置 Callout 提示框、`==高亮==`、`%%隐藏注释%%`、单回车换行、KaTeX 数学公式按需加载及 CRC32 自动短链（`auto-abbrlink`）。
- **自动标签（可选）**：推送新文章后由 GitHub Actions 调用 AI（Claude 或任意 OpenAI 兼容接口）从固定词表里选标签，结果存进仓库，构建时不联网；AI 不可用时文章照常发布。
- **标签整理面板**：`npm run tags` 合并重复标签、处理只有一篇文章的标签、按正文推荐标签，直接读写 `.md`，不依赖编辑器。
- **可选追番页 & 友链页**：支持通过 `astro-bangumi` 按需开启 Bangumi.tv 追番展示，友链通过 `src/data/friends.yml` 维护。
- **丝滑切页与 SEO**：Astro `<ClientRouter />` 无刷新切页、RSS 订阅、Sitemap 与 HTML/JS/SVG 构建压缩。

---

## 快速开始

环境要求：**Node.js >= 20**。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（默认 http://localhost:4321）
npm run dev

# 3. 类型与 front-matter 校验
npm run check

# 4. 生产构建（输出纯静态目录 dist/）
npm run build

# 5. 本地预览构建产物
npm run preview
```

---

## 站点配置

1. 修改 [src/config.ts](./src/config.ts) 中的站点标题、作者、域名、头像、导航栏、配色、字体与功能开关。
2. 同步修改 [astro.config.mjs](./astro.config.mjs) 中的 `site` 为你的正式域名（用于生成正确的 Sitemap 与 Canonical 链接）。
3. 替换 `public/images/avatar.svg` 与 `public/images/favicon.svg`（或在 `src/config.ts` 中改为你的路径）。
4. 删除 `src/content/posts/` 下的示例文章，运行 `npm run new -- "你的文章标题"` 开始写作。

> 详细写作语法、Front-matter 字段及自定义转载/翻译版权卡说明，请参阅 [WRITING_GUIDE.md](./WRITING_GUIDE.md)。

### 可选：启用 Bangumi 追番页

1. 在 [astro.config.mjs](./astro.config.mjs) 中填入你的 `BANGUMI_VMID`（或在部署平台设置环境变量 `BANGUMI_VMID`）。
2. 在 [src/config.ts](./src/config.ts) 的 `nav` 数组中取消 `{ label: '追番', href: '/bangumis/' }` 的注释。

---

## 静态部署

运行 `npm run build` 后，将生成的 `dist/` 目录部署到任意静态托管平台即可：

- **Cloudflare Pages / Netlify / Vercel**：Build command 填 `npm run build`，Output directory 填 `dist`。
- **GitHub Pages**：使用 Astro 官方 `withastro/action` 自动构建并发布 `dist/`。
- **自建服务器（Nginx / Caddy）**：直接将站点根目录指向 `dist/`，并将 404 页面指向 `/404.html`。

---

## 开源协议

本仓库代码基于 [MIT License](./LICENSE) 开源。再次感谢 [ChrAlpha](https://github.com/ChrAlpha) 的优秀视觉设计灵感。
