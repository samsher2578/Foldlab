// Deterministic local fixture server: public page, Basic-auth page, X-Frame-Options/CSP frame-ancestors page, slow page.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.join(dir, f), 'utf8');

export function startFixtureServer(port = 0) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const html = (body, headers = {}) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers });
      res.end(body);
    };
    switch (url.pathname) {
      case '/':
      case '/basic.html':
        return html(read('basic.html'));
      case '/audit.html':
        return html(read('audit.html'));
      case '/long.html':
        return html(read('long.html'));
      case '/webflow.html':
        return html(read('webflow.html'));
      case '/noframe.html':
        return html(read('basic.html'), {
          'x-frame-options': 'DENY',
          'content-security-policy': "frame-ancestors 'none'",
        });
      case '/protected.html': {
        const auth = req.headers.authorization ?? '';
        const ok = auth === 'Basic ' + Buffer.from('foldlab:secret').toString('base64');
        if (!ok) {
          res.writeHead(401, { 'www-authenticate': 'Basic realm="Foldlab test"' });
          return res.end('Authentication required');
        }
        return html(read('basic.html').replace('Foldlab fixture', 'Foldlab protected fixture'));
      }
      case '/cookie': {
        res.writeHead(200, {
          'set-cookie': 'fl_session=abc123; Path=/; HttpOnly',
          'content-type': 'text/plain',
        });
        return res.end('cookie set');
      }
      case '/whoami':
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end(req.headers.cookie ?? '(no cookie)');
      case '/slow.html':
        return void setTimeout(() => html(read('basic.html')), 1500);
      case '/redirect':
        res.writeHead(302, { location: '/basic.html?redirected=1' });
        return res.end();
      default:
        res.writeHead(404, { 'content-type': 'text/plain' });
        return res.end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const p = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        port: p,
        origin: `http://127.0.0.1:${p}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { origin } = await startFixtureServer(Number(process.env.PORT ?? 4173));
  console.log('fixture server on', origin);
}
