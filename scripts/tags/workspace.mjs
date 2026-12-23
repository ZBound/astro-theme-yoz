import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { autoTagsPath, planTags, readAutoTagsSafely } from '../../src/lib/auto-tags.mjs';
import { createTagResolver, loadTagRules, saveTagRules } from '../../src/lib/tag-rules.mjs';
import { digestPost, findDuplicateGroups, findRelatedTags, suggestTags } from './analyze.mjs';
import { writeTags } from './front-matter.mjs';
import { readPosts } from './read-posts.mjs';

const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameTag = (a, b) => a.toLowerCase() === b.toLowerCase();
/** 不增不减，只把旧名换成正式名、去掉重复 */
const normalizeOnly = (tags) => tags;

function cleanTagName(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '');
  if (!name) throw new Error('标签名不能为空');
  // 标签名就是网址的一段（/tags/名字/），斜杠会让页面生成到别的目录
  if (/[/\\]/.test(name)) throw new Error('标签名不能包含斜杠');
  return name;
}

/**
 * 一个文章目录 + 一份标签规则。每次操作都现读现写磁盘上的 .md 文件，不保存任何副本，
 * 所以可以和 Obsidian 或任何编辑器同时使用。
 */
export function createWorkspace({ postsDir, rulesPath, autoPath = autoTagsPath() }) {
  const digests = new Map();
  const history = [];

  /** 读取全部文章，tags 为最终生效的标签；auto 表示没有手写标签，标签来自自动标签存档 */
  function readAll(rules) {
    const { posts, broken, ignored } = readPosts(postsDir);
    const entries = readAutoTagsSafely(autoPath);
    const plan = planTags(posts.map(({ key, title, rawTags }) => ({ key, title, tags: rawTags })), rules, entries);
    posts.forEach((post, i) => {
      post.tags = plan.tags[i];
      post.auto = plan.auto[i] && post.tags.length > 0;
    });
    return { posts, broken, ignored, entries };
  }

  function digestOf(post) {
    const cached = digests.get(post.file);
    if (cached?.raw === post.raw) return cached.digest;
    const digest = digestPost(post.title, post.body);
    digests.set(post.file, { raw: post.raw, digest });
    return digest;
  }

  function getState() {
    const rules = loadTagRules(rulesPath);
    const { posts, broken, ignored } = readAll(rules);
    for (const post of posts) post.digest = digestOf(post);

    const counts = new Map();
    for (const post of posts) for (const tag of post.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const tags = [...counts]
      .map(([name, count]) => ({
        name,
        count,
        aliases: rules.aliases[name] ?? [],
        keep: rules.keep.some((k) => sameTag(k, name)),
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN', { caseFirst: 'upper' }));

    const suggestions = suggestTags(posts, tags);
    const groups = findDuplicateGroups(tags, rules.distinct);
    const grouped = new Set(groups.flatMap((g) => g.tags.map((t) => t.name)));

    const orphans = tags
      .filter((t) => t.count === 1 && !t.keep && !grouped.has(t.name))
      .map(({ name }) => ({ name, i: posts.findIndex((p) => p.tags.includes(name)) }))
      // 自动标签的孤篇不用人管：网站上先隐藏，凑够篇数自然出现
      .filter(({ i }) => !posts[i].auto)
      .map(({ name, i }) => {
        const into = findRelatedTags(name, tags);
        return {
          tag: name,
          file: posts[i].file,
          title: posts[i].title,
          others: posts[i].tags.filter((t) => t !== name),
          into,
          // 内容合适但名字无关的，只换这一篇，不写进规则
          swap: suggestions[i].filter((s) => counts.get(s.tag) >= 2 && !into.includes(s.tag)),
          adopt: posts
            .filter((_, j) => suggestions[j].some((s) => s.tag === name))
            .slice(0, 3)
            .map((p) => ({ file: p.file, title: p.title })),
        };
      });

    return {
      dir: postsDir,
      minPosts: rules.minPosts,
      tags,
      groups,
      orphans,
      pending: posts
        .filter((p) => !p.auto && !sameList(p.rawTags, p.tags))
        .map((p) => ({ file: p.file, title: p.title, from: p.rawTags, to: p.tags })),
      posts: posts
        .map((p, i) => ({
          file: p.file,
          title: p.title,
          date: p.data.date instanceof Date && !Number.isNaN(p.data.date.getTime()) ? p.data.date.toISOString().slice(0, 10) : '',
          draft: p.data.draft === true,
          modified: statSync(p.path, { throwIfNoEntry: false })?.mtimeMs ?? 0,
          tags: p.tags,
          auto: p.auto,
          suggest: p.auto ? [] : suggestions[i],
        }))
        .sort((a, b) => b.modified - a.modified),
      broken,
      ignored,
      undo: history.at(-1)?.label ?? null,
    };
  }

  /**
   * 所有修改都走这里：先算好全部文件的新内容，任何一篇无法安全改写就整体放弃，再统一写入并记入撤销历史。
   * @param {string} label
   * @param {(ctx: { rules: import('../../src/lib/tag-rules.mjs').TagRules, nameOf: (name: string, from?: string[]) => string, usedByAuto: (name: string) => boolean }) =>
   *   void | ((tags: string[], post: { file: string, auto: boolean }) => string[])} prepare 修改规则，并返回对每篇标签（已换成正式名）的改法
   */
  function commit(label, prepare) {
    const rules = loadTagRules(rulesPath);
    const rulesBefore = JSON.stringify(rules);
    const resolveTag = createTagResolver(rules);
    const { posts, entries } = readAll(rules);

    // 用户输入的名字对齐到已有标签：旧名换成正式名，只差大小写的用现有写法。
    // from 里的标签即将消失，不参与对齐，这样才能把「astro」改名成「Astro」
    const nameOf = (input, from = []) => {
      const name = cleanTagName(input);
      const resolved = resolveTag(name);
      if (resolved !== name && !from.includes(resolved)) return resolved;
      return posts.flatMap((p) => p.tags).find((t) => sameTag(t, name) && !from.includes(t)) ?? name;
    };

    const usedByAuto = (name) =>
      Object.values(entries).some(({ tags, proposed }) => [...tags, ...proposed].some((t) => sameTag(resolveTag(t), name)));

    const changeTags = prepare({ rules, nameOf, usedByAuto });
    const files = [];
    for (const post of changeTags ? posts : []) {
      const next = Array.from(new Set(changeTags(post.tags, post)));
      // 没受影响的文章不动，哪怕它写着旧名，那是 applyRules 的事
      if (sameList(post.rawTags, next) || ((changeTags !== normalizeOnly || post.auto) && sameList(post.tags, next))) continue;
      try {
        files.push({ path: post.path, before: post.raw, after: writeTags(post.raw, next) });
      } catch (err) {
        throw new Error(`《${post.title}》（${post.file}）：${err.message}。没有改动任何文件`);
      }
    }

    const rulesChanged = JSON.stringify(rules) !== rulesBefore;
    if (files.length === 0 && !rulesChanged) return { message: '没有需要改动的地方' };
    for (const { path, after } of files) writeFileSync(path, after, 'utf8');
    if (rulesChanged) saveTagRules(rules, rulesPath);
    history.push({ label, files, rulesBefore: rulesChanged ? JSON.parse(rulesBefore) : null });
    return { message: files.length > 0 ? `${label}，改了 ${files.length} 篇文章` : label };
  }

  const actions = {
    /** 合并或改名：[{ from: ['js'], to: 'JavaScript' }]。旧名会记进规则，以后再写也自动归到新名 */
    merge({ groups }) {
      const label =
        groups.length === 1
          ? `已把「${groups[0].from.filter((f) => f !== groups[0].to).join('、')}」改为「${groups[0].to}」`
          : `已合并 ${groups.length} 组标签`;
      return commit(label, ({ rules, nameOf }) => {
        const targets = new Map();
        for (const { from, to } of groups) {
          const target = from.includes(to) ? to : nameOf(to, from);
          const olds = new Set(rules.aliases[target] ?? []);
          for (const name of from) {
            if (name === target) continue;
            targets.set(name, target);
            olds.add(name);
            for (const old of rules.aliases[name] ?? []) olds.add(old);
            delete rules.aliases[name];
          }
          olds.delete(target);
          rules.aliases[target] = [...olds];

          const rename = (name) => (from.some((f) => sameTag(f, name)) ? target : name);
          rules.keep = [...new Set(rules.keep.map(rename))];
          rules.vocabulary = [...new Set(rules.vocabulary.map(rename))];
          rules.blocked = rules.blocked.filter((b) => !sameTag(b, target));
          rules.distinct = rules.distinct.map((g) => [...new Set(g.map(rename))]).filter((g) => g.length > 1);
        }
        // 自动标签靠规则里的旧名生效，不往文章里写
        return (tags, post) => (post.auto ? tags : tags.map((tag) => targets.get(tag) ?? tag));
      });
    },

    /** 从全部文章里删掉一个标签 */
    remove({ tag }) {
      return commit(`已删除标签「${tag}」`, ({ rules, usedByAuto }) => {
        // 自动选用过的标签要明确禁用，否则下次还会出现；此时保留旧名，让它们一起失效
        if (usedByAuto(tag)) rules.blocked.push(tag);
        else delete rules.aliases[tag];
        rules.keep = rules.keep.filter((k) => !sameTag(k, tag));
        rules.vocabulary = rules.vocabulary.filter((v) => !sameTag(v, tag));
        return (tags, post) => (post.auto ? tags : tags.filter((t) => t !== tag));
      });
    },

    /** 给文章增减标签：[{ file, add: [], remove: [] }] */
    edit({ edits }) {
      const added = edits.flatMap((e) => e.add ?? []);
      const removed = edits.flatMap((e) => e.remove ?? []);
      const label =
        edits.length > 1
          ? '已填上推荐标签'
          : [added.length && `已添加「${added.join('、')}」`, removed.length && `已移除「${removed.join('、')}」`]
              .filter(Boolean)
              .join('，');
      return commit(label, ({ nameOf }) => {
        const changes = new Map(
          edits.map(({ file, add = [], remove = [] }) => [file, { add: add.map((t) => nameOf(t)), remove }]),
        );
        // 在自动标签的基础上增减，会把结果写进文章，从此以手写为准
        return (tags, post) => {
          const change = changes.get(post.file);
          return change ? [...tags.filter((t) => !change.remove.includes(t)), ...change.add] : tags;
        };
      });
    },

    /** 只有一篇也保留，不再提醒 */
    keep({ tag, keep }) {
      return commit(keep ? `「${tag}」以后不再提醒` : `「${tag}」恢复提醒`, ({ rules }) => {
        rules.keep = rules.keep.filter((k) => !sameTag(k, tag));
        if (keep) rules.keep.push(tag);
      });
    },

    /** 看着像但不是一回事，不再建议合并 */
    distinct({ tags }) {
      return commit(`已记住「${tags.join('」「')}」不是一回事`, ({ rules }) => {
        rules.distinct.push(tags);
      });
    },

    /** 取消一条旧名规则（已经改过的文章不会变回去） */
    forget({ tag, alias }) {
      return commit(`「${alias}」不再自动归入「${tag}」`, ({ rules }) => {
        const rest = (rules.aliases[tag] ?? []).filter((a) => a !== alias);
        if (rest.length > 0) rules.aliases[tag] = rest;
        else delete rules.aliases[tag];
      });
    },

    /** 把文章里写的旧名、重复标签改写成正式名 */
    applyRules() {
      return commit('已统一标签写法', () => normalizeOnly);
    },

    /** 撤销上一步。文件在那之后又被改过的话跳过，不覆盖新内容 */
    undo() {
      const step = history.pop();
      if (!step) return { message: '没有可以撤销的操作' };
      const skipped = [];
      for (const { path, before, after } of step.files) {
        let current = null;
        try {
          current = readFileSync(path, 'utf8');
        } catch {
          // 文件已被移动或删除
        }
        if (current === after) writeFileSync(path, before, 'utf8');
        else skipped.push(path);
      }
      if (step.rulesBefore) saveTagRules(step.rulesBefore, rulesPath);
      const note = skipped.length > 0 ? `；有 ${skipped.length} 篇之后又被改过，没有动` : '';
      return { message: `已撤销：${step.label.replace(/^已/, '')}${note}` };
    },
  };

  return { getState, actions };
}
