// Custom server: só 127.0.0.1 (e IPs extras quando pedidos), cookie obrigatório, Next como handler.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import next from 'next';
const PORTA = Number(process.env.PORTA || 4890);
const TOKEN = process.env.TOKEN || crypto.randomBytes(16).toString('hex');
fs.writeFileSync('.token', TOKEN);
// produção a partir do standalone: usa a config embutida no build (sem carregar next.config/webpack)
const dev = process.env.DEV === '1';
let conf;
if (!dev) {
  conf = JSON.parse(fs.readFileSync(new URL('./.next/required-server-files.json', import.meta.url), 'utf8')).config;
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(conf);
  process.env.NODE_ENV = 'production';
}
const app = next({ dev, dir: import.meta.dirname, conf });
const handle = app.getRequestHandler();
await app.prepare();
const cookieOk = (req) => (req.headers.cookie || '').split(/;\s*/).includes(`tela=${TOKEN}`);
const local = (a) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);
const srv = http.createServer((req, res) => {
  if (!local(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/entrar' && u.searchParams.get('t') === TOKEN) { res.writeHead(302, { 'set-cookie': `tela=${TOKEN}; Path=/; HttpOnly; SameSite=Strict`, location: '/' }); return res.end(); }
  if (!cookieOk(req)) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"erro":"sem acesso"}'); }
  handle(req, res);
});
srv.listen(PORTA, '127.0.0.1', () => console.log(`spike em http://127.0.0.1:${PORTA} pid ${process.pid}`));
