// Catálogos de MCP: Registro Oficial de MCP (registry.modelcontextprotocol.io) e plugins dos marketplaces do Claude Code já instalados.
// Só LÊ e TRADUZ: nada é gravado nem executado aqui. Quem adiciona é o registro (mcp-registro.mjs), sempre como pendente.
// O cliente recebe `fetch` injetável (testes sem rede) e nunca mexe em segredo: variáveis viram referências ${NOME}.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validarEntrada } from './mcp-registro.mjs';

export class ErroCatalogo extends Error {}

export const REGISTRO_URL = 'https://registry.modelcontextprotocol.io';
export const DIRETORIO_CONECTORES = 'https://claude.com/connectors';
const META = 'io.modelcontextprotocol.registry/official';
// revendedores/agregadores: publicam servidores de terceiros sob o próprio namespace. Nunca contam como o fornecedor.
const AGREGADORES = new Set(['smithery.ai', 'waystation.ai', 'apify.com', 'pipedream.net', 'pipedream.com', 'composio.dev', 'mcp.so', 'glama.ai', 'zapier.com',
  'workers.dev', 'vercel.app', 'netlify.app', 'herokuapp.com', 'onrender.com', 'fly.dev', 'railway.app', 'mcpcentral.io', 'a2awire.com']);
const TLD_COMUM = new Set(['com', 'io', 'app', 'dev', 'org', 'net', 'ai', 'co', 'so', 'cloud', 'tech', 'sh', 'eu', 'br', 'us', 'uk', 'de', 'fr', 'me', 'xyz', 'tools', 'systems']);
const GENERICOS = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu']);

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ehObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const https = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x : null; } catch { return null; } };

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// ---- namespace reverso (io.github.<org>/x, com.<dominio>/x) -------------------------------------------
export function analisarNamespace(nome) {
  const ns = String(nome || '').split('/')[0];
  const p = ns.split('.').filter(Boolean);
  if (p.length >= 3 && p[0] === 'io' && p[1] === 'github') return { tipo: 'github', dono: p.slice(2).join('.'), ns };
  if (p.length < 2) return { tipo: 'desconhecido', dono: ns, ns };
  const i = GENERICOS.has(p[1]) && p.length > 2 ? 2 : 1;
  return { tipo: 'dominio', dono: p[i], dominio: p.slice(0, i + 1).reverse().join('.'), ns };
}
const sob = (host, dominio) => host === dominio || host.endsWith(`.${dominio}`);
const donoDoRepo = (url) => { const u = https(url); return u && /(^|\.)github\.com$/i.test(u.hostname) ? (u.pathname.split('/')[1] || '').toLowerCase() : ''; };

// -> { selo: oficial|verificado|comunidade, texto, alertas[], dono }
export function avaliarServidor(s, termo = '') {
  const a = analisarNamespace(s.name);
  const slug = norm(termo);
  const alertas = [];
  const repoDono = donoDoRepo(s.repository?.url);
  const hosts = [...(s.remotes || []).map((r) => https(r.url)?.hostname), https(s.websiteUrl)?.hostname].filter(Boolean).map((h) => h.toLowerCase());
  const donoOk = (alvo) => norm(alvo) === norm(a.dono);
  let verificado = false;
  let motivo = '';
  if (a.tipo === 'github') {
    verificado = !!repoDono && donoOk(repoDono);
    motivo = verificado ? `organização GitHub ${a.dono} (dona do repositório)` : 'o namespace io.github não bate com o dono do repositório';
  } else if (a.tipo === 'dominio') {
    if (AGREGADORES.has(a.dominio)) motivo = `${a.dominio} é agregador/revendedor: publica servidores de terceiros`;
    else {
      const remotos = (s.remotes || []).map((r) => https(r.url)?.hostname.toLowerCase()).filter(Boolean);
      const remotoFora = remotos.length > 0 && !remotos.some((h) => sob(h, a.dominio));
      const siteOk = hosts.some((h) => sob(h, a.dominio));
      const repoOk = !!repoDono && donoOk(repoDono);
      if (remotoFora) motivo = `o servidor remoto fica em outro domínio (${remotos[0]}), não em ${a.dominio}`;
      else if (!siteOk && !repoOk) motivo = `o domínio ${a.dominio} não tem relação visível com o site nem com o repositório`;
      else { verificado = true; motivo = `domínio ${a.dominio} (validado pelo registro)${repoOk ? ' e dono do repositório' : ''}`; }
    }
  } else motivo = 'namespace sem formato reverso-DNS reconhecido';

  const vendor = slug.length >= 3 && norm(a.dono) === slug;
  const nomeTudo = norm(`${s.name} ${s.title || ''} ${(s.packages || []).map((p) => p.identifier).join(' ')}`);
  if (slug.length >= 3 && !vendor) {
    if (nomeTudo.includes(slug)) alertas.push(`O nome contém "${termo}", mas quem publica é "${a.dono}", não o fornecedor: tratar como terceiro.`);
    else if (slug.length >= 5 && distancia(norm(a.dono), slug) <= 2) alertas.push(`"${a.dono}" é quase igual a "${termo}": possível typosquatting.`);
  }
  for (const p of s.packages || []) {
    const m = p.registryType === 'npm' && /^@([^/]+)\//.exec(p.identifier || '');
    if (m && ![a.dono, repoDono].some((x) => x && norm(x) === norm(m[1]))) alertas.push(`O pacote npm ${p.identifier} é de outra organização (@${m[1]}) que não a do namespace (${a.dono}).`);
  }
  const tldComum = a.tipo === 'github' || TLD_COMUM.has(a.ns.split('.')[0]);
  if (verificado && vendor && !tldComum) alertas.push(`Domínio com extensão incomum (.${a.ns.split('.')[0]}) com o mesmo nome do fornecedor: confira se é mesmo dele.`);
  const selo = verificado ? (vendor && tldComum ? 'oficial' : 'verificado') : 'comunidade';
  const texto = selo === 'oficial' ? `oficial: ${a.ns} · ${motivo}`
    : selo === 'verificado' ? `verificado: ${a.ns} · ${motivo}` : `comunidade/não verificado: ${motivo}`;
  return { selo, texto, alertas, dono: a.dono };
}

// ---- tradução de uma entrada do registro para uma entrada do nosso mcp.json --------------------------------
const nomeSeguro = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 40) || 'mcp';
const nomeVar = (s) => { const v = String(s).toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/^(\d)/, '_$1').slice(0, 60); return v || 'VAR'; };
const CHAVE_SEC = /(key|token|secret|pass|auth|cred|bearer|cookie|signature|private)/i;

export function nomeSugerido(s) {
  const dono = analisarNamespace(s.name).dono;
  const resto = norm(String(s.name || '').split('/').slice(1).join('-'));
  if (!resto || ['mcp', 'server', 'mcpserver', 'api', 'main', 'default'].includes(resto)) return nomeSeguro(dono);
  return nomeSeguro(resto.includes(norm(dono)) ? String(s.name).split('/').slice(1).join('-') : `${dono}-${String(s.name).split('/').slice(1).join('-')}`);
}

function traduzirRemoto(s, prefixo, vars) {
  const ok = (s.remotes || []).filter((r) => ['streamable-http', 'sse'].includes(r.type) && https(r.url)?.protocol === 'https:');
  if (!ok.length) return null;
  const r = ok.find((x) => x.type === 'streamable-http') || ok[0];
  const sub = (t, defs = {}) => String(t).replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => {
    const nome = nomeVar(`${prefixo}_${k}`);
    const d = defs[k] || {};
    vars.set(nome, { nome, descricao: d.description || '', obrigatoria: d.isRequired !== false, secreta: !!d.isSecret });
    return `\${${nome}}`;
  });
  const headers = {};
  const opcionais = [];
  for (const h of r.headers || []) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(h.name || '')) { opcionais.push(h.name); continue; }
    const secreto = !!h.isSecret || CHAVE_SEC.test(h.name);
    let valor;
    if (h.value) valor = sub(h.value, h.variables);
    else if (h.isRequired || h.isSecret) {
      const nome = nomeVar(/^authorization$/i.test(h.name) ? `${prefixo}_TOKEN` : `${prefixo}_${h.name}`);
      vars.set(nome, { nome, descricao: h.description || '', obrigatoria: h.isRequired !== false, secreta: secreto });
      valor = /^authorization$/i.test(h.name) && !/^basic\b/i.test(h.placeholder || '') ? `Bearer \${${nome}}` : `\${${nome}}`;
    } else { opcionais.push(h.name); continue; }
    headers[h.name] = valor;
  }
  const url = sub(r.url, r.variables);
  return {
    tipo: r.type === 'sse' ? 'sse' : 'http', url, headers, opcionais,
    outras: ok.filter((x) => x !== r).map((x) => x.url),
    oauth: !Object.keys(headers).length,
  };
}

function traduzirPacote(s, prefixo, vars) {
  const pacotes = s.packages || [];
  const ordem = ['npm', 'pypi'];
  const naoSup = [];
  for (const p of [...pacotes].sort((a, b) => ordem.indexOf(a.registryType) - ordem.indexOf(b.registryType) || 0)) {
    if (!ordem.includes(p.registryType)) { naoSup.push(p); continue; }
    if ((p.transport?.type || 'stdio') !== 'stdio') { naoSup.push(p); continue; }
    const versao = p.version || s.version;
    if (!p.identifier || !versao || /^latest$/i.test(versao)) { naoSup.push(p); continue; }
    const args = p.registryType === 'npm' ? ['-y', `${p.identifier}@${versao}`] : [`${p.identifier}==${versao}`];
    const opcionais = [];
    for (const a of p.packageArguments || []) {
      const nome = a.type === 'named' ? a.name : null;
      const valor = a.value ?? a.default;
      if (valor != null && !/[{}]/.test(String(valor))) { if (nome) args.push(nome); args.push(String(valor)); continue; }
      if (a.isRequired) {
        const v = nomeVar(`${prefixo}_${nome ? nome.replace(/^-+/, '') : a.valueHint || 'ARG'}`);
        vars.set(v, { nome: v, descricao: a.description || '', obrigatoria: true, secreta: false });
        if (nome) args.push(nome);
        args.push(`\${${v}}`);
      } else opcionais.push(nome || a.valueHint || a.description || 'argumento');
    }
    const env = {};
    for (const e of p.environmentVariables || []) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name || '')) continue;
      const secreto = !!e.isSecret || CHAVE_SEC.test(e.name);
      const fixo = e.value ?? e.default;
      if (fixo != null && !secreto && !/[{}]/.test(String(fixo))) { env[e.name] = String(fixo); continue; }
      if (e.isRequired) {
        const v = nomeVar(e.name);
        vars.set(v, { nome: v, descricao: e.description || '', obrigatoria: true, secreta: secreto });
        env[e.name] = `\${${v}}`;
      } else opcionais.push(`${e.name}${secreto ? ' (segredo, opcional)' : ''}`);
    }
    return { tipo: 'stdio', comando: p.registryType === 'npm' ? 'npx' : 'uvx', args, env, opcionais, pacote: p };
  }
  return { naoSup };
}

function instrucoesNaoSuportado(s, pacotes) {
  const linhas = [];
  for (const p of pacotes) {
    const t = p.registryType;
    if (t === 'oci') linhas.push(`Imagem de contêiner: \`docker run -i --rm ${p.identifier}\` (variáveis: ${(p.environmentVariables || []).map((e) => e.name).join(', ') || 'nenhuma'}). Não é instalado automaticamente; se quiser, use "Adicionar à mão" com comando docker.`);
    else if (t === 'nuget') linhas.push(`Pacote NuGet ${p.identifier}@${p.version || s.version}: execute com \`dnx ${p.identifier}@${p.version || s.version}\`; não instalado automaticamente.`);
    else if (t === 'mcpb') linhas.push(`Pacote MCPB: baixe e instale pelo Claude Desktop (${String(p.identifier).slice(0, 200)}); não instalado automaticamente.`);
    else linhas.push(`Pacote ${t} ${p.identifier}: formato não suportado automaticamente.`);
  }
  return [...new Set(linhas)].slice(0, 4).join('\n');
}

// Traduz uma entrada ({server, _meta}) -> item do catálogo. Nunca lança: o que não dá vira instalavel:false + motivo.
export function traduzirRegistro(bruto, termo = '') {
  const s = bruto?.server || bruto;
  if (!ehObj(s) || !s.name) return null;
  const meta = bruto?._meta?.[META] || {};
  const aval = avaliarServidor(s, termo);
  const nome = nomeSugerido(s);
  const prefixo = nomeVar(aval.dono);
  const vars = new Map();
  const base = {
    fonte: 'registro', id: s.name, nomeSugerido: nome, titulo: s.title || s.name.split('/').pop(), descricao: String(s.description || '').slice(0, 400),
    versao: s.version || '', namespace: s.name.split('/')[0], fornecedor: aval.dono, selo: aval.selo, seloTexto: aval.texto, alertas: aval.alertas,
    repositorio: https(s.repository?.url)?.href || '', site: https(s.websiteUrl)?.href || '', status: meta.status || 'active',
    tipo: (s.remotes || []).length ? 'remoto' : (s.packages || []).length ? 'pacote' : 'nenhum',
  };
  const doc = base.site || base.repositorio;
  let t = traduzirRemoto(s, prefixo, vars);
  let pacote = null;
  if (!t) { pacote = traduzirPacote(s, prefixo, vars); if (!pacote.naoSup) t = pacote; }
  if (!t) {
    const naoSup = pacote?.naoSup || [];
    return { ...base, instalavel: false, motivo: naoSup.length ? 'formato de instalação não suportado automaticamente' : 'sem servidor remoto nem pacote instalável',
      instrucoes: instrucoesNaoSuportado(s, naoSup), variaveis: [], tipoMcp: null };
  }
  const entrada = t.tipo === 'stdio'
    ? { tipo: 'stdio', comando: t.comando, args: t.args, env: t.env }
    : { tipo: t.tipo, url: t.url, headers: t.headers };
  Object.assign(entrada, { descricao: base.descricao.slice(0, 300), origem: `registro:${s.name}`.slice(0, 110), ...(doc ? { fonte: doc } : {}) });
  const variaveis = [...vars.values()];
  const avisos = [];
  let instalavel = true;
  let motivo = '';
  try { avisos.push(...validarEntrada(base.nomeSugerido, { ...entrada, pendente: true }).avisos); } catch (e) { instalavel = false; motivo = e.message; }
  if (t.tipo === 'stdio' && t.comando === 'uvx') avisos.push('uvx assume que o executável tem o mesmo nome do pacote; se o teste falhar, ajuste os argumentos.');
  if (t.oauth) avisos.push('Nenhum cabeçalho de autenticação declarado: se o servidor pedir login (OAuth), autorize em claude.ai > Settings > Connectors; a sessão não interativa não completa o login.');
  if (t.outras?.length) avisos.push(`Outros endereços no registro: ${t.outras.slice(0, 3).join(', ')}`);
  return {
    ...base, instalavel, motivo, entrada, variaveis, opcionais: t.opcionais || [], avisos, tipoMcp: entrada.tipo,
    comando: t.tipo === 'stdio' ? `${t.comando} ${t.args.join(' ')}` : `${t.tipo} ${t.url}`,
  };
}

const PESO_SELO = { oficial: 0, verificado: 1, comunidade: 2 };
function pontuar(item, slug) {
  const alvo = [norm(item.id.split('/').pop()), norm(item.titulo)];
  if (!slug) return 0;
  if (alvo.includes(slug) || norm(item.fornecedor) === slug) return 0;
  if (alvo.some((x) => x.startsWith(slug))) return 1;
  return 2;
}

// ---- cliente do Registro Oficial ----------------------------------------------------------------------------
export function criarCatalogo({ fetch: f = globalThis.fetch, base = REGISTRO_URL, timeout = 8000, ttl = 5 * 60 * 1000, porPagina = 100, maxPaginas = 3, agora = () => Date.now(),
  home = os.homedir(), marketplaces } = {}) {
  const cache = new Map();

  async function pegar(caminho) {
    const url = `${base}${caminho}`;
    const c = cache.get(url);
    if (c && agora() - c.t < ttl) return c.v;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let r;
    try { r = await f(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'dev-area' } }); }
    catch (e) { throw new ErroCatalogo(e?.name === 'AbortError' ? `O registro oficial de MCP não respondeu em ${Math.round(timeout / 1000)}s. Tente de novo em instantes.` : 'Não consegui falar com o registro oficial de MCP (sem rede ou fora do ar). Tente de novo em instantes.'); }
    finally { clearTimeout(timer); }
    if (r.status === 404) return null;
    if (!r.ok) throw new ErroCatalogo(`O registro oficial de MCP respondeu ${r.status}. Tente de novo em instantes.`);
    let v;
    try { v = await r.json(); } catch { throw new ErroCatalogo('O registro oficial de MCP devolveu uma resposta que não consegui ler.'); }
    if (cache.size > 200) cache.clear();
    cache.set(url, { t: agora(), v });
    return v;
  }

  const ativo = (e) => { const m = e?._meta?.[META]; return !m || (m.status === 'active' && m.isLatest !== false); };

  async function paginas(q, max) {
    const todos = [];
    let cursor = '';
    for (let i = 0; i < max; i++) {
      const j = await pegar(`/v0/servers?version=latest&limit=${porPagina}&search=${encodeURIComponent(q)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (!j) break;
      todos.push(...(j.servers || []));
      cursor = j.metadata?.nextCursor || '';
      if (!cursor) break;
    }
    return { todos, mais: !!cursor };
  }

  async function buscarRegistro(termo, { limite = 15 } = {}) {
    const q = String(termo || '').trim();
    const slug = norm(q);
    // 1) o termo solto (várias páginas); 2) "<.termo/>" acha namespaces do fornecedor (com.termo/, io.github.termo/, app.termo/) mesmo no meio de milhares de io.github.*
    const consultas = [paginas(q, maxPaginas)];
    if (slug.length >= 2 && !/\s/.test(q)) consultas.push(paginas(`.${q.toLowerCase()}/`, 1));
    const res = await Promise.allSettled(consultas);
    if (res.every((r) => r.status === 'rejected')) throw res[0].reason instanceof ErroCatalogo ? res[0].reason : new ErroCatalogo('Falha ao consultar o registro oficial de MCP.');
    const vistos = new Map();
    let mais = false;
    for (const r of res) if (r.status === 'fulfilled') { mais ||= r.value.mais; for (const e of r.value.todos) if (ativo(e) && e.server?.name && !vistos.has(e.server.name)) vistos.set(e.server.name, e); }
    const itens = [...vistos.values()].map((e) => traduzirRegistro(e, q)).filter(Boolean);
    itens.sort((a, b) => PESO_SELO[a.selo] - PESO_SELO[b.selo] || pontuar(a, slug) - pontuar(b, slug) || Number(b.instalavel) - Number(a.instalavel) || a.id.localeCompare(b.id));
    return { fonte: 'registro', termo: q, total: itens.length, truncado: itens.length > limite || mais, itens: itens.slice(0, limite) };
  }

  async function obterRegistro(id, termo = '') {
    const nome = String(id || '');
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(nome)) throw new ErroCatalogo('identificador do registro inválido');
    const j = await pegar(`/v0/servers/${encodeURIComponent(nome)}/versions/latest`);
    if (!j) throw new ErroCatalogo(`"${nome}" não está no registro oficial de MCP.`);
    const item = traduzirRegistro(j, termo || nome.split('/')[0].split('.').pop());
    if (!item) throw new ErroCatalogo('resposta do registro sem servidor');
    return item;
  }

  // plugins dos marketplaces do Claude Code já instalados que trazem MCP (.mcp.json ou mcpServers). Melhor esforço.
  function buscarPlugins(termo) {
    const q = String(termo || '').trim().toLowerCase();
    const raiz = marketplaces || path.join(home, '.claude', 'plugins', 'marketplaces');
    const itens = [];
    let mkts = [];
    try { mkts = fs.readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return { fonte: 'plugins', termo: q, total: 0, itens: [], aviso: 'Nenhum marketplace de plugins encontrado neste computador.' }; }
    const lerJ = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
    for (const m of mkts) {
      const dir = path.join(raiz, m);
      const cat = lerJ(path.join(dir, '.claude-plugin', 'marketplace.json'));
      for (const p of cat?.plugins || []) {
        if (!p?.name) continue;
        const texto = `${p.name} ${p.description || ''} ${(p.keywords || p.tags || []).join(' ')}`.toLowerCase();
        if (q && !texto.includes(q)) continue;
        let servidores = ehObj(p.mcpServers) ? Object.keys(p.mcpServers) : [];
        if (!servidores.length && typeof p.source === 'string') {
          const pdir = path.resolve(dir, p.source);
          if (pdir.startsWith(path.resolve(dir))) {
            const mj = lerJ(path.join(pdir, '.mcp.json'));
            const pj = lerJ(path.join(pdir, '.claude-plugin', 'plugin.json'));
            const mapa = mj?.mcpServers || mj || pj?.mcpServers;
            if (ehObj(mapa)) servidores = Object.keys(mapa).filter((k) => ehObj(mapa[k]));
          }
        }
        if (!servidores.length) continue;
        itens.push({ fonte: 'plugin', id: `${p.name}@${m}`, titulo: p.name, descricao: String(p.description || '').slice(0, 300), marketplace: m, servidores,
          comandoInstalar: `claude plugin install ${p.name}@${m}`, instalavel: false, selo: 'plugin', seloTexto: `plugin do marketplace ${m}`, alertas: [],
          nota: 'Instalado pelo CLI do Claude Code (não pelo registro do dev-area).' });
      }
    }
    itens.sort((a, b) => a.titulo.localeCompare(b.titulo));
    return { fonte: 'plugins', termo: q, total: itens.length, itens: itens.slice(0, 30) };
  }

  async function buscar({ q = '', fonte = 'registro', limite } = {}) {
    if (fonte === 'plugins') return buscarPlugins(q);
    if (fonte !== 'registro') throw new ErroCatalogo('fonte inválida (use registro ou plugins)');
    return buscarRegistro(q, { limite });
  }

  return { buscar, buscarRegistro, obterRegistro, buscarPlugins, limparCache: () => cache.clear() };
}

// Adiciona ao registro (sempre PENDENTE e desligado) uma entrada do catálogo. Relê o item no servidor: nada do que o cliente
// mandar além do id e do apelido entra no mcp.json.
export async function adicionarDoCatalogo({ registro, catalogo, id, nome, quem = 'painel', aceitarComunidade = false }) {
  const item = await catalogo.obterRegistro(id);
  if (!item.instalavel) throw new ErroCatalogo(`Não dá para adicionar automaticamente${item.motivo ? `: ${item.motivo}` : ''}.${item.instrucoes ? ` ${item.instrucoes}` : ''}`);
  if (item.selo === 'comunidade' && !aceitarComunidade) throw new ErroCatalogo(`Origem não verificada (${item.seloTexto}). Só adicione se o usuário pediu esse servidor de comunidade pelo nome.`);
  const r = registro.adicionar(String(nome || item.nomeSugerido), item.entrada, { quem });
  return { ...r, item: { id: item.id, selo: item.selo, seloTexto: item.seloTexto, alertas: item.alertas, variaveis: item.variaveis, opcionais: item.opcionais } };
}
