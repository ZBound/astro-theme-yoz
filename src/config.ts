export interface NavItem {
  label: string;
  href: string;
}

export interface SocialItem {
  name: string;
  handle: string;
  url: string;
  icon: 'github' | 'x' | 'telegram' | 'email' | 'link';
}

export type LightboxMode = 'fancybox' | 'new-tab' | false;
export type TypographyMode = 'editorial' | 'modern' | 'system';
export type LightThemeMode = 'paper' | 'pure';
export type PageTransitionMode = 'subtle' | 'instant' | 'classic';
export type DesktopScale = 100 | 105 | 110 | 115;

export interface SiteConfig {
  title: string;
  subtitle: string;
  description: string;
  author: string;
  url: string;
  lang: string;
  avatar: string;
  favicon: string;
  startTime: string;
  license: {
    name: string;
    url: string;
  };
  footer: {
    showThemeCredit: boolean;
  };
  nav: NavItem[];
  social: SocialItem[];
  features: {
    postsPerPage: number;
    hotTagsCount: number;
    showPostCover: boolean;
    imagePreconnectHosts: string[];
    lightbox: LightboxMode;
    search: boolean;
    toc: boolean;
    tocNumbering: {
      desktop: boolean;
      mobile: boolean;
    };
    analyticsScript: string;
  };
  appearance: {
    lightTheme: LightThemeMode;
    typography: TypographyMode;
    smoothScroll: boolean;
    subtleMotion: boolean;
    viewTransitions: boolean;
    pageTransition: PageTransitionMode;
    desktopScale: DesktopScale;
  };
  readonly postsPerPage: number;
  readonly analyticsScript: string;
}

// ============================================================
// 博客主题配置文件（相当于 Hexo 的 _config.yml）
// 切换多选项时：注释掉当前行，取消目标行开头的 `// ` 即可直接生效。
// ============================================================
export const SITE: SiteConfig = {
  // ---------- 基础站点信息 ----------
  title: '纸间博客', // 站点标题
  subtitle: '简洁、轻量的 Astro 静态博客主题', // 侧栏副标题
  description: '基于 Astro 6 与 Tailwind CSS v4 构建的纯静态双栏博客主题', // SEO 默认简介
  author: 'Your Name', // 作者名
  url: 'https://example.com', // 正式域名（请与 astro.config.mjs 的 site 保持一致）
  lang: 'zh-CN', // 页面语言
  avatar: '/images/avatar.svg', // 头像路径（对应 public/ 目录）
  favicon: '/images/favicon.svg', // 网站图标路径
  startTime: '2025/01/01 00:00:00', // 页脚运行时间起点（亦用于自动计算版权起始年份）

  // ---------- 默认版权协议 ----------
  license: {
    name: 'CC BY-NC-SA 4.0', // 协议名称
    url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', // 协议链接
  },

  // ---------- 页脚设置 ----------
  footer: {
    showThemeCredit: true, // 是否在页脚展示样式来源致谢（建议保留）
  },

  // ---------- 顶部导航栏 ----------
  nav: [
    { label: '首页', href: '/' },
    { label: '归档', href: '/archives/' },
    { label: '标签', href: '/tags/' },
    // { label: '追番', href: '/bangumis/' }, // 在 astro.config.mjs 配置 BANGUMI_VMID 后取消注释启用
    { label: '友链', href: '/friends/' },
  ],

  // ---------- 左侧边栏社交链接 ----------
  social: [
    {
      name: 'GitHub',
      handle: '@your-username',
      url: 'https://github.com/your-username',
      icon: 'github', // 可选：'github' | 'x' | 'telegram' | 'email' | 'link'
    },
  ],

  // ---------- 功能开关 ----------
  features: {
    postsPerPage: 10, // 首页每页文章数
    hotTagsCount: 12, // 左侧「热门标签」显示上限
    showPostCover: true, // 是否显示 5:2 宽幅头图
    imagePreconnectHosts: [], // 可选：你的外链图床域名（如 ['https://cdn.example.com']），用于首屏 DNS 预连接

    // 文章图片点击行为（三选一）
    lightbox: 'fancybox', // Fancybox 灯箱（缩放/拖拽/画廊切换）
    // lightbox: 'new-tab', // 新标签页打开原图
    // lightbox: false, // 关闭点击放大

    search: true, // 顶栏 Pagefind 全文搜索（Ctrl+K）
    toc: true, // 文章目录（TOC）

    // 目录章节编号（1. / 1.1. / 2.）
    tocNumbering: {
      desktop: true, // 宽屏（>= 1440px）右侧目录编号
      mobile: true, // 手机/平板/窄屏悬浮目录编号
    },

    // 访客统计脚本（可选，支持 Vercount / 不蒜子 DOM；默认关闭）
    analyticsScript: '', // 留空即关闭统计
    // analyticsScript: 'https://events.vercount.one/js', // 启用 Vercount 统计
  },

  // ---------- 外观与切页 ----------
  appearance: {
    // 日间配色方案（夜间固定纯黑 OLED，二选一）
    lightTheme: 'paper', // 温润浅纸底色 #F7F7F5 + 洁白浮卡（推荐）
    // lightTheme: 'pure', // 原版纯白 #FFFFFF 平铺风格

    // 字体方案（三选一）
    typography: 'editorial', // 思源宋体标题 + Inter / 思源黑体正文 + JetBrains Mono（推荐）
    // typography: 'modern', // 全站无衬线（Inter + 思源黑体 + JetBrains Mono）
    // typography: 'system', // 纯系统原生字体（零字体网络请求）

    smoothScroll: true, // 锚点跳转与返回顶部平滑滚动
    subtleMotion: true, // 微动效开关（卡片悬停、封面微缩放、切页轻入场）
    viewTransitions: true, // 无刷新切页路由（false 时退回普通整页刷新）

    // 无刷新切页方式（需 viewTransitions: true，三选一）
    pageTransition: 'classic', // 原版 Astro 全屏柔和叠化 + 220ms 轻入场（最自然跟手，推荐）
    // pageTransition: 'subtle', // 跳过全屏叠化，仅主内容 140ms 轻上浮淡入
    // pageTransition: 'instant', // 零动画秒切（类似 VuePress）

    // 桌面端（>= 768px）整体等比缩放百分比，手机端保持 100%（四选一）
    // desktopScale: 100, // 原版默认尺寸（1rem = 16px）
    // desktopScale: 105, // 轻度放大 105%（1rem = 16.8px）
    desktopScale: 110, // 舒适放大 110%（1rem = 17.6px，接近浏览器 110% 缩放）
    // desktopScale: 115, // 大号阅读 115%（1rem = 18.4px）
  },

  // ---------- 内部兼容别名（无需修改） ----------
  get postsPerPage() {
    return this.features.postsPerPage;
  },
  get analyticsScript() {
    return this.features.analyticsScript;
  },
};
