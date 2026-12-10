// Notificações push: payload mínimo, criptografia (RFC 8291), VAPID, dedupe e limpeza de inscrição expirada.
// Nada sai para a Apple/Google: o envio HTTP é trocado por uma função falsa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const carregar = () => import('../plugin/app/push.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'push-'));
const b64u = (b) => Buffer.from(b).toString('base64url');

// "Navegador" de mentira: par de chaves e segredo como numa PushSubscription de verdade.
function aparelhoFalso(endpoint = 'https://web.push.apple.com/QWERTY123') {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}

// Decifra como o navegador faria (RFC 8291), para conferir o que o servidor mandou.
function decifrar(corpo, { ecdh, auth }) {
  const sal = corpo.subarray(0, 16);
  const idlen = corpo[20];
  const asPub = corpo.subarray(21, 21 + idlen);
  const cifrado = corpo.subarray(21 + idlen);
  const uaPub = ecdh.getPublicKey();
  const segredo = ecdh.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', segredo, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(cifrado.subarray(-16));
  const claro = Buffer.concat([d.update(cifrado.subarray(0, -16)), d.final()]);
  assert.equal(claro[claro.length - 1], 2, 'delimitador do último registro');
  return JSON.parse(claro.subarray(0, -1).toString('utf8'));
}

test('limparLinha tira código, caminhos, URLs e tokens e corta numa linha curta', async () => {
  const { limparLinha, montarPayload } = await carregar();
  const t = limparLinha('Corrigi `npm run build` em C:\\Users\\tiago\\repo\\app.mjs e /home/x/y.js, veja https://github.com/a/b token ghp_abcdefghijklmnopqrstuvwxyz0123\nsegunda linha');
  assert.doesNotMatch(t, /npm run|Users|home|github|ghp_|segunda/);
  assert.match(t, /^Corrigi/);
  assert.ok(limparLinha('x'.repeat(10) + ' ' + 'palavra '.repeat(40)).length <= 110);
  assert.equal(limparLinha('```js\nconst segredo = 1\n```\n**Pronto**: tudo certo'), 'Pronto: tudo certo');
  const p = montarPayload({ titulo: 'Agente terminou', corpo: 'ok', url: 'javascript:alert(1)', tag: 'a' });
  assert.deepEqual(p, { titulo: 'Agente terminou', corpo: 'ok', url: '/taylor', tag: 'a' });
  assert.equal(montarPayload({ titulo: '', corpo: '', url: '/conversa/abc123' }).url, '/conversa/abc123');
});

test('linhaDoRelatorio prefere Resultado/Feito do relatório do agente', async () => {
  const { linhaDoRelatorio } = await carregar();
  assert.equal(linhaDoRelatorio('Feito: mexi no login\nResultado: build passa, 3 testes novos\nBloqueio: nenhum'), 'build passa, 3 testes novos');
  assert.equal(linhaDoRelatorio('Feito: só isso'), 'só isso');
  assert.equal(linhaDoRelatorio('texto solto'), 'texto solto');
});

test('criptografia aes128gcm: o navegador consegue decifrar o payload', async () => {
  const { criptografar } = await carregar();
  const ap = aparelhoFalso();
  const corpo = criptografar(JSON.stringify({ titulo: 'oi' }), ap.sub.keys);
  assert.equal(corpo.readUInt32BE(16), 4096);
  assert.deepEqual(decifrar(corpo, ap), { titulo: 'oi' });
});

test('criptografia bate com o vetor de teste da RFC 8291 (apêndice A)', async () => {
  const { criptografar } = await carregar();
  const e = crypto.createECDH('prime256v1');
  e.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
  const corpo = criptografar('When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { sal: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), efemera: e });
  assert.equal(corpo.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('VAPID: chave gerada uma vez (0600) e JWT ES256 válido para a origem do endpoint', async () => {
  const { carregarVapid, cabecalhoVapid } = await carregar();
  const dir = tmp();
  const arq = path.join(dir, 'vapid.json');
  const v1 = carregarVapid(arq);
  const v2 = carregarVapid(arq);
  assert.equal(v1.publica, v2.publica);
  assert.equal(Buffer.from(v1.publica, 'base64url').length, 65);
  if (process.platform !== 'win32') assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
  const h = cabecalhoVapid('https://web.push.apple.com/abc', v1, { agora: 1_000_000_000 });
  const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, v1.publica);
  const [cab, corpo, sig] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(corpo, 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.match(claims.sub, /^mailto:/);
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(Buffer.from(k, 'base64url').subarray(1, 33)), y: b64u(Buffer.from(k, 'base64url').subarray(33)) }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${cab}.${corpo}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('inscrição: só serviços de push conhecidos e chaves válidas', async () => {
  const { Push, endpointValido } = await carregar();
  assert.equal(endpointValido('https://web.push.apple.com/x'), true);
  assert.equal(endpointValido('https://fcm.googleapis.com/fcm/send/x'), true);
  assert.equal(endpointValido('http://web.push.apple.com/x'), false);
  assert.equal(endpointValido('https://127.0.0.1/x'), false);
  assert.equal(endpointValido('https://evil.com/web.push.apple.com'), false);
  const push = new Push({ dir: tmp() });
  assert.throws(() => push.inscrever('a1', { endpoint: 'https://intranet.local/x', keys: aparelhoFalso().sub.keys }), /endpoint/);
  assert.throws(() => push.inscrever('a1', { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'abc', auth: 'x' } }), /chaves/);
  push.inscrever('a1', aparelhoFalso().sub);
  push.inscrever('a1', aparelhoFalso().sub); // mesmo endpoint: substitui
  assert.equal(push.cfg.inscricoes.length, 1);
  assert.equal(push.estado('a1').inscrito, true);
  assert.equal(push.estado('a2').inscrito, false);
});

test('envio: payload criptografado, dedupe e remoção de inscrição expirada (404/410)', async () => {
  const { Push } = await carregar();
  const dir = tmp();
  const enviados = [];
  const respostas = {};
  const push = new Push({ dir, enviarHttp: async (url, op) => { enviados.push({ url, op }); return { status: respostas[url] || 201 }; } });
  const vivo = aparelhoFalso('https://web.push.apple.com/vivo');
  const morto = aparelhoFalso('https://web.push.apple.com/morto');
  const sumiu = aparelhoFalso('https://fcm.googleapis.com/fcm/send/sumiu');
  push.inscrever('a1', vivo.sub);
  push.inscrever('a1', morto.sub);
  push.inscrever('a2', sumiu.sub);
  respostas[morto.sub.endpoint] = 410;
  respostas[sumiu.sub.endpoint] = 404;

  const n = await push.notificar({ tipo: 'agente', titulo: '🤖 Login terminou', corpo: 'build passa em C:\\repo\\x\\y', url: '/taylor' }, { chave: 'ag:1' });
  assert.equal(n, 1);
  assert.equal(enviados.length, 3);
  const doVivo = enviados.find((e) => e.url === vivo.sub.endpoint);
  assert.equal(doVivo.op.headers['content-encoding'], 'aes128gcm');
  assert.match(doVivo.op.headers.authorization, /^vapid t=/);
  const recebido = decifrar(doVivo.op.body, vivo);
  assert.equal(recebido.titulo, '🤖 Login terminou');
  assert.doesNotMatch(recebido.corpo, /repo/);
  // as expiradas saíram (e foi gravado)
  assert.deepEqual(push.cfg.inscricoes.map((i) => i.endpoint), [vivo.sub.endpoint]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'push.json'), 'utf8')).inscricoes.length, 1);

  // mesmo evento de novo: não manda
  enviados.length = 0;
  assert.equal(await push.notificar({ tipo: 'agente', titulo: 'x', corpo: 'y' }, { chave: 'ag:1' }), 0);
  assert.equal(enviados.length, 0);
  assert.equal(await push.notificar({ tipo: 'agente', titulo: 'x', corpo: 'y' }, { chave: 'ag:2' }), 1);
});

test('não notifica aparelho com a tela visível, com preferência desligada ou aparelho revogado', async () => {
  const { Push } = await carregar();
  let agora = 1_000_000;
  const existentes = new Set(['a1', 'a2']);
  const enviados = [];
  const push = new Push({ dir: tmp(), agora: () => agora, aparelhoExiste: (id) => existentes.has(id),
    enviarHttp: async (url) => { enviados.push(url); return { status: 201 }; } });
  const a1 = aparelhoFalso('https://web.push.apple.com/a1');
  const a2 = aparelhoFalso('https://web.push.apple.com/a2');
  push.inscrever('a1', a1.sub);
  push.inscrever('a2', a2.sub);

  push.marcarVisivel('a1', true);
  assert.equal(await push.notificar({ tipo: 'vigia', titulo: 'v', corpo: '' }), 1);
  assert.deepEqual(enviados, [a2.sub.endpoint]);
  agora += 80_000; // a batida venceu: volta a receber
  enviados.length = 0;
  assert.equal(await push.notificar({ tipo: 'vigia', titulo: 'v', corpo: '' }), 2);

  push.mudarPrefs({ turno: false });
  assert.equal(await push.notificar({ tipo: 'turno', titulo: 't', corpo: '' }), 0);
  push.mudarPrefs({ ativo: false });
  assert.equal(await push.notificar({ tipo: 'vigia', titulo: 'v', corpo: '' }), 0);
  // o teste vai mesmo desligado, só para o aparelho pedido
  enviados.length = 0;
  assert.equal(await push.notificar({ tipo: 'teste', titulo: 'Taylor', corpo: 'ok' }, { teste: true, aparelho: 'a1' }), 1);
  assert.deepEqual(enviados, [a1.sub.endpoint]);

  push.mudarPrefs({ ativo: true });
  existentes.delete('a2'); // aparelho revogado: a inscrição dele some no próximo envio
  await push.notificar({ tipo: 'vigia', titulo: 'v', corpo: '' });
  assert.deepEqual(push.cfg.inscricoes.map((i) => i.aparelho), ['a1']);
  assert.equal(push.desinscrever('a1'), 1);
});

test('ligarNotificacoes: dedupe de pendência, agente e debounce do fim de turno', async () => {
  const { ligarNotificacoes } = await carregar();
  const chamadas = [];
  const push = { notificar: async (ev, op) => { chamadas.push({ ev, ...op }); return 1; } };
  const n = ligarNotificacoes({ push, atrasoTurno: 20 });
  const sessao = (meta, extra = {}) => ({ meta, publica: () => ({ titulo: meta.titulo }), pendentes: new Map(), eventos: () => [], ...extra });

  const solta = sessao({ id: 's0', titulo: 'outra' });
  n.pendente(solta, { k: 'permissao', id: 'p1', ferramenta: 'Bash' });
  assert.equal(chamadas.length, 0, 'conversa que não é a principal nem agente não notifica');

  const ag = sessao({ id: 'ag1', titulo: '🤖 Login', pai: 'p', agente: { fim: 123 } });
  n.pendente(ag, { k: 'permissao', id: 'p1', ferramenta: 'Bash' });
  assert.equal(chamadas[0].ev.url, '/conversa/ag1');
  assert.equal(chamadas[0].chave, 'pendente:ag1:p1');
  n.agente(ag, true, 'Feito: x\nResultado: tudo certo');
  assert.equal(chamadas[1].ev.titulo, '🤖 Login terminou');
  assert.equal(chamadas[1].ev.corpo, 'tudo certo');
  assert.equal(chamadas[1].chave, 'agente:ag1:123');

  const principal = sessao({ id: 'p', titulo: 'Taylor', principal: true, status: 'pronta', atualizada: 5 },
    { eventos: () => [{ k: 'texto', texto: 'Pronto, PR aberto.' }] });
  n.turno(principal);
  n.turno(principal); // debounce: só um
  await new Promise((r) => setTimeout(r, 60));
  const turnos = chamadas.filter((c) => c.ev.tipo === 'turno');
  assert.equal(turnos.length, 1);
  assert.equal(turnos[0].ev.corpo, 'Pronto, PR aberto.');

  principal.meta.status = 'trabalhando'; // voltou a trabalhar antes do atraso: não avisa
  n.turno(principal);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(chamadas.filter((c) => c.ev.tipo === 'turno').length, 1);
});
