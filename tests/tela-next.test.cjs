'use strict';
// Custom server do Next: página nova em /, tela antiga em /antiga/, cabeçalhos internos e 404 da API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));
const temDist = fs.existsSync(path.join(APP, 'tela-dist', '.next', 'required-server-files.json'));

// fetch do Node não deixa forjar cabeçalhos livremente? deixa, mas usa http para ser explícito.
function pedir(porta, caminho, { metodo = 'GET', headers = {} } = {}) {
  return new Promise((ok, falha) => {
    const r = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes).toString('utf8') }));
    });
    r.on('error', falha);
    r.end();
  });
}

test('custom server: Next em /, tela antiga em /antiga/, cabeçalhos internos', { skip: (!temSdk && 'rode npm install em plugin/app') || (!temDist && 'rode npm run build:tela') }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-next-'));
  const porta = 4800 + Math.floor(Math.random() * 90);
  const srv = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta) }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await pedir(porta, '/api/saude')).status === 200) break; } catch { /* subindo */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const H = { cookie: `devarea_${porta}=${token}` };

    const raiz = await pedir(porta, '/', { headers: H });
    assert.equal(raiz.status, 200);
    assert.match(raiz.corpo, /_next\//, 'página do Next');
    assert.equal((await pedir(porta, '/', {})).status, 401, 'sem cookie');

    const antiga = await pedir(porta, '/antiga/', { headers: H });
    assert.equal(antiga.status, 200);
    assert.match(antiga.corpo, /\/antiga\/app\.js/);
    assert.equal((await pedir(porta, '/antiga/app.js', { headers: H })).status, 200);
    assert.equal((await pedir(porta, '/antiga/..%2f..%2ftoken', { headers: H })).status, 404);

    assert.equal((await pedir(porta, '/api/inexistente', { headers: H })).status, 404);

    // cabeçalho interno forjado pelo cliente não vale: via repasse (tailscale) a requisição não é local
    const forjado = await pedir(porta, '/api/rede', { headers: { ...H, 'x-devarea-local': '1', 'tailscale-user-login': 'x@y' } });
    assert.equal(forjado.status, 403);
    const local = await pedir(porta, '/api/rede', { headers: { ...H, 'x-devarea-local': '0' } });
    assert.equal(local.status, 200, 'o servidor define o cabeçalho, ignorando o do cliente');
  } finally { srv.kill(); }
});
