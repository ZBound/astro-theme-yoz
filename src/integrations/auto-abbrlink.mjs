import { resolve } from 'node:path';
import { ensureAbbrlinks } from '../lib/abbrlink.mjs';

/**
 * 类似 hexo-abbrlink 的 Astro 构建集成：
 * 在 astro sync / dev / build 解析内容集合前自动扫描 src/content/posts/，
 * 绝不改动已有 abbrlink 的文章；遇到未填 abbrlink 的新文章自动按 CRC32(title|date) 补齐唯一 8 位短链。
 * - 本地 dev/build/sync 时会直接写回 .md 文件，永久锁定链接（改标题/日期也不会变）；
 * - 即使在 Obsidian 手建文件后忘了本地跑命令直接 git push，线上构建也会生成相同的确定性短链，不会报错。
 */
export default function autoAbbrlinkIntegration() {
  return {
    name: 'auto-abbrlink',
    hooks: {
      'astro:config:setup': () => {
        ensureAbbrlinks({
          postsDir: resolve(process.cwd(), 'src', 'content', 'posts'),
          writeBack: true,
          quiet: false,
        });
      },
    },
  };
}
