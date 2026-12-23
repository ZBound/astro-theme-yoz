import { countTerm } from '../../src/lib/auto-tags.mjs';

/**
 * 标签分析：找出疑似重复的标签，并根据正文推荐已有标签。全部在本地计算，不联网。
 */

// 字面上看不出来、但基本是同一个意思的叫法。只用来提示，是否合并由人决定
const SYNONYMS = [
  ['JavaScript', 'js', 'ecmascript'],
  ['TypeScript', 'ts'],
  ['Python', 'py'],
  ['Go', 'golang'],
  ['Rust', 'rustlang'],
  ['C++', 'cpp'],
  ['C#', 'csharp'],
  ['Vue', 'vuejs'],
  ['React', 'reactjs'],
  ['Next.js', 'next'],
  ['Node.js', 'node'],
  ['Kubernetes', 'k8s'],
  ['PostgreSQL', 'postgres', 'pgsql'],
  ['AI', '人工智能'],
  ['LLM', '大模型', '大语言模型'],
  ['机器学习', 'machine learning', 'ml'],
  ['深度学习', 'deep learning'],
  ['前端', 'frontend', 'web前端'],
  ['后端', 'backend'],
  ['数据库', 'database', 'db'],
  ['算法', 'algorithm', 'algorithms'],
  ['服务器', 'server', 'vps'],
  ['运维', 'devops', 'ops'],
  ['网络', 'network'],
  ['安全', 'security', '网络安全', '信息安全'],
  ['部署', 'deploy', 'deployment'],
  ['开源', 'open source'],
  ['博客', 'blog', '建站'],
  ['教程', 'tutorial', '指南', 'guide'],
  ['工具', 'tool', 'tools', '软件', 'software'],
  ['效率', 'productivity'],
  ['随笔', '随想', '杂谈', '杂记', '碎碎念', '闲聊'],
  ['生活', '日常', 'life', 'daily'],
  ['读书', '阅读', '书评', 'reading'],
  ['旅行', '旅游', '游记', 'travel'],
  ['摄影', 'photography'],
  ['音乐', 'music'],
  ['游戏', 'game', 'games', 'gaming'],
  ['动漫', '动画', '番剧', '追番', 'anime'],
  ['电影', '影评', 'movie', 'movies'],
  ['年终总结', '年度总结', '年末总结'],
  ['翻译', '译文', 'translation'],
];

// 去掉后不影响含义的泛称：「Docker 教程」和「Docker」多半是同一个标签
const GENERIC_SUFFIX = /(开发|技术|学习|笔记|教程|相关|系列|入门|语言|编程|分享|记录|使用|指南|心得|折腾)$/;

/** 忽略大小写、全半角、空格与连接符后的写法 */
export function looseKey(tag) {
  return tag
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[\s\-_·・]+/g, '')
    .replace(/\.(?=[a-z])/g, '');
}

function coreKey(tag) {
  let key = looseKey(tag);
  while (GENERIC_SUFFIX.test(key) && key.replace(GENERIC_SUFFIX, '').length >= 2) {
    key = key.replace(GENERIC_SUFFIX, '');
  }
  return key;
}

const SYNONYM_GROUP = new Map(SYNONYMS.flatMap((names, i) => names.map((name) => [looseKey(name), i])));

function synonymsOf(tag) {
  const group = SYNONYM_GROUP.get(looseKey(tag));
  return group === undefined ? [] : SYNONYMS[group];
}

/** 编辑距离是否不超过 max（相邻字母写反算 1） */
function withinDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length] <= max;
}

/** 两个标签为什么像重复；不像则返回 null。strict 表示只有写法不同，可以放心批量合并 */
export function compareTags(a, b) {
  const [ka, kb] = [looseKey(a), looseKey(b)];
  if (ka === kb) return { strict: true, reason: '只是大小写、空格或符号不同' };
  const [ca, cb] = [coreKey(a), coreKey(b)];
  if (ca === cb) return { strict: false, reason: '只差「教程」「笔记」这类泛称' };
  const group = SYNONYM_GROUP.get(ka) ?? SYNONYM_GROUP.get(ca);
  if (group !== undefined && group === (SYNONYM_GROUP.get(kb) ?? SYNONYM_GROUP.get(cb))) {
    return { strict: false, reason: '意思相近的不同叫法' };
  }
  // 拼写接近只看纯字母的长单词；中文差一个字、版本号不同（Vue2 / Vue3）往往就是两回事
  if (/^[a-z]+$/.test(ka) && /^[a-z]+$/.test(kb)) {
    const shorter = Math.min(ka.length, kb.length);
    if (shorter >= 4 && (`${ka}s` === kb || `${kb}s` === ka)) return { strict: false, reason: '单复数不同' };
    if (shorter >= 5 && withinDistance(ka, kb, shorter >= 10 ? 2 : 1)) return { strict: false, reason: '拼写很接近' };
  }
  return null;
}

/**
 * 把疑似重复的标签归成组。
 * @param {Array<{ name: string, count: number }>} tags 按篇数从多到少
 * @param {string[][]} distinct 用户确认过「不是一回事」的组合
 */
export function findDuplicateGroups(tags, distinct) {
  const pairKey = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join('\0');
  const ignored = new Set();
  for (const group of distinct) {
    group.forEach((a, i) => group.slice(i + 1).forEach((b) => ignored.add(pairKey(a, b))));
  }

  const parent = tags.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const links = [];
  for (let i = 0; i < tags.length; i++) {
    for (let j = i + 1; j < tags.length; j++) {
      const match = compareTags(tags[i].name, tags[j].name);
      // 只差大小写的标签在站点上本来就会合并，不存在「不是一回事」
      const sameName = tags[i].name.toLowerCase() === tags[j].name.toLowerCase();
      if (!match || (!sameName && ignored.has(pairKey(tags[i].name, tags[j].name)))) continue;
      links.push({ i, ...match });
      parent[find(j)] = find(i);
    }
  }

  const groups = new Map();
  for (const { i, strict, reason } of links) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, { strict: true, reasons: new Set(), tags: [] });
    const group = groups.get(root);
    group.strict &&= strict;
    group.reasons.add(reason);
  }
  tags.forEach((tag, i) => groups.get(find(i))?.tags.push(tag));
  // 排在第一的是默认保留的名字：文章多的优先，其次是通行写法、带大写的、更短的
  const preference = [
    (t) => t.count,
    (t) => Number(synonymsOf(t.name)[0] === t.name),
    (t) => Number(/[A-Z]/.test(t.name)),
    (t) => -t.name.length,
  ];
  for (const group of groups.values()) {
    group.tags.sort((a, b) => preference.reduce((order, score) => order || score(b) - score(a), 0));
  }
  return [...groups.values()]
    .map((g) => ({ strict: g.strict, reason: [...g.reasons].join('；'), tags: g.tags }))
    .sort((a, b) => Number(b.strict) - Number(a.strict));
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });

/** 把一篇文章整理成便于匹配的文本与词频 */
export function digestPost(title, body) {
  const headings = [];
  const text = body
    .replace(/%%[\s\S]*?%%/g, ' ')
    // 代码内容不算正文，只留下语言名，写了很多 ```python 的文章会更倾向 Python
    .replace(/^[ \t]*(`{3,}|~{3,})[ \t]*([\w+#-]*)[\s\S]*?^[ \t]*\1[ \t]*$/gm, ' $2 ')
    .replace(/!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\]/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/<[^>\n]+>/g, ' ')
    .replace(/^#{1,6}\s+(.+)$/gm, (_, heading) => (headings.push(heading), heading));

  const words = new Map();
  const add = (source, weight) => {
    for (const { segment, isWordLike } of segmenter.segment(source.toLowerCase())) {
      if (!isWordLike || segment.length < 2 || /^\d+$/.test(segment)) continue;
      words.set(segment, (words.get(segment) ?? 0) + weight);
    }
  };
  add(title, 4);
  add(text, 1);
  return { title: title.toLowerCase(), headings: headings.join('\n').toLowerCase(), text: text.toLowerCase(), words };
}

/**
 * 为每篇文章推荐已有标签：看标签（及旧名、同义叫法）在标题、小标题、正文里出现的情况，
 * 再参考内容相近的文章用了什么标签。
 *
 * @param {Array<{ title: string, tags: string[], digest: ReturnType<typeof digestPost> }>} posts
 * @param {Array<{ name: string, count: number, aliases: string[] }>} tags
 * @returns {Array<Array<{ tag: string, why: string }>>} 与 posts 一一对应，按把握从大到小
 */
export function suggestTags(posts, tags) {
  const neighbors = findNeighbors(posts);
  const scores = posts.map(() => new Map());

  for (const { name, count, aliases } of tags) {
    const terms = [...new Set([name, ...aliases, ...synonymsOf(name)].map((t) => t.toLowerCase().replace(/^#+/, '')))]
      // 单个字母或汉字到处都是，没有参考价值
      .filter((term) => term.length > 1);
    const hits = posts.map(({ digest }) => {
      const sum = (source) => terms.reduce((n, term) => n + countTerm(source, term), 0);
      return { title: sum(digest.title), headings: sum(digest.headings), text: sum(digest.text) };
    });
    // 大部分文章都会提到的词（如「博客」）说明不了什么，正文命中要打折
    const spread = hits.filter((h) => h.text > 0).length / posts.length;
    const textWeight = posts.length < 8 ? 1 : 1 - 0.8 * spread;

    posts.forEach((post, i) => {
      if (post.tags.includes(name)) return;
      const hit = hits[i];
      const inText = hit.text >= 2 ? Math.min(1, Math.log2(1 + hit.text) / 4) * textWeight : 0;
      let score = (hit.title ? 0.8 : 0) + (hit.headings ? 0.25 : 0) + inText;
      let why = hit.title ? '标题里提到' : `正文提到 ${hit.text} 次`;

      const similar = neighbors[i];
      const voters = similar.filter((n) => posts[n.index].tags.includes(name));
      if (count >= 2 && voters.length >= 2) {
        const total = similar.reduce((n, s) => n + s.score, 0);
        const vote = 0.7 * (voters.reduce((n, s) => n + s.score, 0) / total);
        if (vote > score) why = `与《${posts[voters[0].index].title}》等文章内容相近`;
        score += vote;
      }
      if (score >= 0.5) scores[i].set(name, { score, why });
    });
  }

  return scores.map((map, i) => {
    const picked = [];
    for (const [tag, { why }] of [...map].sort((a, b) => b[1].score - a[1].score)) {
      // 与已有或已推荐的标签疑似重复的不再推荐，否则等于制造新的重复
      if ([...posts[i].tags, ...picked.map((p) => p.tag)].some((t) => compareTags(t, tag))) continue;
      picked.push({ tag, why });
    }
    return picked.slice(0, 4);
  });
}

/** 每篇文章内容最接近的几篇（TF-IDF 余弦相似度，走倒排索引，几百篇也很快） */
function findNeighbors(posts, limit = 8) {
  const df = new Map();
  for (const { digest } of posts) for (const word of digest.words.keys()) df.set(word, (df.get(word) ?? 0) + 1);

  const vectors = posts.map(({ digest }) => {
    const weights = [...digest.words]
      .filter(([word]) => df.get(word) > 1 && df.get(word) <= Math.max(2, posts.length * 0.4))
      .map(([word, n]) => [word, (1 + Math.log(n)) * Math.log(posts.length / df.get(word) + 1)])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80);
    const norm = Math.hypot(...weights.map(([, w]) => w)) || 1;
    return weights.map(([word, w]) => [word, w / norm]);
  });

  const index = new Map();
  vectors.forEach((vector, i) => {
    for (const [word, w] of vector) {
      if (!index.has(word)) index.set(word, []);
      index.get(word).push([i, w]);
    }
  });

  return vectors.map((vector, i) => {
    const sims = new Map();
    for (const [word, w] of vector) {
      for (const [j, other] of index.get(word)) if (j !== i) sims.set(j, (sims.get(j) ?? 0) + w * other);
    }
    return [...sims]
      .filter(([, score]) => score >= 0.12)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([j, score]) => ({ index: j, score }));
  });
}

/** 只有一篇文章的标签可以并入谁：名字有包含关系的常用标签，如「React Hooks」并入「React」 */
export function findRelatedTags(tag, tags) {
  const name = tag.toLowerCase();
  // 西文按整词比较，避免 Java 与 JavaScript 互相匹配
  const contains = (a, b) => b.length > 1 && countTerm(a, b) > 0;
  return tags
    .filter((t) => t.name !== tag && t.count >= 2)
    .filter((t) => contains(name, t.name.toLowerCase()) || contains(t.name.toLowerCase(), name))
    .slice(0, 3)
    .map((t) => t.name);
}
