const test = require('node:test');
const assert = require('node:assert/strict');
// os testes nunca chamam o Gemini de verdade (a chave pode existir no ambiente do usuário)
delete process.env.GEMINI_API_KEY;
const fs = require('node:fs');
const path = require('node:path');

test('fala: trechos fecham frase, param antes de código e do corte da tela', async () => {
  const { proximoTrecho, limparParaFala } = await import('../plugin/app/web/voz.js');
  assert.equal(proximoTrecho('Oi, tudo bem? Estou ', 0).trecho, 'Oi, tudo bem?');
  assert.equal(proximoTrecho('Sem ponto ainda', 0), null);
  const t = 'Fiz o ajuste. Veja:\n```js\nx()\n```\nmais';
  const a = proximoTrecho(t, 0);
  assert.equal(a.trecho.trim(), 'Fiz o ajuste. Veja:');
  assert.ok(!proximoTrecho(t, a.ate)?.trecho.trim(), 'não entra no código');
  const c = 'Pronto, subiu. Detalhes abaixo.\n---\n- item. outro.';
  const b1 = proximoTrecho(c, 0);
  assert.ok(!proximoTrecho(c, b1.ate)?.trecho.trim(), 'não passa do ---');
  assert.equal(limparParaFala('**Feito**: veja [o PR](https://x.y/1) e `npm test`.'), 'Feito: veja o PR e npm test.');
  assert.match(limparParaFala('Assim:\n```\ncodigo\n```'), /trecho de código na tela/);
});

test('voz do servidor: sem Piper informa e recusa falar', async () => {
  const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
  const { Voz } = await import('../plugin/app/voz.mjs');
  const v = new Voz(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')));
  assert.equal(v.estado().piper, false);
  await assert.rejects(v.falar('oi'), /Piper não instalado/);
});

test('instalador da Taylor: argumentos, plano e atalho (sem baixar nada)', async () => {
  const path = require('node:path');
  const m = await import('../plugin/app/ferramentas/voz-instalar.mjs');
  assert.deepEqual(m.lerArgs([]), { taylor: null, inicializacao: false, voz: undefined });
  assert.deepEqual(m.lerArgs(['--taylor', 'a.m4a', '--inicializacao']), { taylor: 'a.m4a', inicializacao: true, voz: undefined });
  assert.equal(m.lerArgs(['pt_BR-edresson-low']).voz, 'pt_BR-edresson-low');

  const w = m.planoTaylor('/h/.dev-area', 'a.m4a', 'win32');
  assert.equal(w.python, path.join('/h/.dev-area', 'voz', 'taylor', '.venv', 'Scripts', 'python.exe'));
  assert.equal(w.ref, path.join('/h/.dev-area', 'voz', 'taylor', 'referencia.wav'));
  assert.equal(w.voskModelo, path.join('/h/.dev-area', 'voz', 'taylor', 'vosk', 'vosk-model-small-pt-0.3'));
  assert.match(m.planoTaylor('/h', null, 'linux').python, /bin.python$/);
  assert.deepEqual(w.comandos.venv.slice(0, 4), ['uv', 'venv', '--python', '3.11']);
  assert.ok(w.comandos.torch.includes('https://download.pytorch.org/whl/cu124'));
  for (const p of ['coqui-tts==0.28.0', 'transformers==4.57.3', 'vosk', 'av']) assert.ok(w.comandos.pacotes.includes(p));
  assert.equal(m.comandoConverter(w).at(-1), w.ref);

  const a = m.planoInicializacao('/app', { appData: 'C:/Users/x/AppData/Roaming', node: 'node.exe' });
  assert.match(a.atalho, /Startup.dev-area\.lnk$/);
  assert.match(a.argumentos, /abrir\.mjs" --sem-janela$/);
  assert.match(m.scriptAtalho(a), /CreateShortcut\(.*dev-area\.lnk'\)/);
  // com o lançador estável (~/.dev-area/abrir.mjs) existente, o atalho usa ele e não a pasta desta versão
  const lanc = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lanc-')), 'abrir.mjs');
  fs.writeFileSync(lanc, '');
  const b = m.planoInicializacao('/app', { appData: 'C:/x', node: 'node.exe', lancador: lanc });
  assert.ok(b.argumentos.includes(lanc));
  assert.equal(m.planoInicializacao('/app', { appData: 'C:/x', node: 'node.exe', lancador: lanc + '.nao' }).argumentos.includes(lanc + '.nao'), false);
});
