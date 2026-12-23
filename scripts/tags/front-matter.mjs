import yaml from 'js-yaml';

const FRONT_MATTER = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/;
const TAGS_KEY = /^(tags|"tags"|'tags')[ \t]*:(?=\s|$)/;

/**
 * 读取一篇文章的 front-matter 与标签。没有 front-matter 时返回 null；YAML 有误时抛出异常。
 * 标签的取法与 content.config.ts 的 schema 一致：数组逐项取，单个字符串算一个标签。
 */
export function readPost(raw) {
  const m = raw.match(FRONT_MATTER);
  if (!m) return null;
  const data = yaml.load(m[2]) ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) return null;
  return { data, tags: readTags(m[2], data), body: raw.slice(m[0].length) };
}

function readTags(yamlText, data) {
  const { tags } = data;
  if (typeof tags === 'string') return [tags.trim()].filter(Boolean);
  if (!Array.isArray(tags)) return [];
  // 2024、1.10 这类没加引号的标签会被解析成数字，这里取它们在文件里的原文
  const literal = yaml.load(yamlText, { schema: yaml.FAILSAFE_SCHEMA })?.tags;
  return tags
    .map((tag, i) => (tag === null || tag === undefined ? '' : String(literal?.[i] ?? tag).trim()))
    .filter(Boolean);
}

/** 按需加引号：保证写进 YAML 后再读出来仍是同一个字符串 */
function quote(tag, flow) {
  try {
    const parsed = yaml.load(flow ? `[${tag}]` : `- ${tag}`);
    if (Array.isArray(parsed) && parsed.length === 1 && parsed[0] === tag) return tag;
  } catch {
    // 不能裸写，走下面的引号
  }
  return JSON.stringify(tag);
}

/**
 * 只替换 front-matter 里的 tags 部分，其余内容（字段顺序、注释、换行符、正文）逐字保留。
 * 写完会重新解析核对一遍，任何其他字段受到影响就抛出异常，不返回结果。
 */
export function writeTags(raw, nextTags) {
  const m = raw.match(FRONT_MATTER);
  if (!m) throw new Error('没有 front-matter');
  const [matched, open, body, close] = m;
  const eol = open.endsWith('\r\n') ? '\r\n' : '\n';
  // 每行保留自己的换行符，拼回去时才能逐字还原
  const lines = body.match(/[^\n]*\n|[^\n]+$/g) ?? [];

  const start = lines.findIndex((line) => TAGS_KEY.test(line));
  let nextBody;
  if (start === -1) {
    nextBody = insertTags(lines, nextTags, eol);
  } else {
    const end = findBlockEnd(lines, start);
    const block = lines.slice(start, end);
    const tail = block[block.length - 1].match(/\r?\n$/)?.[0] ?? '';
    nextBody = lines.slice(0, start).join('') + formatBlock(block, nextTags).join(eol) + tail + lines.slice(end).join('');
  }

  const result = open + nextBody + close + raw.slice(matched.length);
  verify(raw, result, nextTags);
  return result;
}

/** tags 部分到哪一行为止（不含）：后面的缩进行、列表项都算，末尾的空行和顶格注释不算 */
function findBlockEnd(lines, start) {
  let end = start + 1;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line === '' || line.startsWith('#')) continue;
    if (!/^(?:[ \t]|-(?:\s|$)|[\]},])/.test(line)) break;
    end = i + 1;
  }
  return end;
}

function formatBlock(block, tags) {
  const [first, ...rest] = block.map((line) => line.trimEnd());
  const key = first.match(TAGS_KEY)[0];
  const value = first.slice(key.length);

  // 行内写法 tags: [a, b]
  if (value.trimStart().startsWith('[') && tags.length > 0) {
    const last = rest.length > 0 ? rest[rest.length - 1] : value;
    const comment = last.match(/\](\s+#.*)$/)?.[1] ?? '';
    return [`${key} [${tags.map((tag) => quote(tag, true)).join(', ')}]${comment}`];
  }

  const comment = /^\s*["']/.test(value) ? '' : (value.match(/(?:^|\s)\s*#.*$/)?.[0] ?? '');
  const comments = rest.filter((line) => /^\s*#/.test(line));
  if (tags.length === 0) return [`${key} []${comment}`, ...comments];

  // 没改动的标签沿用原来那一行，行尾注释和引号写法都不变
  const original = new Map();
  for (const line of rest) {
    if (!/^\s*-\s/.test(line)) continue;
    try {
      const item = yaml.load(line.trim());
      if (Array.isArray(item) && typeof item[0] === 'string') original.set(item[0].trim(), line);
    } catch {
      // 跨行的列表项，重新生成
    }
  }
  const indent = rest.find((line) => /^\s*-(\s|$)/.test(line))?.match(/^\s*/)[0] ?? '  ';
  return [`${key}${comment}`, ...comments, ...tags.map((tag) => original.get(tag) ?? `${indent}- ${quote(tag, false)}`)];
}

/** 原来没有 tags 字段：放在 title / date / abbrlink 之后，与 npm run new 生成的顺序一致 */
function insertTags(lines, tags, eol) {
  const block = tags.length > 0 ? ['tags:', ...tags.map((tag) => `  - ${quote(tag, false)}`)] : ['tags: []'];
  const after = lines.findLastIndex((line) => /^(?:title|date|abbrlink):\s*[^\s|>]/.test(line));
  let at = after === -1 ? lines.length : after + 1;
  // 跨行的标题：跳过它的续行
  while (at < lines.length && /^[ \t]/.test(lines[at])) at++;
  const before = lines.slice(0, at).join('');
  const rest = lines.slice(at).join('');
  const lead = before === '' || before.endsWith('\n') ? '' : eol;
  return before + lead + block.join(eol) + (rest ? eol : '') + rest;
}

function verify(before, after, expectedTags) {
  const others = (raw) => JSON.stringify({ ...readPost(raw).data, tags: undefined });
  let ok = false;
  try {
    ok = JSON.stringify(readPost(after).tags) === JSON.stringify(expectedTags) && others(before) === others(after);
  } catch {
    // 改完解析不了，同样视为失败
  }
  if (!ok) throw new Error('front-matter 的写法比较特殊，无法安全改写，请手动修改这一篇的 tags');
}
