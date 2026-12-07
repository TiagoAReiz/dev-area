// Repasse do Tailscale (tailscale serve): chega de 127.0.0.1, mas não pode ganhar acesso de "dono do computador".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));

test('ehPrivado aceita a faixa do Tailscale', async () => {
  const { ehPrivado } = await import('../plugin/app/rede.mjs');
  assert.equal(ehPrivado('100.101.2.3'), true);
  assert.equal(ehPrivado('100.63.0.1'), false);
  assert.equal(ehPrivado('100.128.0.1'), false);
  assert.equal(ehPrivado('8.8.8.8'), false);
});

test('repasse local com cabeçalhos de proxy é tratado como aparelho remoto', { skip: !temSdk && 'rode npm install em plugin/app' }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-'));
  const porta = 4800 + Math.floor(Math.random() * 40);
  const srv = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta) }, stdio: 'ignore' });
  const B = `http://127.0.0.1:${porta}`;
  try {
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(`${B}/api/saude`)).ok) break; } catch { /* subindo */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const dono = { cookie: `devarea_${porta}=${token}` };
    const proxy = { ...dono, 'x-forwarded-for': '100.101.2.3', 'tailscale-user-login': 'alguem@exemplo.com' };

    assert.equal((await fetch(`${B}/api/estado`, { headers: dono })).status, 200, 'no próprio PC continua funcionando');
    // acesso remoto desligado: repasse é recusado de cara
    assert.equal((await fetch(`${B}/api/estado`, { headers: proxy })).status, 403);
    assert.equal((await fetch(`${B}/entrar?t=${token}`, { headers: { 'x-forwarded-for': '100.101.2.3' }, redirect: 'manual' })).status, 403);

    // liga o acesso remoto: o token do dono não vale pelo repasse (precisa da chave de aparelho do pareamento)
    const r = await fetch(`${B}/api/rede`, { method: 'POST', headers: { ...dono, 'content-type': 'application/json' }, body: JSON.stringify({ ativo: true }) });
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${B}/api/estado`, { headers: proxy })).status, 401, 'token do dono não autoriza pelo repasse');
    assert.equal((await fetch(`${B}/entrar?t=${token}`, { headers: { 'x-forwarded-for': '100.101.2.3' }, redirect: 'manual' })).status, 403);

    // pareando: o aparelho entra, mas ações só-do-computador continuam bloqueadas
    const { url } = await (await fetch(`${B}/api/rede/parear`, { method: 'POST', headers: { ...dono, 'content-type': 'application/json' }, body: '{}' })).json();
    const codigo = new URL(url).searchParams.get('c');
    const par = await fetch(`${B}/parear?c=${codigo}`, { headers: { 'x-forwarded-for': '100.101.2.3', 'x-forwarded-proto': 'https' }, redirect: 'manual' });
    assert.equal(par.status, 302);
    assert.match(par.headers.get('set-cookie'), /Secure/);
    const chave = par.headers.get('set-cookie').match(new RegExp(`devarea_${porta}=([^;]+)`))[1];
    const aparelho = { cookie: `devarea_${porta}=${chave}`, 'x-forwarded-for': '100.101.2.3' };
    const est = await (await fetch(`${B}/api/estado`, { headers: aparelho })).json();
    assert.equal(est.local, false);
    assert.equal((await fetch(`${B}/api/rede`, { headers: aparelho })).status, 403, 'configuração de rede só no PC');
    assert.equal((await fetch(`${B}/api/desligar`, { method: 'POST', headers: aparelho })).status, 403, 'desligar só no PC');
  } finally {
    srv.kill();
  }
});

test('instalar Tailscale: comando por plataforma e erros amigáveis', async () => {
  const ts = await import('../plugin/app/rede.mjs');
  assert.equal(ts.comandoInstalarTailscale('win32')[0], 'winget');
  assert.ok(ts.comandoInstalarTailscale('win32')[1].includes('Tailscale.Tailscale'));
  assert.deepEqual(ts.comandoInstalarTailscale('darwin'), ['brew', ['install', '--cask', 'tailscale']]);
  assert.equal(ts.comandoInstalarTailscale('linux'), null);
  assert.throws(() => ts.instalarTailscale({ plataforma: 'linux' }), /install\.sh/);
  // roda em segundo plano: marca "instalando" e guarda o erro quando acaba
  let fimExec;
  assert.equal(ts.instalarTailscale({ plataforma: 'darwin', exec: (c, a, o, cb) => { fimExec = cb; } }).rodando, true);
  assert.equal(ts.statusInstalacaoTailscale().rodando, true);
  fimExec(Object.assign(new Error('x'), { code: 'ENOENT' }), '', '');
  assert.deepEqual([ts.statusInstalacaoTailscale().rodando, /tailscale\.com\/download/.test(ts.statusInstalacaoTailscale().erro)], [false, true]);
  // já instalado não é erro
  ts.instalarTailscale({ plataforma: 'darwin', exec: (c, a, o, cb) => cb(new Error('x'), 'Warning: Cask tailscale is already installed', '') });
  assert.equal(ts.statusInstalacaoTailscale().erro, null);
});

test('login do Tailscale devolve o link assim que ele aparece', async () => {
  const { loginTailscale } = await import('../plugin/app/rede.mjs');
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsbin-')), 'falso.cjs');
  const msg = '\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/abc123\n';
  fs.writeFileSync(bin, `console.error(${JSON.stringify(msg)}); setTimeout(() => {}, 300);`);
  // spawn direto do node com o script (o bin falso precisa ser executável em qualquer SO)
  const r = await loginTailscale({ bin: process.execPath, args: [bin], espera: 5000 });
  assert.equal(r.url, 'https://login.tailscale.com/a/abc123');
});
