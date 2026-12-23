import { randomBytes } from 'node:crypto';
import { readFileSync, watch } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';

const HOST = '127.0.0.1';
const PAGE = new URL('./panel.html', import.meta.url);

/**
 * 标签面板的本地服务。只监听本机；修改类请求还要带上页面里的一次性令牌，
 * 浏览器里打开的其他网站无法借它改动文章。
 */
export async function startServer({ workspace, postsDir, rulesPath, port }) {
  const token = randomBytes(16).toString('hex');
  const clients = new Set();

  const server = createServer(async (req, res) => {
    const send = (status, type, content) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      res.end(content);
    };
    const sendJson = (status, data) => send(status, 'application/json', JSON.stringify(data));

    try {
      const { port: actualPort } = server.address();
      if (![`${HOST}:${actualPort}`, `localhost:${actualPort}`].includes(req.headers.host)) {
        return send(403, 'text/plain', 'Forbidden');
      }
      const { pathname } = new URL(req.url, `http://${HOST}`);

      if (req.method === 'GET' && pathname === '/') {
        return send(200, 'text/html', readFileSync(PAGE, 'utf8').replace('__TOKEN__', token));
      }
      if (req.method === 'GET' && pathname === '/api/state') return sendJson(200, workspace.getState());
      if (req.method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write(':\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }

      const action = pathname.match(/^\/api\/actions\/(\w+)$/)?.[1];
      if (req.method === 'POST' && action && Object.hasOwn(workspace.actions, action)) {
        if (req.headers['x-tags-token'] !== token) return send(403, 'text/plain', 'Forbidden');
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const { message } = workspace.actions[action](JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
        return sendJson(200, { message, state: workspace.getState() });
      }
      send(404, 'text/plain', 'Not Found');
    } catch (err) {
      sendJson(500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 文章或规则在别处（Obsidian、编辑器、git）被改动后，通知页面刷新
  let timer;
  const notify = () => {
    clearTimeout(timer);
    timer = setTimeout(() => clients.forEach((res) => res.write('data: changed\n\n')), 300);
  };
  const watchers = [
    watch(postsDir, { recursive: true }, notify),
    watch(dirname(rulesPath), notify),
  ];
  // 目录被临时移走等情况只影响自动刷新，不应让面板退出
  for (const watcher of watchers) watcher.on('error', () => {});

  const listen = (p) =>
    new Promise((done, fail) => {
      server.once('error', fail);
      server.listen(p, HOST, () => {
        server.off('error', fail);
        done();
      });
    });
  try {
    await listen(port);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    await listen(0);
  }
  return `http://${HOST}:${server.address().port}/`;
}
