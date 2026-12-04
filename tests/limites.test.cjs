'use strict';
// Painel de limites: parsers (Codex rate_limits, stats do Gemini, erros 429/503), registro local e GET /api/limites.
// Fixtures escritas à mão, sem token nem credencial.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const lim = () => import(pathToFileURL(path.join(APP, 'limites.mjs')).href);
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));

// linhas como as dos logs de sessão do Codex (~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl)
const linhaTokenCount = (rl, ts = '2026-12-03T04:45:02.481Z') => JSON.stringify({ timestamp: ts, type: 'event_msg',
  payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 10, output_tokens: 2 } }, rate_limits: rl } });
const RL_FREE = { limit_id: 'codex', primary: { used_percent: 21.0, window_minutes: 43200, resets_at: 1798833131 }, secondary: null,
  credits: { has_credits: false, unlimited: false, balance: null }, plan_type: 'free', rate_limit_reached_type: null };
const RL_PLUS = { primary: { used_percent: 92.5, window_minutes: 300, resets_in_seconds: 3600 }, secondary: { used_percent: 40, window_minutes: 10080, resets_at: 1798833131 },
  plan_type: 'plus', rate_limit_reached_type: null };

test('Codex: acha o último rate_limits no log e ignora linhas sem ele', async () => {
  const { rateLimitsDoLog } = await lim();
  const texto = [linhaTokenCount(RL_PLUS, '2026-12-01T10:00:00Z'), '{"type":"event_msg","payload":{"type":"task_complete"}}',
    linhaTokenCount(RL_FREE), 'linha quebrada {', linhaTokenCount(null), ''].join('\n');
  const r = rateLimitsDoLog(texto);
  assert.equal(r.rl.plan_type, 'free');
  assert.equal(r.quando, Date.parse('2026-12-03T04:45:02.481Z'));
  assert.equal(rateLimitsDoLog('{"type":"x"}\n'), null);
});

test('Codex: normaliza snake_case (log) e camelCase (app-server)', async () => {
  const { normalizarCodex, rotuloJanela } = await lim();
  const agora = Date.parse('2026-12-03T05:00:00Z');
  const a = normalizarCodex(RL_FREE, { agora });
  assert.equal(a.plano, 'free');
  assert.deepEqual(a.janelas, [{ rotulo: 'Mês (30 dias)', pct: 21, reseta: 1798833131000 }]);
  const quando = Date.parse('2026-12-03T04:00:00Z');
  const b = normalizarCodex(RL_PLUS, { quando, agora });
  assert.equal(b.janelas[0].rotulo, 'Sessão (5 h)');
  assert.equal(b.janelas[0].reseta, quando + 3600_000, 'resets_in_seconds conta a partir da leitura');
  assert.equal(b.janelas[1].rotulo, 'Semana');
  const c = normalizarCodex({ primary: { usedPercent: 21, windowDurationMins: 43200, resetsAt: 1798833132 }, planType: 'free', rateLimitReachedType: 'rate_limit_reached',
    credits: { hasCredits: true, unlimited: false, balance: '5' } }, { agora });
  assert.equal(c.janelas[0].pct, 21);
  assert.equal(c.bloqueado, 'rate_limit_reached');
  assert.deepEqual(c.creditos, { tem: true, ilimitado: false, saldo: '5' });
  // janela que já virou: não mostra o % velho
  const d = normalizarCodex({ primary: { used_percent: 99, window_minutes: 300, resets_at: 1000 } }, { agora });
  assert.equal(d.janelas[0].pct, null);
  assert.match(d.janelas[0].nota, /reiniciou/);
  assert.equal(rotuloJanela(1440), '1 dias');
  assert.equal(normalizarCodex(null), null);
});

test('Codex: lê o snapshot mais novo da pasta de sessões', async () => {
  const { ultimoSnapshotCodex } = await lim();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-'));
  const velho = path.join(home, 'sessions', '2026', '11', '30'); const novo = path.join(home, 'sessions', '2026', '12', '03');
  fs.mkdirSync(velho, { recursive: true }); fs.mkdirSync(novo, { recursive: true });
  fs.writeFileSync(path.join(velho, 'rollout-a.jsonl'), `${linhaTokenCount(RL_PLUS, '2026-11-30T00:00:00Z')}\n`);
  fs.writeFileSync(path.join(novo, 'rollout-b.jsonl'), `${linhaTokenCount(RL_FREE)}\n`);
  fs.writeFileSync(path.join(novo, 'rollout-c.jsonl'), '{"type":"session_meta"}\n'); // mais novo, sem snapshot
  assert.equal(ultimoSnapshotCodex(home).rl.plan_type, 'free');
  assert.equal(ultimoSnapshotCodex(path.join(home, 'nada')), null);
  fs.rmSync(home, { recursive: true, force: true });
});

test('erros de limite/sobrecarga (Codex e Gemini 429/503)', async () => {
  const { classificarErro } = await lim();
  assert.equal(classificarErro('codex', 'You’ve hit your usage limit. Upgrade to Plus to continue using Codex').tipo, 'limite');
  const g = classificarErro('gemini', '[API Error: 429 RESOURCE_EXHAUSTED] Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 250, model: gemini-2.5-flash. Please retry in 41.2s.');
  assert.deepEqual([g.codigo, g.tipo, g.limite, g.tentarEm, g.metrica], [429, 'limite', 250, 41, 'generativelanguage.googleapis.com/generate_content_free_tier_requests']);
  assert.equal(classificarErro('gemini', 'got status: 503 UNAVAILABLE. The model is overloaded.').tipo, 'sobrecarga');
  assert.equal(classificarErro('codex', 'not logged in'), null);
  assert.equal(classificarErro('codex', ''), null);
});

test('registro local: soma execuções e tokens por dia e guarda o último erro', async () => {
  const { RegistroUso, tokensDe } = await lim();
  assert.deepEqual(tokensDe('gemini', { total_tokens: 130, input_tokens: 100, output_tokens: 30, models: {} }), { entrada: 100, saida: 30 });
  assert.deepEqual(tokensDe('codex', { input_tokens: 50, cached_input_tokens: 40, output_tokens: 5 }), { entrada: 50, saida: 5 });
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reg-')), 'app', 'limites.json');
  const r = new RegistroUso({ arquivo: arq });
  r.anotar('gemini', { ok: true, uso: { input_tokens: 100, output_tokens: 30 }, modelo: 'gemini-2.5-flash' });
  r.anotar('gemini', { ok: true, uso: { input_tokens: 10, output_tokens: 3 }, modelo: 'gemini-2.5-flash' });
  const e = r.anotar('gemini', { ok: false, erro: 'status 429 quota exceeded', modelo: 'gemini-2.5-flash' });
  assert.equal(e.codigo, 429);
  r.anotar('codex', { ok: false, erro: 'falhou por outro motivo' });
  const h = r.hoje('gemini');
  assert.deepEqual([h.execucoes, h.erros, h.tokens.entrada, h.tokens.saida, h.modelos['gemini-2.5-flash']], [3, 1, 110, 33, 3]);
  assert.equal(r.ultimoErro('codex'), null, 'erro comum não vira "último limite"');
  // outro processo (agente.mjs) anotando no mesmo arquivo não se perde
  new RegistroUso({ arquivo: arq }).anotar('gemini', { ok: true });
  assert.equal(r.hoje('gemini').execucoes, 4);
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).ultimoErro.gemini.modelo, 'gemini-2.5-flash');
});

test('Gemini: cartão com contagem do dia, reset à meia-noite do Pacífico e limite configurável', async () => {
  const { RegistroUso, itemGemini, proximaMeiaNoitePacifico } = await lim();
  // 2026-12-03 10:00 UTC = 02:00 em Los Angeles (PST, UTC-8) -> zera 2026-12-04 08:00 UTC
  assert.equal(proximaMeiaNoitePacifico(Date.parse('2026-12-03T10:00:00Z')), Date.parse('2026-12-04T08:00:00Z'));
  // horário de verão (PDT, UTC-7)
  assert.equal(proximaMeiaNoitePacifico(Date.parse('2026-07-01T12:00:00Z')), Date.parse('2026-07-02T07:00:00Z'));
  const r = new RegistroUso({ arquivo: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reg-')), 'l.json') });
  r.anotar('gemini', { ok: true }); r.anotar('gemini', { ok: false, erro: '429 RESOURCE_EXHAUSTED' });
  const sem = itemGemini({ conta: { logado: true }, registro: r, modelo: 'gemini-2.5-flash' });
  assert.equal(sem.janelas[0].usado, 2);
  assert.equal(sem.janelas[0].pct, null, 'sem limite configurado não inventa %');
  assert.equal(sem.bloqueado, 'limite');
  const com = itemGemini({ conta: { logado: true }, registro: r, limiteDia: '20' });
  assert.equal(com.janelas[0].pct, 10);
  assert.match(com.link, /aistudio\.google\.com/);
});

test('Claude e Codex: montagem do cartão', async () => {
  const { itemClaude, itemCodex } = await lim();
  const c = itemClaude({ plano: 'max', disponivel: true, janelas: [{ rotulo: 'Sessão (5 h)', pct: 40, reseta: '2026-12-03T15:00:00Z' }], atualizado: 5 }, { logado: true });
  assert.deepEqual([c.id, c.plano, c.janelas[0].reseta, c.atualizado], ['claude', 'max', Date.parse('2026-12-03T15:00:00Z'), 5]);
  assert.equal(itemClaude(null, {}).janelas.length, 0);
  const agora = Date.parse('2026-12-03T05:00:00Z');
  const vivo = itemCodex({ conta: { logado: true, como: 'conta ChatGPT' }, vivo: { rl: RL_FREE, permitido: true }, agora });
  assert.match(vivo.fonte, /ao vivo/);
  const log = itemCodex({ conta: { logado: true }, log: { rl: RL_FREE, quando: agora - 1000 }, agora });
  assert.match(log.fonte, /sessões/);
  assert.equal(log.atualizado, agora - 1000);
  assert.equal(itemCodex({ conta: { logado: true }, vivo: { rl: RL_FREE, permitido: false }, agora }).bloqueado, 'limite');
  assert.equal(itemCodex({ conta: {}, agora }).fonte, 'sem dados ainda');
});

test('GET /api/limites num servidor temporário', { skip: !temSdk && 'rode npm install em plugin/app', timeout: 90_000 }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-lim-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-lim-'));
  const dia = path.join(codexHome, 'sessions', '2026', '12', '03');
  fs.mkdirSync(dia, { recursive: true });
  fs.writeFileSync(path.join(dia, 'rollout-x.jsonl'), `${linhaTokenCount(RL_FREE)}\n`);
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.writeFileSync(path.join(home, 'app', 'limites.json'), JSON.stringify({ dias: {}, ultimoErro: { gemini: { codigo: 429, tipo: 'limite', texto: 'quota', quando: 1 } } }));
  const porta = 4900 + Math.floor(Math.random() * 90);
  const srv = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta), CODEX_HOME: codexHome }, stdio: 'ignore' });
  const B = `http://127.0.0.1:${porta}`;
  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`${B}/api/saude`)).ok) break; } catch { /* subindo */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal((await fetch(`${B}/api/limites`)).status, 401, 'sem cookie');
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const r = await fetch(`${B}/api/limites?forcar`, { headers: { cookie: `devarea_${porta}=${token}` } });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.deepEqual(j.ias.map((x) => x.id), ['claude', 'codex', 'gemini']);
    for (const it of j.ias) {
      for (const k of ['nome', 'conectado', 'fonte', 'janelas']) assert.ok(k in it, `${it.id}.${k}`);
      assert.ok(Array.isArray(it.janelas));
    }
    const codex = j.ias[1];
    if (codex.instalado) {
      // CODEX_HOME temporário não tem login: o app-server não responde e vale o log da sessão
      assert.equal(codex.plano, 'free');
      assert.equal(codex.janelas[0].pct, 21);
    }
    assert.equal(j.ias[2].ultimoErro.codigo, 429);
    assert.doesNotMatch(JSON.stringify(j), /accountId|access_token|refresh_token/);
  } finally {
    srv.kill();
    await new Promise((r) => setTimeout(r, 300));
    await new Promise((r) => setTimeout(r, 3000)); // o codex app-server solta a pasta depois de sair
    for (const d of [home, codexHome]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* arquivo preso no Windows */ }
  }
});
