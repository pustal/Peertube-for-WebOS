/**
 * Serves dist/ on http://localhost:8080 for trying the app in a desktop
 * browser. Use the arrow keys, Enter, and Escape (= Back).
 *
 *   npm run watch    # in one terminal
 *   npm run serve    # in another
 *
 * Note: desktop Chrome may not play HLS; the player then falls back to the
 * MP4 files, as it would on a TV that can't.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT) || 8080;
const ROOT = 'dist';
/** Content types of the files dist/ holds. */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

createServer(async (req, res) => {
  // Strip the query and any attempt to climb out of dist/.
  const path = normalize(decodeURIComponent((req.url || '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  const file = join(ROOT, path === '/' ? 'index.html' : path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
}).listen(PORT, () => console.log(`PeerTube for webOS: http://localhost:${PORT}`));
