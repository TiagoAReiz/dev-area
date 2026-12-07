'use strict';
// Testes da tela que não chamam o Claude: resumo de ferramentas e o servidor (acesso, pastas, sessões, anexos).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));

test('resumo de ferramentas', async () => {
  const { resumirFerramenta, resumirResultado } = await import(path.join(APP, 'resumo.mjs').replace(/^/, 'file:///').replace(/\\/g, '/'));
  assert.deepEqual(resumirFerramenta('Read', { file_path: '/a/b/c.ts' }).resumo, 'c.ts');
  assert.equal(resumirFerramenta('Bash', { command: 'npm test', description: 'Roda os testes' }).resumo, 'Roda os testes');
  const ag = resumirFerramenta('Agent', { subagent_type: 'dev-area:revisor', model: 'sonnet', description: 'revisa a onda 1' });
  assert.equal(ag.tipo, 'agente');
  assert.equal(ag.resumo, 'revisor (sonnet): revisa a onda 1');
  assert.equal(resumirFerramenta('Skill', { skill: 'dev-area:pr' }).tipo, 'padrao');
  assert.equal(resumirFerramenta('AskUserQuestion', {}).tipo, 'oculta');
  const plano = resumirFerramenta('TodoWrite', { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'pending' }] });
  assert.equal(plano.resumo, '1/2');
  assert.equal(resumirFerramenta('mcp__claude-in-chrome__navigate', { url: 'https://x.com' }).rotulo, 'Navegador');
  assert.equal(resumirResultado([{ type: 'text', text: 'ok' }, { type: 'image' }]), 'ok [image]');
});

test('servidor: acesso, pastas, sessão e anexo', { skip: !temSdk && 'rode npm install em plugin/app' }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-'));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const porta = 4900 + Math.floor(Math.random() * 90);
  const srv = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta) }, stdio: 'ignore' });
  const B = `http://127.0.0.1:${porta}`;
  try {
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(`${B}/api/saude`)).ok) break; } catch { /* subindo */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const H = { cookie: `devarea_${porta}=${token}` };

    assert.equal((await fetch(`${B}/api/estado`)).status, 401, 'sem cookie');
    assert.equal((await fetch(`${B}/api/sessoes`, { method: 'POST', headers: { ...H, origin: 'https://ruim.com' } })).status, 401, 'outra origem');
    assert.equal((await fetch(`${B}/entrar?t=errado`, { redirect: 'manual' })).status, 403);
    assert.equal((await fetch(`${B}/entrar?t=${token}`, { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(`${B}/../../token`, { headers: H })).status, 404);

    const ruim = await fetch(`${B}/api/sessoes`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ pasta: path.join(proj, 'nao-existe') }) });
    assert.equal(ruim.status, 400);

    const r = await fetch(`${B}/api/sessoes`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ pasta: proj, modelo: 'haiku' }) });
    const { sessao } = await r.json();
    assert.equal(sessao.status, 'nova');

    const pastas = await (await fetch(`${B}/api/pastas?q=${encodeURIComponent(path.basename(proj))}`, { headers: H })).json();
    assert.ok(pastas.pastas.includes(sessao.pasta));

    const an = await (await fetch(`${B}/api/sessoes/${sessao.id}/anexos`, { method: 'POST', headers: { ...H, 'content-type': 'text/plain', 'x-nome': encodeURIComponent('../nota ruim.txt') }, body: 'oi' })).json();
    assert.ok(!an.anexo.nome.includes('/'), 'nome do anexo sanitizado');
    assert.equal(await (await fetch(`${B}${an.anexo.url}`, { headers: H })).text(), 'oi');

    // effort: criar com effort, trocar e recusar valor inválido
    const ef = (await (await fetch(`${B}/api/sessoes`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ pasta: proj, effort: 'low' }) })).json()).sessao;
    assert.equal(ef.effort, 'low');
    const efPatch = (b) => fetch(`${B}/api/sessoes/${ef.id}`, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(b) });
    assert.equal((await (await efPatch({ effort: 'xhigh' })).json()).sessao.effort, 'xhigh');
    assert.equal((await efPatch({ effort: 'turbo' })).status, 400, 'effort inválido');
    // limite: só aceita retomar/cancelar quando a conversa está esperando o limite
    assert.equal((await fetch(`${B}/api/sessoes/${ef.id}/limite`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ acao: 'agora' }) })).status, 400);
    // config de compactação: padrão 75%, limita a faixa e aceita desligar
    assert.equal((await (await fetch(`${B}/api/config`, { headers: H })).json()).config.compactarEm, 75);
    const cfg = (b) => fetch(`${B}/api/config`, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
    assert.equal((await cfg({ compactarEm: 120 })).config.compactarEm, 95);
    assert.equal((await cfg({ compactarEm: 0 })).config.compactarEm, 0);

    const p = await fetch(`${B}/api/sessoes/${sessao.id}`, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ titulo: 'Teste', arquivada: true }) });
    assert.equal((await p.json()).sessao.arquivada, true);

    // vigias: validação, disparo imediato de comando e cancelamento
    const post = (rota, corpo) => fetch(`${B}${rota}`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    assert.equal((await post('/api/vigias', { tipo: 'pr', quando: 'xyz', alvo: { pr: '1' } })).status, 400, 'quando inválido');
    assert.equal((await post('/api/vigias', { tipo: 'comando', quando: 'sucesso', alvo: {} })).status, 400, 'sem comando');
    const ok = await (await post('/api/vigias', { tipo: 'comando', quando: 'sucesso', pasta: proj, alvo: { comando: 'node -e "process.exit(0)"' } })).json();
    assert.equal(ok.vigia.estado, 'disparou', 'comando que já passa dispara na criação');
    const espera = await (await post('/api/vigias', { tipo: 'comando', quando: 'contem', pasta: proj, alvo: { comando: 'node -e "console.log(1)"', texto: 'pronto' } })).json();
    assert.equal(espera.vigia.estado, 'ativo');
    const lista = await (await fetch(`${B}/api/vigias`, { headers: H })).json();
    assert.equal(lista.vigias.length, 2);
    assert.equal((await fetch(`${B}/api/vigias/${espera.vigia.id}`, { method: 'DELETE', headers: H })).status, 200);

    // script contínuo: dispara quando o script termina, com as últimas linhas
    const sc = await (await post('/api/vigias', { tipo: 'script', quando: 'saiu', pasta: proj, alvo: { script: 'node -e "console.log(\'fim do build\'); process.exit(2)"' } })).json();
    assert.equal(sc.vigia.estado, 'ativo');
    let vs;
    for (let i = 0; i < 40; i++) {
      vs = (await (await fetch(`${B}/api/vigias`, { headers: H })).json()).vigias.find((v) => v.id === sc.vigia.id);
      if (vs.estado !== 'ativo') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.equal(vs.estado, 'disparou');
    assert.match(vs.disparos[0].resumo, /exit 2[\s\S]*fim do build/);
    assert.equal((await post('/api/vigias', { tipo: 'script', quando: 'linha', alvo: { script: 'x', filtro: '(' } })).status, 400, 'filtro inválido');

    // worktree: conversa isolada, diff, descartar e remover (sem chamar o Claude)
    const { execFileSync } = require('node:child_process');
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
    const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
    g('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(repo, 'a.txt'), 'um\n'); g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
    const wt = (await (await post('/api/sessoes', { pasta: repo, worktree: true, titulo: 'Teste WT' })).json()).sessao;
    assert.match(wt.worktree.branch, /^dev-area\/teste-wt-/);
    assert.ok(fs.existsSync(path.join(wt.pasta, 'a.txt')) && wt.pasta !== repo);
    fs.writeFileSync(path.join(wt.pasta, 'a.txt'), 'um\ndois\n');
    fs.writeFileSync(path.join(wt.pasta, 'b.txt'), 'novo\n');
    let dif = (await (await fetch(`${B}/api/sessoes/${wt.id}/diff`, { headers: H })).json()).diff;
    assert.deepEqual(dif.arquivos.map((a) => `${a.status}${a.caminho}+${a.add}`), ['Ma.txt+1', '?b.txt+1']);
    dif = (await (await post(`/api/sessoes/${wt.id}/descartar`, { caminho: 'b.txt' })).json()).diff;
    assert.equal(dif.arquivos.length, 1);
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'um\n', 'repo original intacto');
    const rmw = await (await fetch(`${B}/api/sessoes/${wt.id}/worktree`, { method: 'DELETE', headers: H })).json();
    assert.equal(rmw.branchApagada, true);
    assert.ok(!fs.existsSync(wt.pasta));

    // quadro de tarefas (sem iniciar: não chama o Claude)
    assert.equal((await post('/api/tarefas', { titulo: '', pasta: repo })).status, 400);
    const tf = (await (await post('/api/tarefas', { titulo: 'Card de teste', descricao: 'x', pasta: repo, origem: { tipo: 'github', numero: 1, url: 'https://github.com/o/r/issues/1' } })).json()).tarefa;
    assert.equal(tf.coluna, 'fazer');
    assert.equal((await post('/api/tarefas', { titulo: 'dup', pasta: repo, origem: { url: 'https://github.com/o/r/issues/1' } })).status, 400, 'issue duplicada');
    const sem = fs.mkdtempSync(path.join(os.tmpdir(), 'semgit-'));
    const tf2 = (await (await post('/api/tarefas', { titulo: 'Sem git', pasta: sem })).json()).tarefa;
    assert.equal((await post(`/api/tarefas/${tf2.id}/iniciar`, { versoes: 2 })).status, 400, 'melhor de N exige git');
    const mv = await fetch(`${B}/api/tarefas/${tf.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ coluna: 'feito' }) });
    assert.equal((await mv.json()).tarefa.coluna, 'feito');
    for (const x of [tf, tf2]) assert.equal((await fetch(`${B}/api/tarefas/${x.id}`, { method: 'DELETE', headers: H })).status, 200);

    // busca no histórico: curta demais devolve vazio; preview sem comando é recusado
    assert.deepEqual((await (await fetch(`${B}/api/busca?q=a`, { headers: H })).json()).resultados, []);
    const pv = (await (await post('/api/sessoes', { pasta: proj })).json()).sessao;
    const pvInfo = await (await fetch(`${B}/api/sessoes/${pv.id}/preview`, { headers: H })).json();
    assert.equal(pvInfo.preview, null);
    assert.equal((await post(`/api/sessoes/${pv.id}/preview`, { comando: '' })).status, 400, 'preview sem comando');

    // rede local: começa desligada e não pareia desligada
    const rede = await (await fetch(`${B}/api/rede`, { headers: H })).json();
    assert.equal(rede.rede.ativo, false);
    assert.equal((await post('/api/rede/parear', {})).status, 400);
    const estadoLocal = await (await fetch(`${B}/api/estado`, { headers: H })).json();
    assert.equal(estadoLocal.local, true);
    assert.equal((await fetch(`${B}/parear?c=qualquer`, { redirect: 'manual' })).status, 403, 'parear com rede desligada');

    assert.equal((await fetch(`${B}/api/sessoes/${sessao.id}`, { method: 'DELETE', headers: H })).status, 200);
    assert.equal((await fetch(`${B}/api/sessoes/${sessao.id}`, { headers: H })).status, 404);
  } finally {
    srv.kill();
  }
});

test('limite da assinatura: espera o reset, sobrevive a reinício e cancela', { skip: !temSdk && 'rode npm install em plugin/app' }, async () => {
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lim-'));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const g = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {} });
  const s = await g.criar({ pasta: proj });
  const reset = Math.floor(Date.now() / 1000) + 3600;
  s.limiteInfo = { status: 'rejected', resetsAt: reset };
  s.aguardarLimite();
  assert.equal(s.meta.status, 'limite');
  assert.ok(s.meta.retomarEm > reset * 1000 && s.meta.retomarEm < reset * 1000 + 5 * 60 * 1000);
  assert.equal(s.publica().retomarEm, s.meta.retomarEm);
  clearTimeout(s.timerLimite);
  // reinício do servidor: continua esperando e reagenda
  const g2 = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {} });
  const s2 = g2.pegar(s.meta.id);
  assert.equal(s2.meta.status, 'limite');
  assert.ok(s2.timerLimite, 'reagendou a retomada');
  s2.cancelarRetomada();
  assert.equal(s2.meta.status, 'pronta');
  assert.equal(s2.publica().retomarEm, null);
  // sem horário de reset: tenta de novo em ~15 min
  s2.limiteInfo = null;
  s2.aguardarLimite();
  const falta = s2.meta.retomarEm - Date.now();
  assert.ok(falta > 14 * 60 * 1000 && falta <= 15 * 60 * 1000);
  s2.cancelarRetomada();
  // o mesmo limite volta como exceção do SDK depois do 'result': continua esperando (não vira 'erro')
  s2.limiteInfo = { status: 'rejected', resetsAt: reset };
  s2.aguardarLimite();
  const agendado = s2.meta.retomarEm;
  s2.aoErroDoSdk(new Error("Claude Code returned an error result: You've hit your 5-hour limit · resets 4:30pm"));
  assert.equal(s2.meta.status, 'limite');
  assert.equal(s2.meta.retomarEm, agendado);
  s2.cancelarRetomada();
  // limite que só aparece como exceção: entra em espera em vez de erro
  s2.limiteInfo = null;
  s2.aoErroDoSdk(new Error("You've hit your weekly limit"));
  assert.equal(s2.meta.status, 'limite');
  s2.cancelarRetomada();
  // erro comum continua sendo erro
  s2.aoErroDoSdk(new Error('processo morreu'));
  assert.equal(s2.meta.status, 'erro');
});
