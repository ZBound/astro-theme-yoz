import { getCollection, type CollectionEntry } from 'astro:content';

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

export function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMonthDay(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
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

function sortPosts(a: PostEntry, b: PostEntry): number {
  if (a.data.top && !b.data.top) return -1;
  if (!a.data.top && b.data.top) return 1;
  return b.data.date.getTime() - a.data.date.getTime();
}

export async function getAllRawPosts(): Promise<PostEntry[]> {
  const all = await getCollection('posts', ({ data }) => !data.draft);
  return all.sort(sortPosts);
}

export async function getPublicRawPosts(): Promise<PostEntry[]> {
  return getAllRawPosts();
}

export function toSafeSummary(post: PostEntry): PostSummary {
  const words = countWords(post.body);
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

export async function getBlogStats(): Promise<{
  postCount: number;
  tagCount: number;
  totalWordsDisplay: string;
}> {
  const posts = await getAllRawPosts();
  const tagSet = new Set<string>();
  let totalWords = 0;
  for (const p of posts) {
    for (const t of p.data.tags) tagSet.add(t);
    totalWords += countWords(p.body);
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
}

export async function getTagCounts(): Promise<Array<{ tag: string; count: number }>> {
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
}
