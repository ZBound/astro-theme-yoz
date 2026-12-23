import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import yaml from 'js-yaml';
import { autoTagsPath, planTags, readAutoTagsSafely } from '../lib/auto-tags.mjs';
import { listPostFiles } from '../lib/post-files.mjs';
import { loadTagRules, tagRulesPath } from '../lib/tag-rules.mjs';

const SERIF_SOURCES = [
  'https://github.com/adobe-fonts/source-han-serif/raw/release/Variable/WOFF2/TTF/Subset/SourceHanSerifCN-VF.ttf.woff2',
  'https://cdn.jsdelivr.net/gh/adobe-fonts/source-han-serif@release/Variable/WOFF2/TTF/Subset/SourceHanSerifCN-VF.ttf.woff2',
];

const SANS_SOURCES = [
  'https://github.com/adobe-fonts/source-han-sans/raw/release/Variable/WOFF2/TTF/Subset/SourceHanSansCN-VF.ttf.woff2',
  'https://cdn.jsdelivr.net/gh/adobe-fonts/source-han-sans@release/Variable/WOFF2/TTF/Subset/SourceHanSansCN-VF.ttf.woff2',
];

const SERIF_BASE_CHARS = '0123456789#·:-()（）《》【】「」“”‘’、，。！？…—/ ';
const COMMON_PUNCT =
  '，。、；：？！“”‘’（）【】《》「」『』—…·～–×÷±≈≠≤≥℃％￥•›‹↑↓↵§©';
const UI_HEADING_CHARS =
  '首页归档标签追番列表友链友情链接未找到页面注释目录热门文章统计年';
const UI_BODY_CHARS =
  '首页归档标签追番友链目录热门文章统计万字篇共更新于阅读约分钟较新早一上下页返回顶部搜索标题或正文内容快捷按浏览支持中英文全文检索找到条结果没有相关的未就绪请先运行静态版权声明本文由发布于除特别外本站采用许可协议转载请注明出处链接浅色深色系统想看在看看过追番列表类型总话数人数评分我的简介短评暂无记录加载中失败点击重试页面不存在或已被移动注释笔记提示注意警告信息引用示例摘要待办成功问题重要危险错误已运行天小时分访客次未找到对应已发布打开关闭清空选择切换配色模式订阅';

function sha8(input) {
  return createHash('sha256').update(input).digest('hex').slice(0, 8);
}

function minifyFontCss(raw, publicPrefix) {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/url\(\s*['"]?\.\/files\//g, `url(${publicPrefix}`)
    .replace(/\.woff2['"]?\s*\)/g, '.woff2)')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .trim();
}

function copyWoff2Dir(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  for (const file of readdirSync(srcDir)) {
    if (!file.endsWith('.woff2')) continue;
    const src = resolve(srcDir, file);
    const dst = resolve(destDir, file);
    if (!existsSync(dst)) copyFileSync(src, dst);
  }
}

function toUnicodeRange(chars) {
  const cps = Array.from(new Set(Array.from(chars, (ch) => ch.codePointAt(0))))
    .filter((cp) => typeof cp === 'number' && cp >= 0x20)
    .sort((a, b) => a - b);
  if (cps.length === 0) return '';
  const ranges = [];
  let start = cps[0];
  let prev = cps[0];
  for (let i = 1; i < cps.length; i++) {
    const cur = cps[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(
        start === prev
          ? `U+${start.toString(16)}`
          : `U+${start.toString(16)}-${prev.toString(16)}`,
      );
      start = prev = cur;
    }
  }
  ranges.push(
    start === prev ? `U+${start.toString(16)}` : `U+${start.toString(16)}-${prev.toString(16)}`,
  );
  return ranges.join(',');
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  try {
    const data = yaml.load(m[1]) || {};
    return { data: typeof data === 'object' ? data : {}, body: m[2] || '' };
  } catch {
    return { data: {}, body: m[2] || '' };
  }
}

function extractSummaryPlain(body, maxLen = 160) {
  if (!body) return '';
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/%%[\s\S]*?%%/g, ' ')
    .replace(/!\[\[[^\]]+\]\]/g, ' ')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]#]+)(?:#([^\]]+))?\]\]/g, (_, n, h) => (h ? `${n} ${h}` : n))
    .replace(/(?<!=)==(?!=)([^=\r\n]+?)(?<!=)==(?!=)/g, '$1')
    .replace(/^>\s*\[![a-zA-Z0-9_-]+\][+-]?\s*/gm, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length <= maxLen ? plain : `${plain.slice(0, maxLen).trim()}…`;
}

function listTemplateFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map((f) => String(f))
    .filter((f) => /\.(astro|ts)$/.test(f))
    .map((f) => resolve(dir, f));
}

/** 去掉 HTML / JSX / JS 注释，避免把代码注释里的中文打进字体子集 */
function stripTemplateComments(src) {
  return src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

/**
 * 收集全站字符集并拆分为互斥的 core（站点配置 + 首页首屏 + 导航/UI/标签）与 ext（其余文章/内文标题）。
 */
function collectPublicCharSets(rootDir) {
  const serifCoreSet = new Set(Array.from(SERIF_BASE_CHARS + UI_HEADING_CHARS));
  const serifAllSet = new Set(serifCoreSet);
  // 正文西文/数字（< 0x80）已由字体栈最前面的 Inter Variable 承担，无需在黑体子集重复打包
  const sansCoreSet = new Set(Array.from(COMMON_PUNCT + UI_BODY_CHARS));
  const sansAllSet = new Set(sansCoreSet);

  const addSerif = (text, toCore = false) => {
    if (!text) return;
    for (const ch of String(text)) {
      const cp = ch.codePointAt(0);
      if (cp && cp >= 0x20 && cp !== 0xfeff) {
        serifAllSet.add(ch);
        if (toCore) serifCoreSet.add(ch);
      }
    }
  };

  const addSansNonAscii = (text, toCore = false) => {
    if (!text) return;
    for (const ch of String(text)) {
      const cp = ch.codePointAt(0);
      if (cp && cp >= 0x80 && cp !== 0xfeff) {
        sansAllSet.add(ch);
        if (toCore) sansCoreSet.add(ch);
      }
    }
  };

  // 0. 从 src/config.ts 自动收集站点标题、副标题、作者、导航栏等中文字符到首屏 core 子集
  const configPath = resolve(rootDir, 'src', 'config.ts');
  if (existsSync(configPath)) {
    const configSrc = readFileSync(configPath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const stringLiterals = configSrc.match(/'[^']*'|"[^"]*"/g) || [];
    for (const lit of stringLiterals) {
      const val = lit.slice(1, -1);
      addSerif(val, true);
      addSansNonAscii(val, true);
    }
  }

  // 1. 文章目录
  const postsDir = resolve(rootDir, 'src', 'content', 'posts');
  const parsedPosts = [];
  if (existsSync(postsDir)) {
    for (const file of listPostFiles(postsDir)) {
      const raw = readFileSync(resolve(postsDir, file), 'utf8');
      const { data, body } = parseFrontmatter(raw);
      if (data.draft) continue;
      const dateMs = data.date ? new Date(data.date).getTime() : 0;
      parsedPosts.push({
        data,
        body,
        top: Boolean(data.top),
        dateMs: Number.isFinite(dateMs) ? dateMs : 0,
      });
    }
  }

  // 与 src/lib/posts.ts sortPosts 完全一致：置顶优先、日期倒序，前 10 篇构成首页首屏 core 字集
  parsedPosts.sort((a, b) => {
    if (a.top && !b.top) return -1;
    if (!a.top && b.top) return 1;
    return b.dateMs - a.dateMs;
  });

  // 页面显示的是换成正式名之后的标签和自动标签，它们的用字未必出现在文章里
  const { tags: tagLists } = planTags(
    parsedPosts.map(({ data }) => ({
      key: String(data.abbrlink ?? '').trim(),
      title: String(data.title ?? ''),
      tags: (Array.isArray(data.tags) ? data.tags : [data.tags]).map((tag) => String(tag ?? '')),
    })),
    loadTagRules(tagRulesPath(rootDir)),
    readAutoTagsSafely(autoTagsPath(rootDir)),
  );

  parsedPosts.forEach(({ data, body }, idx) => {
    const isHomePage = idx < 10;
    addSerif(data.title, isHomePage);
    addSansNonAscii(data.title, isHomePage);
    for (const tag of tagLists[idx]) {
      addSerif(tag, false);
      addSansNonAscii(tag, true);
    }

    addSansNonAscii(data.description, isHomePage);
    addSansNonAscii(data.summary, isHomePage);
    if (data.copyright && typeof data.copyright === 'object') {
      addSansNonAscii('本文为转载翻译文章原作者整理译文发布于原文来源版权归所有采用许可协议仅供参考学习如有侵权请联系删除本站链接', false);
      addSansNonAscii(data.copyright.author, false);
      addSansNonAscii(data.copyright.source, false);
      addSansNonAscii(data.copyright.license, false);
      addSansNonAscii(data.copyright.notice, false);
    }
    // 剔除 Obsidian %%隐藏注释%% 后再收集正文字符
    const cleanBody = body.replace(/%%[\s\S]*?%%/g, '');
    if (isHomePage) {
      addSansNonAscii(extractSummaryPlain(cleanBody, 160), true);
    }
    addSansNonAscii(cleanBody, false);

    // 提取公开文章内标题（# ~ ####）加入思源宋体扩展集
    const noCode = cleanBody.replace(/```[\s\S]*?```/g, '');
    for (const line of noCode.split(/\r?\n/)) {
      const hm = line.match(/^\s{0,3}#{1,4}\s+(.+)$/);
      if (hm) addSerif(hm[1].replace(/[*_`~]/g, ''), false);
    }
  });

  // 2. 友链数据
  const friendsPath = resolve(rootDir, 'src', 'data', 'friends.yml');
  if (existsSync(friendsPath)) {
    addSansNonAscii(readFileSync(friendsPath, 'utf8'), false);
  }

  // 3. 组件 / 页面 / 布局模板里写死的界面文字（如友链页说明、加载失败提示）。
  //    去掉注释后只收进 ext：用到这些字的页面才会下载，首屏 core 子集体积不变
  for (const dir of ['components', 'layouts', 'pages']) {
    for (const file of listTemplateFiles(resolve(rootDir, 'src', dir))) {
      addSansNonAscii(stripTemplateComments(readFileSync(file, 'utf8')), false);
    }
  }

  // 4. 追番首屏默认「在看」前 10 条（其余 Tab 稀有汉字优雅回退至 Google 词频分片）
  const bgmFallback = resolve(rootDir, 'src', 'data', 'bangumi-fallback.json');
  const bgmLive = resolve(rootDir, 'node_modules', '.astro-bangumi', 'bangumi-data.json');
  try {
    let watching = [];
    if (existsSync(bgmLive)) {
      const parsed = JSON.parse(readFileSync(bgmLive, 'utf8'));
      if (Array.isArray(parsed.watching) && parsed.watching.length > 0) {
        watching = parsed.watching.slice(0, 10).map((x) => ({ t: x.title, d: x.desc, cm: x.comment }));
      }
    }
    if (watching.length === 0 && existsSync(bgmFallback)) {
      const parsed = JSON.parse(readFileSync(bgmFallback, 'utf8'));
      if (Array.isArray(parsed.tabs?.[1])) {
        watching = parsed.tabs[1].slice(0, 10);
      }
    }
    for (const item of watching) {
      addSerif(item.t, false);
      addSansNonAscii(item.t, false);
      addSansNonAscii(item.d, false);
      addSansNonAscii(item.cm, false);
    }
  } catch {
    // ignore bangumi read error
  }

  const serifCore = Array.from(serifCoreSet).sort().join('');
  const serifExt = Array.from(serifAllSet).filter((c) => !serifCoreSet.has(c)).sort().join('');
  const sansCore = Array.from(sansCoreSet).sort().join('');
  const sansExt = Array.from(sansAllSet).filter((c) => !sansCoreSet.has(c)).sort().join('');

  return { serifCore, serifExt, sansCore, sansExt };
}

async function ensureMasterFont(cacheDir, fileName, urls) {
  mkdirSync(cacheDir, { recursive: true });
  const target = resolve(cacheDir, fileName);
  if (existsSync(target)) {
    const buf = readFileSync(target);
    if (buf.byteLength > 1024 * 1024) return buf;
  }

  for (const url of urls) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok) {
        console.warn(`[cjk-fonts] Mirror HTTP ${res.status} for ${fileName}: ${url}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 1024 * 1024) {
        writeFileSync(target, buf);
        return buf;
      }
    } catch (err) {
      console.warn(`[cjk-fonts] Mirror failed for ${fileName}: ${err?.message || err}`);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function cleanOldSubsets(dir, prefix, keepName) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (f.startsWith(prefix) && f.endsWith('.woff2') && f !== keepName) {
      try {
        unlinkSync(resolve(dir, f));
      } catch {
        // ignore
      }
    }
  }
}

function stageKatexAssets(rootDir) {
  const katexDist = resolve(rootDir, 'node_modules', 'katex', 'dist');
  if (!existsSync(katexDist)) return;
  const outDir = resolve(rootDir, 'public', 'vendor', 'katex');
  const outFonts = resolve(outDir, 'fonts');
  const stampPath = resolve(outDir, '.stamp');
  const ver = JSON.parse(readFileSync(resolve(rootDir, 'node_modules', 'katex', 'package.json'), 'utf8')).version;

  if (existsSync(stampPath) && readFileSync(stampPath, 'utf8').trim() === ver && existsSync(resolve(outDir, 'katex.min.css'))) {
    return;
  }

  mkdirSync(outFonts, { recursive: true });
  copyWoff2Dir(resolve(katexDist, 'fonts'), outFonts);

  // 现代浏览器全线支持 woff2，移除冗余 woff/ttf 回退声明并改写为同源绝对路径
  const css = readFileSync(resolve(katexDist, 'katex.min.css'), 'utf8')
    .replace(/url\(fonts\/([^)]+\.woff2)\)\s*format\("woff2"\)(?:,url\(fonts\/[^)]+\.(?:woff|ttf)\)\s*format\("[^"]+"\))*/g, 'url(/vendor/katex/fonts/$1) format("woff2")');
  writeFileSync(resolve(outDir, 'katex.min.css'), css, 'utf8');
  writeFileSync(stampPath, ver, 'utf8');
}

function writeManifest(rootDir, manifest) {
  const genDir = resolve(rootDir, 'src', 'generated');
  mkdirSync(genDir, { recursive: true });
  const target = resolve(genDir, 'font-manifest.json');
  const content = `${JSON.stringify(manifest, null, 2)}\n`;
  if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
    writeFileSync(target, content, 'utf8');
  }
}

/**
 * 同步 Google 词频兜底分片、KaTeX 静态资源，并在生产构建时使用 subset-font (HarfBuzz WASM)
 * 自动裁剪全站公开标题（思源宋体 VF）与公开正文（思源黑体 VF）为单文件可变 .woff2。
 */
export async function syncCjkFonts({ rootDir = process.cwd(), runSubset = false } = {}) {
  stageKatexAssets(rootDir);

  const serifPkgDir = resolve(rootDir, 'node_modules', '@fontsource-variable', 'noto-serif-sc');
  const sansPkgDir = resolve(rootDir, 'node_modules', '@fontsource-variable', 'noto-sans-sc');
  const outRoot = resolve(rootDir, 'public', 'fonts', 'cjk');
  const fallbackStampPath = resolve(outRoot, '.fallback-stamp');

  const serifVer = JSON.parse(readFileSync(resolve(serifPkgDir, 'package.json'), 'utf8')).version;
  const sansVer = JSON.parse(readFileSync(resolve(sansPkgDir, 'package.json'), 'utf8')).version;
  const expectedFallbackStamp = `${serifVer}:${sansVer}`;

  mkdirSync(outRoot, { recursive: true });
  if (!existsSync(fallbackStampPath) || readFileSync(fallbackStampPath, 'utf8').trim() !== expectedFallbackStamp) {
    copyWoff2Dir(resolve(serifPkgDir, 'files'), resolve(outRoot, 'serif'));
    copyWoff2Dir(resolve(sansPkgDir, 'files'), resolve(outRoot, 'sans'));
    writeFileSync(fallbackStampPath, expectedFallbackStamp, 'utf8');
  }

  const serifFallbackCss = minifyFontCss(
    readFileSync(resolve(serifPkgDir, 'index.css'), 'utf8'),
    '/fonts/cjk/serif/',
  );
  const sansFallbackCss = minifyFontCss(
    readFileSync(resolve(sansPkgDir, 'index.css'), 'utf8'),
    '/fonts/cjk/sans/',
  );

  let serifSubsetRule = '';
  let sansSubsetRule = '';
  let serifPreload = '';
  let sansPreload = '';
  let serifExtPreload = '';
  let sansExtPreload = '';

  if (runSubset) {
    try {
      // 使用原生 Node createRequire 绕过 Astro 6 配置加载器的 Vite SSR module runner（其在 astro:build:start 前已关闭）
      const req = createRequire(resolve(rootDir, 'package.json'));
      const subsetFont = req('subset-font');
      const cacheDir = resolve(rootDir, 'node_modules', '.cache', 'cjk-fonts');
      const { serifCore, serifExt, sansCore, sansExt } = collectPublicCharSets(rootDir);

      // 清理早期单文件命名残留
      cleanOldSubsets(outRoot, 'serif-subset.', '');
      cleanOldSubsets(outRoot, 'sans-subset.', '');

      // 并行确保两份官方简体可变字体源就绪（缓存命中后 0ms；双镜像冗余；断网自动跳过回退分片）
      const [serifMaster, sansMaster] = await Promise.all([
        ensureMasterFont(cacheDir, 'SourceHanSerifCN-VF.ttf.woff2', SERIF_SOURCES),
        ensureMasterFont(cacheDir, 'SourceHanSansCN-VF.ttf.woff2', SANS_SOURCES),
      ]);

      const emitTier = async ({ master, text, prefix, salt, family, weightRange, variationAxes }) => {
        if (!text) {
          cleanOldSubsets(outRoot, prefix, '');
          return { url: '', rule: '', kb: '0.0', chars: 0 };
        }
        const hash = sha8(`${salt}:${text}`);
        const fileName = `${prefix}${hash}.woff2`;
        const filePath = resolve(outRoot, fileName);
        if (!existsSync(filePath)) {
          const outBuf = await subsetFont(master, text, {
            targetFormat: 'woff2',
            ...(variationAxes ? { variationAxes } : {}),
            preserveNameIds: [1, 2],
          });
          writeFileSync(filePath, outBuf);
        }
        cleanOldSubsets(outRoot, prefix, fileName);
        const kb = (readFileSync(filePath).byteLength / 1024).toFixed(1);
        const url = `/fonts/cjk/${fileName}`;
        const range = toUnicodeRange(text);
        const rule = `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weightRange};src:url(${url}) format('woff2');unicode-range:${range};}`;
        return { url, rule, kb, chars: text.length, fileName };
      };

      if (serifMaster) {
        const axes = { wght: { min: 520, max: 580 } };
        const [core, ext] = await Promise.all([
          emitTier({
            master: serifMaster,
            text: serifCore,
            prefix: 'serif-core.',
            salt: 'serif-520-580-v2',
            family: 'Noto Serif SC Subset',
            weightRange: '520 580',
            variationAxes: axes,
          }),
          emitTier({
            master: serifMaster,
            text: serifExt,
            prefix: 'serif-ext.',
            salt: 'serif-520-580-v2',
            family: 'Noto Serif SC Subset',
            weightRange: '520 580',
            variationAxes: axes,
          }),
        ]);
        serifPreload = core.url;
        serifExtPreload = ext.url;
        serifSubsetRule = `${core.rule}${ext.rule}`;
        console.log(
          `[cjk-fonts] Serif subsets ready: core=${core.fileName} (${core.chars} chars, ${core.kb} KB), ext=${ext.fileName || 'none'} (${ext.chars} chars, ${ext.kb} KB), wght 520-580`,
        );
      } else {
        console.warn('[cjk-fonts] Serif master unavailable, falling back to Fontsource shards.');
      }

      if (sansMaster) {
        // 全站中文无衬线字重仅覆盖 390–570（含 font-medium 500），裁剪至 390–580 且保留原生主轴基准，完整保留无级精调并显著减小体积
        const sansAxes = { wght: { min: 390, max: 580 } };
        const [core, ext] = await Promise.all([
          emitTier({
            master: sansMaster,
            text: sansCore,
            prefix: 'sans-core.',
            salt: 'sans-nonascii-390-580',
            family: 'Noto Sans SC Subset',
            weightRange: '390 580',
            variationAxes: sansAxes,
          }),
          emitTier({
            master: sansMaster,
            text: sansExt,
            prefix: 'sans-ext.',
            salt: 'sans-nonascii-390-580',
            family: 'Noto Sans SC Subset',
            weightRange: '390 580',
            variationAxes: sansAxes,
          }),
        ]);
        sansPreload = core.url;
        sansExtPreload = ext.url;
        sansSubsetRule = `${core.rule}${ext.rule}`;
        console.log(
          `[cjk-fonts] Sans subsets ready: core=${core.fileName} (${core.chars} chars, ${core.kb} KB), ext=${ext.fileName || 'none'} (${ext.chars} chars, ${ext.kb} KB), wght 390-580`,
        );
      } else {
        console.warn('[cjk-fonts] Sans master unavailable, falling back to Fontsource shards.');
      }
    } catch (err) {
      console.warn('[cjk-fonts] Auto-subsetting skipped, falling back to Fontsource shards:', err?.message || err);
    }
  }

  const sansFallbackFull = sansFallbackCss;
  const editorialFallbackFull = `${serifFallbackCss}${sansFallbackCss}`;
  writeFileSync(resolve(outRoot, 'sans-fallback.css'), sansFallbackFull, 'utf8');
  writeFileSync(resolve(outRoot, 'editorial-fallback.css'), editorialFallbackFull, 'utf8');

  // 子集成功时，主 CSS 仅保留 1~2 条单文件子集声明（~3-4 KiB gzip），兜底词频分片拆到 *-fallback.css 按需加载；
  // 开发模式或断网回退时自动合并完整兜底声明，保证零缺字。
  const hasFullEditorialSubset = Boolean(serifSubsetRule && sansSubsetRule);
  const hasFullSansSubset = Boolean(sansSubsetRule);
  const editorialCss = hasFullEditorialSubset
    ? `${serifSubsetRule}${sansSubsetRule}`
    : `${serifSubsetRule}${sansSubsetRule}${editorialFallbackFull}`;
  const sansCss = hasFullSansSubset ? sansSubsetRule : sansFallbackFull;

  writeFileSync(resolve(outRoot, 'sans.css'), sansCss, 'utf8');
  writeFileSync(resolve(outRoot, 'editorial.css'), editorialCss, 'utf8');

  writeManifest(rootDir, {
    editorialCss: `/fonts/cjk/editorial.css?v=${sha8(editorialCss)}`,
    editorialFallbackCss: hasFullEditorialSubset
      ? `/fonts/cjk/editorial-fallback.css?v=${sha8(editorialFallbackFull)}`
      : '',
    sansCss: `/fonts/cjk/sans.css?v=${sha8(sansCss)}`,
    sansFallbackCss: hasFullSansSubset
      ? `/fonts/cjk/sans-fallback.css?v=${sha8(sansFallbackFull)}`
      : '',
    serifPreload,
    sansPreload,
    serifExtPreload,
    sansExtPreload,
  });
}

export default function cjkFontsIntegration() {
  return {
    name: 'cjk-fonts-auto-subset',
    hooks: {
      'astro:config:setup': async ({ command }) => {
        // 确保 astro check / astro sync 时 src/generated/font-manifest.json 始终存在
        const manifestPath = resolve(process.cwd(), 'src', 'generated', 'font-manifest.json');
        if (command === 'sync' || !existsSync(manifestPath)) {
          await syncCjkFonts({ runSubset: false });
        }
      },
      'astro:server:setup': async () => {
        // 开发模式跳过耗时裁剪秒启动，直接走本地分片
        await syncCjkFonts({ runSubset: false });
      },
      'astro:build:start': async () => {
        // 生产构建自动扫描公开文本并裁剪单文件可变 .woff2（含内容哈希防缓存陈旧）
        await syncCjkFonts({ runSubset: true });
      },
    },
  };
}
