const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DEV_AREA_PC_PONTE = JSON.stringify(['node', path.join(__dirname, 'fixtures', 'ponte-falsa.mjs')]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-'));

async function montar() {
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const { ferramentasDePc, ferramentasDeVigia } = await import('../plugin/app/ferramentas-mcp.mjs');
  const { LogPc } = await import('../plugin/app/pc.mjs');
  const eventos = [];
  const g = new Sessoes({ dir: path.join(tmp, `s-${Math.random().toString(36).slice(2)}`), pluginDir: tmp, emitir: (sid, ev) => eventos.push(ev) });
  const sessao = await g.criar({ pasta: tmp });
  const chamadas = [];
  const ponte = {
    async enviar(cmd, args = {}) {
      chamadas.push({ cmd, args });
      if (cmd === 'print') {
        fs.writeFileSync(args.arquivo, Buffer.from('PNGFALSO'));
        return { arquivo: args.arquivo, largura: 640, altura: 360, escala: 2, x0: 100, y0: 50, monitor: 0, monitores: [{ indice: 0 }] };
      }
      if (cmd === 'janelas') return [{ hwnd: 7, titulo: 'Bloco', processo: 'notepad', x: 1, y: 2, largura: 3, altura: 4, minimizada: false, ativa: true }];
      if (cmd === 'arvore') return { janela: { hwnd: 7, titulo: 'Bloco' }, elementos: [{ ref: 'e1', tipo: 'Edit', nome: 'x', valor: 'v', x: 0, y: 0, largura: 5, altura: 5, habilitado: false, nivel: 1 }], truncado: true };
      if (cmd === 'abrir' && args.alvo === 'falha') throw new Error('não achei');
      return {};
    },
  };
  const logPc = new LogPc(path.join(tmp, 'log'));
  const ferr = Object.fromEntries(ferramentasDePc({ sessao, ponte, log: logPc }).map((t) => [t.name, t.handler]));
  return { sessao, ferr, chamadas, logPc, ferramentasDeVigia, eventos };
}

const txt = (r) => r.content.map((c) => c.text).join('\n');

test('guarda: desligado e parado recusam sem chamar a ponte', async () => {
  const { sessao, ferr, chamadas } = await montar();
  sessao.meta.pc = false;
  let r = await ferr.pc_janelas({});
  assert.strictEqual(r.isError, true);
  assert.match(txt(r), /desligado nesta conversa/);
  sessao.meta.pc = true;
  sessao.pcParado = true;
  r = await ferr.pc_tecla({ combo: 'enter' });
  assert.strictEqual(r.isError, true);
  assert.match(txt(r), /O usuário parou o controle do PC/);
  assert.strictEqual(chamadas.length, 0);
  sessao.q = {}; // finge o processo vivo: sem subir o Claude
  sessao.enviar({ texto: 'oi', conteudo: 'oi', origem: 'agente' });
  assert.strictEqual(sessao.pcParado, true);
  sessao.enviar({ texto: 'oi', conteudo: 'oi' });
  assert.strictEqual(sessao.pcParado, false);
  sessao.q = null;
  clearTimeout(sessao.timer);
});

test('janelas e arvore formatam o texto', async () => {
  const { ferr } = await montar();
  assert.strictEqual(txt(await ferr.pc_janelas({})), '- [7] Bloco (notepad) 1,2 3x4 · ativa');
  const a = txt(await ferr.pc_arvore({ max: 10 }));
  assert.match(a, /^Janela: Bloco \[7\]/);
  assert.match(a, /\n {2}e1 Edit "x" = "v" \(0,0 5x5\) desabilitado/);
  assert.match(a, /… \(truncado em 10\)$/);
});

test('pc_print devolve imagem, guarda o print e clicar converte coordenadas', async () => {
  const { sessao, ferr, chamadas, logPc } = await montar();
  let r = await ferr.pc_clicar({ x: 10, y: 10 });
  assert.strictEqual(r.isError, true);
  assert.match(txt(r), /pc_print antes/);
  r = await ferr.pc_clicar({});
  assert.strictEqual(r.isError, true);

  r = await ferr.pc_print({});
  assert.strictEqual(r.content[0].type, 'image');
  assert.strictEqual(r.content[0].data, Buffer.from('PNGFALSO').toString('base64'));
  assert.match(r.content[1].text, /Print 640x360 do monitor 0 \(de 1\)/);
  assert.strictEqual(sessao.pcPrint.escala, 2);

  chamadas.length = 0;
  r = await ferr.pc_clicar({ x: 10, y: 20, botao: 'direito' });
  assert.strictEqual(txt(r), 'Feito: cliquei.');
  assert.deepStrictEqual(chamadas[0], { cmd: 'clicar', args: { botao: 'direito', duplo: undefined, x: 120, y: 90 } });
  assert.strictEqual(chamadas[1].cmd, 'print');

  const linhas = fs.readFileSync(path.join(logPc.dir, sessao.meta.id, 'acoes.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const ultima = linhas[linhas.length - 1];
  assert.strictEqual(ultima.acao, 'pc_clicar');
  assert.strictEqual(ultima.ok, true);
  assert.ok(ultima.print.endsWith('.png'));
});

test('erro da ponte vira isError e vai para o log', async () => {
  const { sessao, ferr, logPc } = await montar();
  const r = await ferr.pc_abrir({ alvo: 'falha' });
  assert.strictEqual(r.isError, true);
  assert.strictEqual(txt(r), 'não achei');
  const linhas = fs.readFileSync(path.join(logPc.dir, sessao.meta.id, 'acoes.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.strictEqual(linhas[0].ok, false);
  assert.strictEqual(linhas[0].erro, 'não achei');
});

test('publica().pc, configurar e pararPc', async () => {
  const { sessao, ferr, eventos } = await montar();
  assert.deepStrictEqual(sessao.publica().pc, { ligado: true, ativo: false, parado: false });
  await ferr.pc_janelas({});
  assert.strictEqual(sessao.publica().pc.ativo, true);
  await sessao.configurar({ pc: false });
  assert.strictEqual(sessao.meta.pc, false);
  assert.match(sessao.notaPendente, /controle do PC foi desligado nesta conversa/);
  assert.strictEqual(sessao.publica().pc.ligado, false);
  await sessao.pararPc();
  assert.strictEqual(sessao.publica().pc.parado, true);
  assert.ok(sessao.eventos().some((e) => e.k === 'aviso' && /Controle do PC parado/.test(e.texto)));
  clearTimeout(sessao.timerPc);
  assert.ok(eventos.length > 0);
});

test('ferramentasDeVigia inclui pc_* só com a ponte', async () => {
  const { sessao, ferramentasDeVigia } = await montar();
  const sem = ferramentasDeVigia({ vigias: {}, sessao });
  assert.ok(!sem.permitidas.some((p) => p.includes('__pc_')));
  const com = ferramentasDeVigia({ vigias: {}, sessao, ponte: { enviar() {} }, logPc: {} });
  for (const n of ['janelas', 'focar', 'abrir', 'arvore', 'print', 'clicar', 'digitar', 'tecla', 'rolar', 'arrastar']) {
    assert.ok(com.permitidas.includes(`mcp__dev-area-tela__pc_${n}`), n);
  }
});

test('ferramentasDeVigia: agente_* só na conversa principal', async () => {
  const { sessao, ferramentasDeVigia } = await montar();
  const principal = ferramentasDeVigia({ vigias: {}, sessao });
  assert.ok(principal.permitidas.includes('mcp__dev-area-tela__agente_criar'));
  const pai = sessao.meta.pai;
  sessao.meta.pai = 'conversa-principal';
  const filha = ferramentasDeVigia({ vigias: {}, sessao });
  sessao.meta.pai = pai;
  assert.ok(!filha.permitidas.some((p) => p.includes('__agente_')));
});
