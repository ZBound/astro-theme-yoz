import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTagResolver, resolveTags } from './tag-rules.mjs';

/**
 * 自动标签：没有手写标签的文章，标签由 GitHub Actions 里的 npm run auto-tags 选好，存进 src/data/auto-tags.json。
 * 站点构建只读这份存档，不联网；存档缺失或损坏时退回到「标题里出现的词表标签」，不会中断构建。
 *
 * @typedef {import('./tag-rules.mjs').TagRules} TagRules
 * @typedef {{ tags: string[], proposed: string[], chars: number }} AutoTagEntry
 *   tags 从词表里选中的；proposed 词表里没有、由 AI 提名的；chars 选标签时的正文长度
 * @typedef {{ key: string, title: string, tags: string[] }} TaggablePost key 为 abbrlink，tags 为手写标签
 */

/** 同一个提名攒够这么多篇文章，自动加入词表 */
export const PROMOTE_AT = 3;
/** 每篇文章最多几个自动标签 */
export const MAX_TAGS = 4;

export function autoTagsPath(rootDir = process.cwd()) {
  return resolve(rootDir, 'src', 'data', 'auto-tags.json');
}

/** @param {unknown} value @returns {string[]} */
const strings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim() !== '') : []);

/** 读取存档；文件不存在返回空，内容损坏则抛出异常 @returns {Record<string, AutoTagEntry>} */
export function readAutoTags(filePath = autoTagsPath()) {
  if (!existsSync(filePath)) return {};
  let data;
  try {
    data = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('内容应为一个对象');
  } catch (err) {
    throw new Error(`自动标签存档无法读取：${filePath}\n${err instanceof Error ? err.message : err}`);
  }
  return Object.fromEntries(
    Object.entries(data).map(([key, entry]) => [
      key,
      { tags: strings(entry?.tags), proposed: strings(entry?.proposed), chars: Number(entry?.chars) || 0 },
    ]),
  );
}

let warned = false;
/** 供站点构建使用：存档损坏时只警告，不中断发布 @returns {Record<string, AutoTagEntry>} */
export function readAutoTagsSafely(filePath = autoTagsPath()) {
  try {
    return readAutoTags(filePath);
  } catch (err) {
    if (!warned) console.warn(`[tags] ${err instanceof Error ? err.message : err}\n[tags] 本次改用标题匹配，不影响发布`);
    warned = true;
    return {};
  }
}

/** 每篇一行、按键排序，改动一篇只影响一行 @param {Record<string, AutoTagEntry>} entries */
export function formatAutoTags(entries) {
  const lines = Object.keys(entries)
    .sort()
    .map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(entries[key])}`);
  return lines.length > 0 ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}

/** @param {Record<string, AutoTagEntry>} entries */
export function saveAutoTags(entries, filePath = autoTagsPath()) {
  writeFileSync(filePath, formatAutoTags(entries), 'utf8');
}

/**
 * term 在 source 里出现的次数，两者都应已转为小写。
 * 西文按整词匹配，避免 java 命中 javascript、c 命中 c++。
 * @param {string} source @param {string} term
 */
export function countTerm(source, term) {
  if (!term || !source.includes(term)) return 0;
  if (!/^[\x20-\x7e]+$/.test(term)) return source.split(term).length - 1;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9+#])`, 'g'))?.length ?? 0;
}

/**
 * 算出每篇文章的标签：手写的优先；没有手写的用存档；存档也没有就看标题里出现了哪些词表标签。
 * @param {TaggablePost[]} posts
 * @param {TagRules} rules
 * @param {Record<string, AutoTagEntry>} entries
 */
export function planTags(posts, rules, entries) {
  const resolveTag = createTagResolver(rules);
  const blocked = new Set(rules.blocked.map((tag) => tag.toLowerCase()));
  const manual = posts.map((post) => resolveTags(post.tags, resolveTag));
  const used = posts.map((post, i) => (manual[i].length === 0 ? entries[post.key] : undefined));

  /** 小写 -> 词表里的写法 @type {Map<string, string>} */
  const names = new Map();
  /** @param {string} tag */
  const learn = (tag) => {
    const name = resolveTag(tag);
    const key = name.toLowerCase();
    if (name && !blocked.has(key) && !names.has(key)) names.set(key, name);
  };
  /** 至少在 min 篇文章里出现过的标签 @param {string[][]} lists @param {number} min */
  const frequent = (lists, min) => {
    /** @type {Map<string, { name: string, count: number }>} */
    const counts = new Map();
    for (const list of lists) {
      for (const [key, name] of new Map(list.map((tag) => [resolveTag(tag).toLowerCase(), resolveTag(tag)]))) {
        counts.set(key, { name: counts.get(key)?.name ?? name, count: (counts.get(key)?.count ?? 0) + 1 });
      }
    }
    return [...counts.values()].filter(({ count }) => count >= min).map(({ name }) => name);
  };

  // 词表 = 规则里写明的 + 手写过两次以上的 + 已经自动选用的 + 提名攒够篇数的
  rules.vocabulary.forEach(learn);
  frequent(manual, 2).forEach(learn);
  used.forEach((entry) => entry?.tags.forEach(learn));
  const proposals = used.map((entry) => entry?.proposed ?? []);
  frequent(proposals, PROMOTE_AT).forEach(learn);

  /** @param {string[]} tags */
  const known = (tags) => [
    ...new Set(tags.flatMap((tag) => names.get(resolveTag(tag).toLowerCase()) ?? [])),
  ].slice(0, MAX_TAGS);

  return {
    vocabulary: [...names.values()],
    /** 提名过、还没进词表的 */
    pending: frequent(proposals, 1).filter((tag) => !names.has(tag.toLowerCase()) && !blocked.has(tag.toLowerCase())),
    tags: posts.map((post, i) => {
      if (manual[i].length > 0) return manual[i];
      const entry = used[i];
      const chosen = entry ? known([...entry.tags, ...entry.proposed]) : [];
      return chosen.length > 0 ? chosen : matchTitle(post.title, names, rules);
    }),
    /** 该篇是否没有手写标签 */
    auto: manual.map((tags) => tags.length === 0),
  };
}

/** 标题里明确出现的词表标签（含旧名） @param {string} title @param {Map<string, string>} names @param {TagRules} rules */
function matchTitle(title, names, rules) {
  const source = title.toLowerCase();
  return [...names.values()]
    .filter((name) =>
      [name, ...(rules.aliases[name] ?? [])].some((term) => term.length > 1 && countTerm(source, term.toLowerCase()) > 0),
    )
    .slice(0, MAX_TAGS);
}

/**
 * 去掉文章数不足 minPosts 的标签，避免出现点进去只有一篇文章的标签页；keep 里的标签始终保留。
 * @param {string[][]} tagLists @param {TagRules} rules
 */
export function hideRareTags(tagLists, rules) {
  if (rules.minPosts <= 1) return tagLists;
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const tags of tagLists) for (const tag of new Set(tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const keep = new Set(rules.keep.map((tag) => tag.toLowerCase()));
  return tagLists.map((tags) =>
    tags.filter((tag) => (counts.get(tag) ?? 0) >= rules.minPosts || keep.has(tag.toLowerCase())),
  );
}
