'use strict';
// Catálogo de MCPs (Registro Oficial): tradução, selo de verificação, typosquatting, paginação, erros de rede e API. SEM rede: fetch injetado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const cat = () => import(pathToFileURL(path.join(APP, 'mcp-catalogo.mjs')).href);
const reg = () => import(pathToFileURL(path.join(APP, 'mcp-registro.mjs')).href);
const lerFix = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
const LISTA = lerFix('mcp-registro-oficial.json');
const REMOTO = lerFix('mcp-registro-remoto.json');

// fetch falso: devolve o que a função mandar; guarda as URLs chamadas
function falso(resp) {
  const chamadas = [];
  const f = async (url, opts) => {
    chamadas.push(url);
    const r = await resp(new URL(url), opts);
    return { ok: r.status === undefined || r.status < 400, status: r.status ?? 200, json: async () => r.corpo };
  };
  f.chamadas = chamadas;
  return f;
}
const servidorFixo = () => falso(() => ({ corpo: LISTA }));
const porNome = (r, id) => r.itens.find((i) => i.id === id);

test('busca: só a última versão ativa; oficial primeiro; agregador e terceiros marcados', async () => {
  const { criarCatalogo } = await cat();
  const c = criarCatalogo({ fetch: servidorFixo() });
  const r = await c.buscar({ q: 'supabase' });
  const ids = r.itens.map((i) => i.id);
  assert.equal(ids.filter((x) => x === 'com.supabase/mcp').length, 1, 'versão antiga fora');
  assert.ok(!ids.includes('com.velho/antigo'), 'status deleted fora');
  assert.equal(r.itens[0].id, 'com.supabase/mcp');
  assert.equal(r.itens[0].selo, 'oficial');
  assert.match(r.itens[0].seloTexto, /^oficial: com\.supabase/);
  const smithery = porNome(r, 'ai.smithery/MisterSandFR-supabase-mcp-selfhosted');
  assert.equal(smithery.selo, 'comunidade');
  assert.match(smithery.seloTexto, /agregador|terceiros/);
  assert.ok(smithery.alertas.some((a) => /terceiro/.test(a)));
  // verificados vêm antes de comunidade
  const ordem = r.itens.map((i) => i.selo);
  assert.deepEqual(ordem, [...ordem].sort((a, b) => ['oficial', 'verificado', 'comunidade'].indexOf(a) - ['oficial', 'verificado', 'comunidade'].indexOf(b)));
});

test('selo: io.github exige a org dona do repositório; org diferente vira comunidade', async () => {
  const { traduzirRegistro } = await cat();
  const ok = traduzirRegistro(LISTA.servers[4], 'acme');
  assert.equal(ok.selo, 'oficial');
  assert.match(ok.seloTexto, /organização GitHub acme/);
  const falsa = structuredClone(LISTA.servers[4]);
  falsa.server.repository.url = 'https://github.com/outra/mcp-npm';
  const t = traduzirRegistro(falsa, 'acme');
  assert.equal(t.selo, 'comunidade');
  assert.match(t.seloTexto, /não bate com o dono/);
});

test('anti-typosquatting: nome do fornecedor em publicador alheio e pacote @outra-org alertam', async () => {
  const { traduzirRegistro } = await cat();
  const t = traduzirRegistro(LISTA.servers[3], 'supabase');
  assert.ok(t.alertas.some((a) => /contém "supabase".*"supabase-helper"/.test(a)), JSON.stringify(t.alertas));
  assert.ok(t.alertas.some((a) => /@other-org/.test(a)), JSON.stringify(t.alertas));
  assert.notEqual(t.selo, 'oficial');
  const parecido = traduzirRegistro({ server: { name: 'com.supabse/mcp', version: '1.0.0', websiteUrl: 'https://supabse.com', remotes: [{ type: 'streamable-http', url: 'https://supabse.com/mcp' }] } }, 'supabase');
  assert.ok(parecido.alertas.some((a) => /typosquatting/.test(a)));
  assert.notEqual(parecido.selo, 'oficial');
});

test('tradução: remoto http com header secreto vira ${VAR}, nunca valor', async () => {
  const { traduzirRegistro } = await cat();
  const { validarEntrada } = await reg();
  const t = traduzirRegistro(REMOTO, 'cloudy');
  assert.equal(t.instalavel, true);
  assert.equal(t.tipoMcp, 'http');
  assert.equal(t.entrada.url, 'https://mcp.cloudy.com/mcp');
  assert.deepEqual(t.entrada.headers, { Authorization: 'Bearer ${CLOUDY_TOKEN}' });
  assert.deepEqual(t.variaveis.map((v) => [v.nome, v.secreta]), [['CLOUDY_TOKEN', true]]);
  assert.deepEqual(t.opcionais, ['X-Org']);
  assert.ok(t.avisos.some((a) => /sse/.test(a)), 'outros endereços listados');
  assert.equal(t.entrada.origem, 'registro:com.cloudy/api');
  assert.doesNotThrow(() => validarEntrada(t.nomeSugerido, { ...t.entrada, pendente: true }));
});

test('tradução: npm com env secreta -> npx -y pacote@versão fixa e ${VAR}; opcional fica de fora', async () => {
  const { traduzirRegistro } = await cat();
  const t = traduzirRegistro(LISTA.servers[4], 'acme');
  assert.equal(t.entrada.comando, 'npx');
  assert.deepEqual(t.entrada.args.slice(0, 3), ['-y', '@acme/mcp-server@2.0.1', 'serve']);
  assert.deepEqual(t.entrada.env, { ACME_API_KEY: '${ACME_API_KEY}' });
  assert.ok(t.opcionais.some((o) => /ACME_DEBUG/.test(o)));
  assert.ok(t.opcionais.includes('--region'));
  assert.ok(!JSON.stringify(t.entrada).includes('latest'));
  assert.equal(t.avisos.filter((a) => /versão não fixada/.test(a)).length, 0);
});

test('tradução: pypi -> uvx pacote==versão; oci não é suportado e mostra instruções', async () => {
  const { traduzirRegistro } = await cat();
  const py = traduzirRegistro(LISTA.servers[5], 'pyco');
  assert.equal(py.entrada.comando, 'uvx');
  assert.deepEqual(py.entrada.args, ['pyco-mcp==0.3.0']);
  assert.equal(py.avisos.filter((a) => /versão não fixada/.test(a)).length, 0);
  const oci = traduzirRegistro(LISTA.servers[6], 'dock');
  assert.equal(oci.instalavel, false);
  assert.match(oci.motivo, /não suportado/);
  assert.match(oci.instrucoes, /docker run -i --rm ghcr\.io\/dock\/img:1\.2\.0/);
  assert.equal(oci.entrada, undefined);
});

test('paginação: segue nextCursor até o limite de páginas e deduplica', async () => {
  const { criarCatalogo } = await cat();
  const mk = (n) => ({ server: { name: `com.p${n}/x`, version: '1.0.0', websiteUrl: `https://p${n}.com`, remotes: [{ type: 'streamable-http', url: `https://p${n}.com/mcp` }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } } });
  const f = falso((u) => {
    if (u.searchParams.get('search').startsWith('.')) return { corpo: { servers: [], metadata: { count: 0 } } };
    const cur = u.searchParams.get('cursor');
    if (!cur) return { corpo: { servers: [mk(1), mk(2)], metadata: { nextCursor: 'c2' } } };
    if (cur === 'c2') return { corpo: { servers: [mk(2), mk(3)], metadata: { nextCursor: 'c3' } } };
    return { corpo: { servers: [mk(4)], metadata: {} } };
  });
  const c = criarCatalogo({ fetch: f, maxPaginas: 5 });
  const r = await c.buscar({ q: 'p' });
  assert.deepEqual(r.itens.map((i) => i.id).sort(), ['com.p1/x', 'com.p2/x', 'com.p3/x', 'com.p4/x']);
  const limitado = await criarCatalogo({ fetch: f, maxPaginas: 2 }).buscar({ q: 'p' });
  assert.equal(limitado.itens.length, 3);
  assert.equal(limitado.truncado, true);
  assert.ok(f.chamadas.some((u) => u.includes('cursor=c2')));
});

test('cache em memória: segunda busca igual não repete a chamada; ttl expira', async () => {
  const { criarCatalogo } = await cat();
  let t = 0;
  const f = servidorFixo();
  const c = criarCatalogo({ fetch: f, ttl: 1000, agora: () => t });
  await c.buscar({ q: 'supabase' });
  const n = f.chamadas.length;
  await c.buscar({ q: 'supabase' });
  assert.equal(f.chamadas.length, n);
  t = 5000;
  await c.buscar({ q: 'supabase' });
  assert.ok(f.chamadas.length > n);
});

test('falhas de rede e HTTP viram erro amigável (sem vazar detalhe técnico)', async () => {
  const { criarCatalogo, ErroCatalogo } = await cat();
  const cai = criarCatalogo({ fetch: async () => { throw new Error('ECONNREFUSED 10.0.0.1'); } });
  await assert.rejects(cai.buscar({ q: 'x' }), (e) => e instanceof ErroCatalogo && /sem rede ou fora do ar/.test(e.message) && !/ECONNREFUSED/.test(e.message));
  const tempo = criarCatalogo({ timeout: 10, fetch: (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })))) });
  await assert.rejects(tempo.buscar({ q: 'x' }), /não respondeu/);
  const c500 = criarCatalogo({ fetch: falso(() => ({ status: 503, corpo: {} })) });
  await assert.rejects(c500.buscar({ q: 'x' }), /respondeu 503/);
  await assert.rejects(criarCatalogo({ fetch: servidorFixo() }).buscar({ q: 'x', fonte: 'outra' }), /fonte inválida/);
});

test('plugins: lê marketplaces locais e lista só os que trazem MCP, com o comando de instalação', async () => {
  const { criarCatalogo } = await cat();
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'));
  const mk = path.join(raiz, 'meu-mkt');
  fs.mkdirSync(path.join(mk, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(mk, 'plugins', 'com-mcp'), { recursive: true });
  fs.mkdirSync(path.join(mk, 'plugins', 'sem-mcp'), { recursive: true });
  fs.writeFileSync(path.join(mk, 'plugins', 'com-mcp', '.mcp.json'), JSON.stringify({ mcpServers: { docs: { type: 'http', url: 'https://x.com/mcp' } } }));
  fs.writeFileSync(path.join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ plugins: [
    { name: 'com-mcp', description: 'Docs via MCP', source: './plugins/com-mcp' },
    { name: 'sem-mcp', description: 'nada', source: './plugins/sem-mcp' },
    { name: 'fora', description: 'escapa', source: '../../..' },
    { name: 'remoto', description: 'externo', source: { source: 'github', repo: 'a/b' } }] }));
  const c = criarCatalogo({ fetch: servidorFixo(), marketplaces: raiz });
  const r = await c.buscar({ fonte: 'plugins', q: 'docs' });
  assert.equal(r.itens.length, 1);
  assert.equal(r.itens[0].comandoInstalar, 'claude plugin install com-mcp@meu-mkt');
  assert.deepEqual(r.itens[0].servidores, ['docs']);
  const nada = await criarCatalogo({ fetch: servidorFixo(), marketplaces: path.join(raiz, 'nao-existe') }).buscar({ fonte: 'plugins', q: '' });
  assert.equal(nada.itens.length, 0);
});

test('adicionarDoCatalogo: entra pendente e desligado, sem segredo no JSON; comunidade e não-suportado são recusados', async () => {
  const { criarCatalogo, adicionarDoCatalogo } = await cat();
  const { criarRegistro } = await reg();
  const base = new Map(LISTA.servers.map((s) => [s.server.name + '@' + s.server.version, s]));
  const f = falso((u) => {
    const m = /\/v0\/servers\/(.+)\/versions\/latest/.exec(u.pathname);
    if (!m) return { corpo: LISTA };
    const nome = decodeURIComponent(m[1]);
    const e = [...base.values()].find((s) => s.server.name === nome && s._meta['io.modelcontextprotocol.registry/official'].isLatest) || (nome === 'com.cloudy/api' ? REMOTO : null);
    return e ? { corpo: e } : { status: 404, corpo: {} };
  });
  const catalogo = criarCatalogo({ fetch: f });
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-cat-'));
  const registro = criarRegistro({ area, env: {} });
  const r = await adicionarDoCatalogo({ registro, catalogo, id: 'io.github.acme/mcp-npm' });
  assert.equal(r.mcp.pendente, true);
  assert.equal(r.mcp.ligado, false);
  assert.equal(r.mcp.origem, 'registro:io.github.acme/mcp-npm');
  assert.deepEqual(r.mcp.variaveisStatus.map((v) => [v.nome, v.definida]), [['ACME_API_KEY', false]]);
  const json = fs.readFileSync(registro.arqJson, 'utf8');
  assert.match(json, /\$\{ACME_API_KEY\}/);
  await assert.rejects(adicionarDoCatalogo({ registro, catalogo, id: 'ai.smithery/MisterSandFR-supabase-mcp-selfhosted' }), /Origem não verificada/);
  const com = await adicionarDoCatalogo({ registro, catalogo, id: 'ai.smithery/MisterSandFR-supabase-mcp-selfhosted', aceitarComunidade: true });
  assert.equal(com.mcp.pendente, true);
  await assert.rejects(adicionarDoCatalogo({ registro, catalogo, id: 'io.github.dock/img' }), /não suportado automaticamente/);
  await assert.rejects(adicionarDoCatalogo({ registro, catalogo, id: 'com.nao/existe' }), /não está no registro/);
  await assert.rejects(adicionarDoCatalogo({ registro, catalogo, id: '../../etc' }), /inválido/);
  await assert.rejects(adicionarDoCatalogo({ registro, catalogo, id: 'io.github.acme/mcp-npm' }), /já existe/);
});

// ---- ferramentas da Taylor -------------------------------------------------------------------------------------
async function ferramentas(catalogo) {
  const { Sessoes } = await import(pathToFileURL(path.join(APP, 'sessoes.mjs')).href);
  const { ferramentasDeMcp } = await import(pathToFileURL(path.join(APP, 'ferramentas-mcp.mjs')).href);
  const { criarRegistro } = await reg();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-cat-tools-'));
  const registro = criarRegistro({ area: path.join(tmp, 'area'), env: {} });
  const g = new Sessoes({ dir: path.join(tmp, 's'), pluginDir: tmp, emitir: () => {}, mcpRegistro: registro, mcpCatalogo: catalogo });
  const sessao = await g.criar({ pasta: tmp });
  return { ferr: Object.fromEntries(ferramentasDeMcp({ sessao }).map((t) => [t.name, t.handler])), registro };
}
const txt = (r) => r.content.map((c) => c.text).join('\n');

test('Taylor: mcp_buscar_oficial com termo lista candidatos com selo; adicionar por registro grava pendente; ligar exige ok', async () => {
  const { criarCatalogo } = await cat();
  const f = falso((u) => (/versions\/latest/.test(u.pathname) ? { corpo: LISTA.servers[0] } : { corpo: LISTA }));
  const { ferr, registro } = await ferramentas(criarCatalogo({ fetch: f }));
  const b = await ferr.mcp_buscar_oficial({ termo: 'supabase' }, {});
  assert.ok(!b.isError, txt(b));
  assert.match(txt(b), /\[OFICIAL\] id: com\.supabase\/mcp/);
  assert.match(txt(b), /\[COMUNIDADE\] id: ai\.smithery/);
  assert.match(txt(b), /executa: http https:\/\/mcp\.supabase\.com\/mcp/);
  assert.equal(registro.listar().length, 0, 'buscar não grava');
  const a = await ferr.mcp_adicionar({ registro: 'com.supabase/mcp', nome: 'supabase' }, {});
  assert.ok(!a.isError, txt(a));
  assert.match(txt(a), /PENDENTE/);
  assert.equal(registro.listar()[0].ligado, false);
  const sem = await ferr.mcp_ligar({ nome: 'supabase' }, {});
  assert.equal(sem.isError, true);
});

test('Taylor: registro fora do ar vira erro amigável; sem termo e sem campos pede os campos', async () => {
  const { criarCatalogo } = await cat();
  const { ferr } = await ferramentas(criarCatalogo({ fetch: async () => { throw new Error('boom'); } }));
  const b = await ferr.mcp_buscar_oficial({ termo: 'supabase' }, {});
  assert.equal(b.isError, true);
  assert.match(txt(b), /registro oficial de MCP/);
  const v = await ferr.mcp_buscar_oficial({}, {});
  assert.equal(v.isError, true);
  assert.match(txt(v), /falta "nome"/);
  const c = await ferr.mcp_adicionar({ registro: 'com.x/y' }, {});
  assert.equal(c.isError, true);
  assert.match(txt(c), /registro oficial de MCP/);
});

test('apelido sugerido: nome genérico usa o fornecedor', async () => {
  const { nomeSugerido } = await cat();
  assert.equal(nomeSugerido({ name: 'com.supabase/mcp' }), 'supabase');
  assert.equal(nomeSugerido({ name: 'io.github.github/github-mcp-server' }), 'github-mcp-server');
  assert.equal(nomeSugerido({ name: 'io.github.acme/mcp-npm' }), 'acme-mcp-npm');
});
