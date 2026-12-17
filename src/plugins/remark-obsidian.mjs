import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { visit } from 'unist-util-visit';
import yaml from 'js-yaml';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp']);

/**
 * Obsidian Callout 类型映射（统一收敛为 6 种低饱和极简语义色，融入黑白/暖纸风格）
 */
const CALLOUT_META = {
  note: { tone: 'info', label: '笔记', icon: 'pencil' },
  info: { tone: 'info', label: '信息', icon: 'info' },
  todo: { tone: 'info', label: '待办', icon: 'check-circle' },
  abstract: { tone: 'tip', label: '摘要', icon: 'list' },
  summary: { tone: 'tip', label: '总结', icon: 'list' },
  tldr: { tone: 'tip', label: '要点', icon: 'list' },
  tip: { tone: 'tip', label: '提示', icon: 'sparkles' },
  hint: { tone: 'tip', label: '提示', icon: 'sparkles' },
  important: { tone: 'tip', label: '重要', icon: 'sparkles' },
  success: { tone: 'success', label: '成功', icon: 'check' },
  check: { tone: 'success', label: '完成', icon: 'check' },
  done: { tone: 'success', label: '完成', icon: 'check' },
  question: { tone: 'warn', label: '问题', icon: 'help' },
  help: { tone: 'warn', label: '帮助', icon: 'help' },
  faq: { tone: 'warn', label: '常见问答', icon: 'help' },
  warning: { tone: 'warn', label: '注意', icon: 'alert' },
  caution: { tone: 'warn', label: '谨慎', icon: 'alert' },
  attention: { tone: 'warn', label: '注意', icon: 'alert' },
  failure: { tone: 'danger', label: '失败', icon: 'x-circle' },
  fail: { tone: 'danger', label: '失败', icon: 'x-circle' },
  missing: { tone: 'danger', label: '缺失', icon: 'x-circle' },
  danger: { tone: 'danger', label: '警告', icon: 'flame' },
  error: { tone: 'danger', label: '错误', icon: 'x-circle' },
  bug: { tone: 'danger', label: '缺陷', icon: 'bug' },
  example: { tone: 'neutral', label: '示例', icon: 'code' },
  quote: { tone: 'neutral', label: '引用', icon: 'quote' },
  cite: { tone: 'neutral', label: '引用', icon: 'quote' },
};

const SVG_PATHS = {
  pencil:
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  'check-circle':
    '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  sparkles:
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  'x-circle':
    '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  flame:
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  bug: '<path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  quote:
    '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
};

function makeIconNode(iconKey) {
  const inner = SVG_PATHS[iconKey] || SVG_PATHS.info;
  return {
    type: 'html',
    value: `<svg class="obs-callout-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`,
  };
}

function makeChevronNode() {
  return {
    type: 'html',
    value:
      '<svg class="obs-callout-chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z" clip-rule="evenodd"/></svg>',
  };
}

/** 贴合 github-slugger（Astro 默认标题锚点算法）的轻量锚点转换 */
function slugifyHeading(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '');
}

function normalizeImageUrl(rawTarget) {
  const target = rawTarget.trim().replace(/\\/g, '/');
  if (/^https?:\/\//i.test(target) || target.startsWith('/')) return target;
  const cleaned = target.replace(/^\.?\//, '').replace(/^images\//i, '');
  return `/images/${cleaned.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * 构建期扫描文章 frontmatter（仅读取 title / abbrlink / 文件名）
 */
function buildPostLinkIndex(postsDir) {
  const map = new Map();
  if (!existsSync(postsDir)) return map;
  for (const file of readdirSync(postsDir)) {
    if (!file.endsWith('.md') && !file.endsWith('.mdx')) continue;
    const raw = readFileSync(resolve(postsDir, file), 'utf8');
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fmMatch) continue;
    try {
      const data = yaml.load(fmMatch[1]);
      if (!data || typeof data !== 'object' || data.draft) continue;
      const abbr = data.abbrlink != null ? String(data.abbrlink).trim() : '';
      const title = data.title != null ? String(data.title).replace(/\r?\n/g, '').trim() : '';
      if (!abbr) continue;
      const entry = { url: `/posts/${abbr}/`, title: title || basename(file, extname(file)) };
      const stem = basename(file, extname(file)).toLowerCase();
      map.set(stem, entry);
      if (title) map.set(title.toLowerCase(), entry);
      map.set(abbr.toLowerCase(), entry);
    } catch {
      // skip malformed frontmatter
    }
  }
  return map;
}

/**
 * 解析纯文本节点中的：%%行内注释%%、![[嵌入]]、[[双链]]、==高亮==
 */
function transformInlineText(value, postIndex) {
  // 匹配优先级：%%注释%% > ![[嵌入]] > [[双链]] > ==高亮==（排除 ===）
  const tokenRe =
    /%%[\s\S]*?%%|!\[\[([^\]\r\n]+)\]\]|\[\[([^\]\r\n]+)\]\]|(?<!=)==(?!=)([^=\r\n]+?)(?<!=)==(?!=)/g;

  const nodes = [];
  let lastIdx = 0;
  let match;

  while ((match = tokenRe.exec(value)) !== null) {
    if (match.index > lastIdx) {
      nodes.push({ type: 'text', value: value.slice(lastIdx, match.index) });
    }
    const full = match[0];

    if (full.startsWith('%%')) {
      // 隐藏注释：直接丢弃，不输出到 HTML
    } else if (match[1] !== undefined) {
      // ![[嵌入图片或笔记]]
      const parts = match[1].split('|').map((s) => s.trim());
      const rawTarget = parts[0] || '';
      const ext = extname(rawTarget.split('#')[0]).toLowerCase();
      if (IMAGE_EXTS.has(ext)) {
        let alt = '';
        let width;
        if (parts.length === 2) {
          if (/^\d+(?:x\d+)?$/.test(parts[1])) width = parts[1].split('x')[0];
          else alt = parts[1];
        } else if (parts.length >= 3) {
          alt = parts[1];
          if (/^\d+(?:x\d+)?$/.test(parts[2])) width = parts[2].split('x')[0];
        }
        const imgNode = {
          type: 'image',
          url: normalizeImageUrl(rawTarget),
          alt: alt || basename(rawTarget, ext),
        };
        if (width) {
          imgNode.data = {
            hProperties: {
              width: Number(width),
              style: `max-width: min(100%, ${Number(width)}px); height: auto;`,
            },
          };
        }
        nodes.push(imgNode);
      } else {
        // ![[笔记名]] 转为温和内部链接
        const key = rawTarget.replace(/\.mdx?$/i, '').toLowerCase();
        const found = postIndex.get(key);
        const label = parts[1] || found?.title || rawTarget;
        if (found) {
          nodes.push({ type: 'link', url: found.url, children: [{ type: 'text', value: label }] });
        } else {
          nodes.push({
            type: 'span',
            data: { hName: 'span', hProperties: { className: ['obs-wikilink-missing'], title: '未找到对应已发布文章' } },
            children: [{ type: 'text', value: label }],
          });
        }
      }
    } else if (match[2] !== undefined) {
      // [[内部双链]] / [[文章|别名]] / [[文章#小标题|别名]]
      const [rawRef, alias] = match[2].split('|').map((s) => s.trim());
      const hashIdx = rawRef.indexOf('#');
      const noteName = (hashIdx >= 0 ? rawRef.slice(0, hashIdx) : rawRef).trim();
      const heading = (hashIdx >= 0 ? rawRef.slice(hashIdx + 1) : '').trim();

      if (!noteName && heading) {
        // 页内锚点 [[#小标题]]
        nodes.push({
          type: 'link',
          url: `#${slugifyHeading(heading)}`,
          children: [{ type: 'text', value: alias || heading }],
        });
      } else {
        const key = noteName.replace(/\.mdx?$/i, '').toLowerCase();
        const found = postIndex.get(key);
        const defaultLabel = heading ? `${found?.title || noteName} › ${heading}` : (found?.title || noteName);
        const label = alias || defaultLabel;
        if (found) {
          const href = heading ? `${found.url}#${slugifyHeading(heading)}` : found.url;
          nodes.push({
            type: 'link',
            url: href,
            children: [{ type: 'text', value: label }],
          });
        } else {
          nodes.push({
            type: 'span',
            data: { hName: 'span', hProperties: { className: ['obs-wikilink-missing'], title: '未找到对应已发布文章' } },
            children: [{ type: 'text', value: label }],
          });
        }
      }
    } else if (match[3] !== undefined) {
      // ==高亮文字==
      nodes.push({
        type: 'emphasis',
        data: { hName: 'mark', hProperties: { className: ['obs-highlight'] } },
        children: [{ type: 'text', value: match[3] }],
      });
    }

    lastIdx = match.index + full.length;
  }

  if (lastIdx === 0) return null;
  if (lastIdx < value.length) {
    nodes.push({ type: 'text', value: value.slice(lastIdx) });
  }
  return nodes;
}

/** 剔除跨段落的多行 %% ... %% 注释块 */
function stripBlockComments(parent) {
  if (!Array.isArray(parent.children)) return;
  const next = [];
  let inComment = false;

  for (const child of parent.children) {
    if (child.type === 'code' || child.type === 'math') {
      if (!inComment) next.push(child);
      continue;
    }

    if (child.type === 'paragraph' && child.children?.length === 1 && child.children[0].type === 'text') {
      const txt = child.children[0].value.trim();
      if (txt === '%%') {
        inComment = !inComment;
        continue;
      }
      if (!inComment && txt.startsWith('%%') && txt.endsWith('%%') && txt.length >= 4 && !txt.slice(2, -2).includes('%%')) {
        continue;
      }
      if (!inComment && txt.startsWith('%%') && !txt.slice(2).includes('%%')) {
        inComment = true;
        continue;
      }
      if (inComment && txt.endsWith('%%')) {
        inComment = false;
        continue;
      }
    }

    if (inComment) continue;
    stripBlockComments(child);
    next.push(child);
  }
  parent.children = next;
}

/** 将 > [!type][+-] 标题 转换为极简 Callout 卡片（支持原生 <details> 折叠，0 JS） */
function transformCallouts(tree) {
  visit(tree, 'blockquote', (node) => {
    if (!node.children || node.children.length === 0) return;
    const first = node.children[0];
    if (first.type !== 'paragraph' || !first.children || first.children.length === 0) return;
    const lead = first.children[0];
    if (lead.type !== 'text') return;

    const headerRe = /^\[!([a-zA-Z0-9_-]+)\]([+-])?(?:[ \t]+([^\r\n]*))?(\r?\n|$)/;
    const m = lead.value.match(headerRe);
    if (!m) return;

    const rawType = m[1].toLowerCase();
    const fold = m[2] || '';
    const customTitleText = (m[3] || '').trim();
    const meta = CALLOUT_META[rawType] || {
      tone: 'neutral',
      label: rawType.charAt(0).toUpperCase() + rawType.slice(1),
      icon: 'info',
    };

    // 拆分第一段：首行归标题（支持行内格式），换行后的其余节点归正文
    const titleChildren = [];
    const restFirstPara = [];
    const afterMatch = lead.value.slice(m[0].length);
    let crossedNewline = m[4] !== '';

    if (customTitleText) {
      titleChildren.push({ type: 'text', value: customTitleText });
    }
    if (afterMatch) {
      restFirstPara.push({ type: 'text', value: afterMatch });
    }

    for (let i = 1; i < first.children.length; i++) {
      const child = first.children[i];
      if (!crossedNewline) {
        if (child.type === 'break') {
          crossedNewline = true;
          continue;
        }
        if (child.type === 'text') {
          const nlIdx = child.value.search(/\r?\n/);
          if (nlIdx >= 0) {
            const before = child.value.slice(0, nlIdx);
            const after = child.value.slice(nlIdx).replace(/^\r?\n/, '');
            if (before) titleChildren.push({ type: 'text', value: before });
            if (after) restFirstPara.push({ type: 'text', value: after });
            crossedNewline = true;
            continue;
          }
        }
        titleChildren.push(child);
      } else {
        restFirstPara.push(child);
      }
    }

    if (titleChildren.length === 0) {
      titleChildren.push({ type: 'text', value: meta.label });
    }

    const bodyChildren = [];
    if (restFirstPara.length > 0) {
      bodyChildren.push({ type: 'paragraph', children: restFirstPara });
    }
    bodyChildren.push(...node.children.slice(1));

    const isFoldable = fold === '+' || fold === '-';
    const headerNode = {
      type: 'paragraph',
      data: {
        hName: isFoldable ? 'summary' : 'div',
        hProperties: { className: ['obs-callout-title'] },
      },
      children: [
        makeIconNode(meta.icon),
        {
          type: 'span',
          data: { hName: 'span', hProperties: { className: ['obs-callout-title-text'] } },
          children: titleChildren,
        },
        ...(isFoldable ? [makeChevronNode()] : []),
      ],
    };

    const newChildren = [headerNode];
    if (bodyChildren.length > 0) {
      newChildren.push({
        type: 'blockquote',
        data: {
          hName: 'div',
          hProperties: { className: ['obs-callout-body'] },
        },
        children: bodyChildren,
      });
    }

    node.data = {
      hName: isFoldable ? 'details' : 'aside',
      hProperties: {
        className: ['obs-callout', `obs-callout-${meta.tone}`],
        'data-callout': rawType,
        ...(fold === '+' ? { open: true } : {}),
      },
    };
    node.children = newChildren;
  });
}

const SKIP_INLINE_PARENTS = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'link', 'definition']);

export default function remarkObsidian(options = {}) {
  const postsDir = options.postsDir || resolve(process.cwd(), 'src', 'content', 'posts');
  let cachedIndex = null;

  return (tree) => {
    if (!cachedIndex) cachedIndex = buildPostLinkIndex(postsDir);

    // 1. 剥离跨段落 %%注释%%
    stripBlockComments(tree);

    // 2. 转换 > [!callout]（在 remark-breaks 之前运行，首行与正文分隔最准确）
    transformCallouts(tree);

    // 3. 转换行内 %%注释%% / ![[图片]] / [[双链]] / ==高亮==
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || typeof index !== 'number' || SKIP_INLINE_PARENTS.has(parent.type)) return;
      if (!node.value || (!node.value.includes('==') && !node.value.includes('[[') && !node.value.includes('%%'))) {
        return;
      }
      const replacement = transformInlineText(node.value, cachedIndex);
      if (replacement) {
        parent.children.splice(index, 1, ...replacement);
        return index + replacement.length;
      }
    });

    // 4. 清理被行内 %%注释%% 清空后的空段落
    visit(tree, (node) => {
      if (!Array.isArray(node.children)) return;
      node.children = node.children.filter(
        (c) =>
          !(
            c.type === 'paragraph' &&
            c.children &&
            c.children.every((k) => k.type === 'text' && !k.value.trim())
          ),
      );
    });
  };
}
