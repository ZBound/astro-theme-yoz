import { getCollection, type CollectionEntry } from 'astro:content';
import { hideRareTags, planTags, readAutoTagsSafely } from './auto-tags.mjs';
import { loadTagRules } from './tag-rules.mjs';

export type PostEntry = CollectionEntry<'posts'>;

export interface PostSummary {
  id: string;
  abbrlink: string;
  url: string;
  title: string;
  date: Date;
  tags: string[];
  cover?: string;
  summary: string;
  top: boolean;
  wordCount: number;
}

/** 兼容别名 */
export type SafePostSummary = PostSummary;

/*
 * front-matter 中不带时区的时间（如 `date: 2025-01-01 23:30:00`，也是 `npm run new` 生成的格式）
 * 会被 YAML 解析为 UTC。这里统一按 UTC 读取年月日，页面显示的就是文件里写的日期，
 * 不再随构建机器时区（本地 UTC+8 / CI 的 UTC）变化。
 */
export function getPostYear(date: Date): number {
  return date.getUTCFullYear();
}

export function formatDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMonthDay(date: Date): string {
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${m}-${d}`;
}

/**
 * 检测正文是否包含 LaTeX 数学公式（忽略代码块与行内代码），用于按需加载 KaTeX 样式
 */
export function hasLatexMath(body: string | undefined): boolean {
  if (!body || !body.includes('$')) return false;
  const stripped = body
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\r\n]*`/g, '')
    .replace(/%%[\s\S]*?%%/g, '');
  return /\$\$[\s\S]+?\$\$|(?<!\\)(?<!\$)\$(?!\s)[^$\r\n]+?(?<!\s)\$(?!\$)/.test(stripped);
}

/**
 * 去除 Markdown / Obsidian 标记生成纯文本摘要
 */
export function extractSummary(body: string | undefined, maxLen = 140): string {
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
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen).trim()}…`;
}

/**
 * 统计中英文有效字数（自动忽略 Obsidian %%隐藏注释%%）
 */
export function countWords(body: string | undefined): number {
  if (!body) return 0;
  const cleaned = body
    .replace(/```[\s\S]*?```/g, '')
    .replace(/%%[\s\S]*?%%/g, '')
    .replace(/!\[\[[^\]]+\]\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
  const cjk = (cleaned.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (cleaned.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[a-zA-Z0-9_]+/g) || []).length;
  return cjk + latin;
}

export function estimateReadingMinutes(wordCount: number): number {
  return Math.max(1, Math.ceil(wordCount / 350));
}

function sortByDateDesc(a: { data: { date: Date } }, b: { data: { date: Date } }): number {
  return b.data.date.getTime() - a.data.date.getTime();
}

function sortPosts(a: PostEntry, b: PostEntry): number {
  if (a.data.top && !b.data.top) return -1;
  if (!a.data.top && b.data.top) return 1;
  return sortByDateDesc(a, b);
}

const warnedTagVariants = new Set<string>();

/**
 * 只有大小写不同的标签（如 Windows / windows）合并为同一个标签。
 * Windows、macOS 的文件系统不区分大小写，两种写法会生成 tags/Windows/ 与 tags/windows/
 * 同一个目录，后写的覆盖先写的。合并时沿用最早一篇文章里的写法，已有标签地址保持不变。
 */
function unifyTagCase(posts: PostEntry[]): PostEntry[] {
  const canonical = new Map<string, string>();
  const variants = new Map<string, Set<string>>();
  const byDateAsc = [...posts].sort((a, b) => a.data.date.getTime() - b.data.date.getTime());
  for (const post of byDateAsc) {
    for (const tag of post.data.tags) {
      const key = tag.toLowerCase();
      const first = canonical.get(key);
      if (first === undefined) {
        canonical.set(key, tag);
      } else if (first !== tag) {
        if (!variants.has(key)) variants.set(key, new Set([first]));
        variants.get(key)!.add(tag);
      }
    }
  }
  if (variants.size === 0) return posts;

  for (const [key, names] of variants) {
    const signature = [...names].join(' / ');
    if (warnedTagVariants.has(signature)) continue;
    warnedTagVariants.add(signature);
    console.warn(`[tags] 标签「${signature}」只有大小写不同，已合并为「${canonical.get(key)}」`);
  }

  return posts.map((post) => {
    if (!post.data.tags.some((tag) => canonical.get(tag.toLowerCase()) !== tag)) return post;
    const tags = Array.from(new Set(post.data.tags.map((tag) => canonical.get(tag.toLowerCase())!)));
    return { ...post, data: { ...post.data, tags } };
  });
}

/** 依次换上每篇文章的标签 */
function withTags(posts: PostEntry[], tagLists: string[][]): PostEntry[] {
  return posts.map((post, i) => ({ ...post, data: { ...post.data, tags: tagLists[i] } }));
}

/**
 * 全部公开文章，标签已按 src/data/tags.yml 与自动标签存档处理完毕：
 * 手写优先、没有手写的用自动标签，再合并大小写、隐藏文章数不足的标签。
 */
const getPublishedPosts = memoInProd(async (): Promise<PostEntry[]> => {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  const rules = loadTagRules();
  const { tags } = planTags(
    posts.map(({ data }) => ({ key: data.abbrlink, title: data.title, tags: data.tags })),
    rules,
    readAutoTagsSafely(),
  );
  const unified = unifyTagCase(withTags(posts, tags));
  return withTags(unified, hideRareTags(unified.map((post) => post.data.tags), rules));
});

/** 首页 / 标签页列表顺序：置顶优先，其余按日期倒序 */
export async function getAllRawPosts(): Promise<PostEntry[]> {
  return [...(await getPublishedPosts())].sort(sortPosts);
}

/** 纯时间线顺序（忽略置顶）：用于归档页与「较新 / 较早一篇」导航 */
export async function getPostsByDate(): Promise<PostEntry[]> {
  return [...(await getPublishedPosts())].sort(sortByDateDesc);
}

export async function getPublicRawPosts(): Promise<PostEntry[]> {
  return getAllRawPosts();
}

// 每个页面的侧栏都会统计全站字数。getCollection() 每次调用都会返回新的条目对象，
// 不能按对象缓存，这里用「id + 内容摘要」作键：生产构建只算一次，dev 下改了文章会自动重算。
const wordCountCache = new Map<string, number>();
function cachedWordCount(post: PostEntry): number {
  // digest 是内容层在运行时附带的内容摘要，类型定义里没有声明
  const { digest } = post as PostEntry & { digest?: string };
  const key = `${post.id}\0${digest ?? ''}`;
  let n = wordCountCache.get(key);
  if (n === undefined) {
    n = countWords(post.body);
    wordCountCache.set(key, n);
  }
  return n;
}

/** 生产构建期间文章不会变化，侧栏统计在每个页面都会用到，只计算一次；dev 下每次重新计算 */
function memoInProd<T>(fn: () => Promise<T>): () => Promise<T> {
  if (import.meta.env.DEV) return fn;
  let cached: Promise<T> | null = null;
  return () => (cached ??= fn());
}

export function toSafeSummary(post: PostEntry): PostSummary {
  const words = cachedWordCount(post);
  return {
    id: post.id,
    abbrlink: post.data.abbrlink,
    url: `/posts/${post.data.abbrlink}/`,
    title: post.data.title,
    date: post.data.date,
    tags: post.data.tags,
    cover: post.data.cover || undefined,
    summary: post.data.description?.trim() || extractSummary(post.body),
    top: post.data.top,
    wordCount: words,
  };
}

export async function getAllSafeSummaries(): Promise<PostSummary[]> {
  const posts = await getAllRawPosts();
  return posts.map(toSafeSummary);
}

export const getBlogStats = memoInProd(async (): Promise<{
  postCount: number;
  tagCount: number;
  totalWordsDisplay: string;
}> => {
  const posts = await getAllRawPosts();
  const tagSet = new Set<string>();
  let totalWords = 0;
  for (const p of posts) {
    for (const t of p.data.tags) tagSet.add(t);
    totalWords += cachedWordCount(p);
  }
  const totalWordsDisplay =
    totalWords >= 10000
      ? `${(totalWords / 10000).toFixed(1)} 万字`
      : `${totalWords} 字`;
  return {
    postCount: posts.length,
    tagCount: tagSet.size,
    totalWordsDisplay,
  };
});

export const getTagCounts = memoInProd(async (): Promise<Array<{ tag: string; count: number }>> => {
  const posts = await getAllRawPosts();
  const map = new Map<string, number>();
  for (const p of posts) {
    for (const t of p.data.tags) {
      map.set(t, (map.get(t) || 0) + 1);
    }
  }
  return Array.from(map.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
});
