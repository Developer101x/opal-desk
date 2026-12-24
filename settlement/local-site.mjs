// Serves the site and the room service on one local address, as the deployment does:
//
//   DATABASE_URL=postgresql://... python3 settlement/local-rooms-api.py &
//   node settlement/local-site.mjs [port]        # http://127.0.0.1:8080
//
// Files come from public/ with the headers in vercel.json, so the Content-Security-Policy and the
// referrer rules apply here too. /api/rooms is passed on to local-rooms-api.py. The relay needs a
// Helius key and is not served, so a room works up to the accepted offer and stops at settlement.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webm': 'video/webm', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json' };
const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers
  .map(({ source, headers }) => ({ path: new RegExp('^' + source + '$'), headers }));

// The room service checks that Origin and Host agree and that the wallet signed for this host,
// so both headers go through unchanged.
function passOn(incoming, outgoing, rooms) {
  const target = new URL(incoming.url, rooms);
  const { host, origin, authorization } = incoming.headers;
  const headers = { host, 'content-type': 'application/json', 'content-length': incoming.headers['content-length'] || 0,
    ...(origin && { origin }), ...(authorization && { authorization }) };
  const call = request({ hostname: target.hostname, port: target.port, path: target.pathname + target.search, method: incoming.method, headers },
    answer => { outgoing.writeHead(answer.statusCode, answer.headers); answer.pipe(outgoing); });
  call.on('error', () => { outgoing.writeHead(502, { 'content-type': 'application/json' }); outgoing.end('{"error":"local-rooms-api.py is not running."}'); });
  incoming.pipe(call);
}

// `files` replaces single paths, for example { '/devnet-room.mjs': '...' } in a test.
export async function serveSite({ port = 0, rooms = 'http://127.0.0.1:8787', files = {} } = {}) {
  const server = createServer(async (incoming, outgoing) => {
    const path = decodeURIComponent(new URL(incoming.url, 'http://localhost').pathname);
    for (const rule of rules) if (rule.path.test(path)) for (const { key, value } of rule.headers) outgoing.setHeader(key, value);
    if (path === '/api/rooms') return passOn(incoming, outgoing, rooms);
    const send = (status, type, body) => { outgoing.writeHead(status, { 'content-type': type }); outgoing.end(body); };
    if (path === '/api/network') return send(200, TYPES['.js'], 'window.OPAL_NETWORK="devnet";\nwindow.OPAL_SKEW=' + Date.now() + '-Date.now();\n');
    if (Object.hasOwn(files, path)) return send(200, TYPES[extname(path)], files[path]);
    const file = join(root, 'public', normalize(path === '/' ? '/index.html' : path));
    try { send(200, TYPES[extname(file)] || 'application/octet-stream', await readFile(file)); }
    catch { send(404, TYPES['.html'], await readFile(join(root, 'public', '404.html'))); }
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return { origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href)
  console.log('Opal Desk on ' + (await serveSite({ port: Number(process.argv[2] || 8080) })).origin);
