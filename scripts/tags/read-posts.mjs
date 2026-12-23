import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ensureAbbrlinks } from '../../src/lib/abbrlink.mjs';
import { listPostFiles } from '../../src/lib/post-files.mjs';
import { readPost } from './front-matter.mjs';

/** 读取目录下的全部文章；没有 front-matter 的计入 ignored，YAML 有误的计入 broken */
export function readPosts(postsDir) {
  const posts = [];
  const broken = [];
  let ignored = 0;
  for (const file of listPostFiles(postsDir)) {
    const path = resolve(postsDir, file);
    try {
      const raw = readFileSync(path, 'utf8');
      const post = readPost(raw);
      if (!post) {
        ignored++;
        continue;
      }
      posts.push({
        file,
        path,
        raw,
        key: String(post.data.abbrlink ?? '').trim(),
        title: String(post.data.title ?? '').trim() || file.replace(/\.mdx?$/i, ''),
        rawTags: post.tags,
        data: post.data,
        body: post.body,
      });
    } catch (err) {
      broken.push({ file, error: String(err instanceof Error ? (err.reason ?? err.message) : err) });
    }
  }

  // 还没写入短链的新文章：站点构建时会补上同样的短链，这里先算出来作为键，不写回文件
  if (posts.some((post) => !post.key)) {
    const { added } = ensureAbbrlinks({ postsDir, writeBack: false, quiet: true });
    const links = new Map(added.map(({ file, abbrlink }) => [file, abbrlink]));
    for (const post of posts) post.key ||= links.get(post.file) ?? '';
  }
  return { posts, broken, ignored };
}
