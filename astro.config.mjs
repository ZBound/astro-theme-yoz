import { defineConfig, passthroughImageService } from 'astro/config';
import expressiveCode from 'astro-expressive-code';
import sitemap from '@astrojs/sitemap';
import pagefind from 'astro-pagefind';
import bangumi from 'astro-bangumi';
import compress from '@playform/compress';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkBreaks from 'remark-breaks';
import remarkObsidian from './src/plugins/remark-obsidian.mjs';
import rehypeLazyImages from './src/plugins/rehype-lazy-images.mjs';
import autoAbbrlinkIntegration from './src/integrations/auto-abbrlink.mjs';
import cjkFontsIntegration from './src/integrations/cjk-fonts.mjs';

// 如需启用追番页面，请填入你的 Bangumi.tv UID（或通过环境变量 BANGUMI_VMID 传入）
// 同时在 src/config.ts 的 nav 中取消「追番」菜单项的注释。
const BANGUMI_VMID = process.env.BANGUMI_VMID?.trim() || '';

export default defineConfig({
  // 请将此处修改为你的正式域名（与 src/config.ts 中的 SITE.url 保持一致）
  site: 'https://example.com',
  output: 'static',
  image: {
    service: passthroughImageService(),
  },
  devToolbar: {
    enabled: false,
  },
  prefetch: {
    // 禁用 Astro 默认 <link rel="prefetch">，改由 BaseLayout 轻量单链 hover 缓存接管
    prefetchAll: false,
  },
  trailingSlash: 'ignore',
  markdown: {
    // 顺序关键：remarkMath 先保护公式内的 == / %% / [[，remarkObsidian 再解析 Callout/高亮/双链/注释，最后 remarkBreaks 处理单回车换行
    remarkPlugins: [remarkMath, remarkObsidian, remarkBreaks],
    rehypePlugins: [[rehypeKatex, { strict: false }], rehypeLazyImages],
    remarkRehype: {
      footnoteLabel: '注释',
      footnoteBackLabel: '返回正文',
    },
  },
  integrations: [
    autoAbbrlinkIntegration(),
    cjkFontsIntegration(),
    expressiveCode({
      themes: ['github-light', 'github-dark'],
      themeCssSelector: (theme) => (theme.type === 'dark' ? '.dark' : ':root:not(.dark)'),
      shiki: {
        langAlias: {
          JS: 'js',
        },
      },
      styleOverrides: {
        borderRadius: '0.5rem',
        borderColor: 'var(--blog-border)',
        codeFontFamily: 'var(--font-mono-modern)',
        codeFontSize: '0.84rem',
        codeLineHeight: '1.65',
        codeBackground: 'var(--blog-code-bg)',
        frames: {
          frameBoxShadowCssValue: 'none',
          editorBackground: 'var(--blog-code-bg)',
          editorTabBarBackground: 'var(--blog-code-header)',
          editorTabBarBorderBottomColor: 'var(--blog-border)',
          editorActiveTabBackground: 'var(--blog-code-bg)',
          terminalBackground: 'var(--blog-code-bg)',
          terminalTitlebarBackground: 'var(--blog-code-header)',
          terminalTitlebarBorderBottomColor: 'var(--blog-border)',
          tooltipSuccessBackground: '#18181b',
          tooltipSuccessForeground: '#ffffff',
        },
      },
    }),
    sitemap(),
    ...(BANGUMI_VMID
      ? [
          bangumi({
            source: 'bgmv0',
            vmid: BANGUMI_VMID,
            title: '追番列表',
            quote: '',
            lazyload: true,
            devMode: false,
            refreshEndpoint: false,
            showMyComment: true,
          }),
        ]
      : []),
    pagefind(),
    compress({
      CSS: false,
      HTML: true,
      Image: false,
      JavaScript: true,
      SVG: true,
    }),
  ],
});
