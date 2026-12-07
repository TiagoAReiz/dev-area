// Servidor local da tela do dev-area. Só escuta em 127.0.0.1 e exige o cookie de acesso.
// Uso: node server.mjs   (normalmente iniciado pelo abrir.mjs)
// As instâncias (sessões, vigias, tarefas...) vivem no núcleo (nucleo.mjs), compartilhado via globalThis.__devarea.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { iniciarNucleo } from './nucleo.mjs';
import { escutar } from './atualizar.mjs';

const N = iniciarNucleo();
const { AQUI, PORTA, VERSAO, COOKIE, TOKEN, APP, PLUGIN, DADOS, TIPOS, TIPOS_VIGIA, Erro400, ErroAtualizacao,
  sessoes, vigias, tarefas, previews, contas, rede, projetos, voz, atualizador, servidoresRede,
  emitir, ligarRede, desligarRede, autoMerge, contexto, montarLimites, sugerirPastas, sessoesTerminal, salvarAnexo, montarConteudo,
  iniciarTarefa, escolherVersao, anotarVigia, rodar, ehLocal, ehPrivado, origemReq, ehLocalReq, autorizado, nomeDoAparelho,
  estadoTailscale, ligarServeTailscale, instalarTailscale, loginTailscale, abrirNoNavegador,
  estadoContas, abrirLogin, instalarIa, abrirNoVscode, usarChaveNoGemini, statusLogin, comando,
  criarProjeto, problemaNoNome, workfolderPadrao, sugerirComando, raizDoRepo, NOTA_VOZ, ErroProjeto, ErroConta } = N;
const encerrarServidor = N.encerrar;

// ---- utilitários HTTP -------------------------------------------------------
function json(res, status, corpo) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
}
function lerCorpo(req, limite = 300 * 1024 * 1024) {
  return new Promise((ok, falha) => {
    const partes = [];
    let tam = 0;
    req.on('data', (c) => { tam += c.length; if (tam > limite) { falha(new Erro400('arquivo grande demais (máx. 300 MB)')); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}
const lerJson = async (req) => { const b = await lerCorpo(req, 5 * 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

const soLocal = (req, res) => {
  if (ehLocalReq(req)) return true;
  json(res, 403, { erro: 'isso só pode ser feito no próprio computador' });
  return false;
};
function servirArquivo(res, arq, extra = {}) {
  fs.stat(arq, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arq).toLowerCase()] || 'application/octet-stream',
      'content-length': st.size, 'cache-control': 'no-store', ...extra });
    fs.createReadStream(arq).pipe(res);
  });
}
const dentro = (raiz, alvo) => { const r = path.relative(raiz, alvo); return r && !r.startsWith('..') && !path.isAbsolute(r); };


// ---- rotas --------------------------------------------------------------------
const WEB = path.join(AQUI, 'web');
async function rotear(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${PORTA}`);
  const p = url.pathname;

  if (p === '/api/saude') return json(res, 200, { ok: true, versao: VERSAO, pid: process.pid });
  if (p === '/parear') {
    const chave = rede.cfg.ativo && rede.usarCodigo(url.searchParams.get('c'), { nome: nomeDoAparelho(req.headers['user-agent']), ip: origemReq(req) });
    if (!chave) { res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<p style="font-family:sans-serif;padding:20px">Código expirado ou já usado. Gere um QR novo no computador (dev-area → Celular).</p>'); }
    emitir(null, { k: 'rede', rede: rede.publico() });
    res.writeHead(302, { 'set-cookie': `${COOKIE}=${chave}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${req.headers['x-forwarded-proto'] === 'https' || req.headers['tailscale-user-login'] ? '; Secure' : ''}`, location: '/' });
    return res.end();
  }
  if (p === '/entrar') {
    if (!ehLocalReq(req) || url.searchParams.get('t') !== TOKEN) { res.writeHead(403); return res.end('link de acesso inválido: abra pela tela do dev-area'); }
    res.writeHead(302, { 'set-cookie': `${COOKIE}=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`, location: '/' });
    return res.end();
  }
  if (!autorizado(req)) {
    if (p.startsWith('/api/')) return json(res, 401, { erro: 'sem acesso: reabra a tela pelo atalho dev-area' });
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<p style="font-family:sans-serif">Abra a tela pelo atalho do dev-area (ou peça ao Claude: "abre a tela do dev-area").</p>');
  }

  // estáticos
  if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/anexos/')) {
    const arq = path.join(WEB, p === '/' ? 'index.html' : p);
    if (!dentro(WEB, arq) && arq !== path.join(WEB, 'index.html')) { res.writeHead(404); return res.end(); }
    return servirArquivo(res, arq);
  }
  if (req.method === 'GET' && p.startsWith('/anexos/')) {
    const raiz = path.join(APP, 'anexos');
    const arq = path.join(raiz, ...p.split('/').slice(2).map(decodeURIComponent));
    if (!dentro(raiz, arq)) { res.writeHead(404); return res.end(); }
    return servirArquivo(res, arq);
  }

  if (p === '/api/eventos') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': ok\n\n');
    const aoEvento = (d) => res.write(`data: ${JSON.stringify(d)}\n\n`);
    const aoEncerrar = () => res.end();
    N.eventos.on('ev', aoEvento);
    N.eventos.on('encerrar', aoEncerrar);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); N.eventos.off('ev', aoEvento); N.eventos.off('encerrar', aoEncerrar); });
    return;
  }
  if (p === '/api/estado' && req.method === 'GET') {
    return json(res, 200, { local: ehLocalReq(req), versao: VERSAO, atualizacao: atualizador.estado(), sessoes: sessoes.lista(), terminal: sessoesTerminal(), vigias: vigias.todas(), tiposVigia: TIPOS_VIGIA, tarefas: tarefas.todas(), contas: contas.publico(), config: sessoes.config(), home: os.homedir() });
  }
  if (p === '/api/contas' && req.method === 'GET') {
    const extras = contas.publico();
    // login de cada conta (o CLI responde rodando com a pasta da conta; nada de ler credenciais)
    await Promise.all(Object.entries(extras).flatMap(([ia, lista]) => lista.map(async (x) => {
      Object.assign(x, await statusLogin(ia, contas.ambiente(ia, x.id), comando));
    })));
    return json(res, 200, { contas: await estadoContas({ forcar: url.searchParams.has('forcar') }), extras });
  }
  const mx = p.match(/^\/api\/contas\/(claude|codex)\/extra(?:\/([a-f0-9]+))?(?:\/(login|padrao))?$/);
  if (mx) {
    if (!soLocal(req, res)) return;
    try {
      const [, ia, id, acao] = mx;
      const alvo = id === '0' ? null : id; // "0" = conta principal
      if (!id && req.method === 'POST') { const b = await lerJson(req); const conta = contas.criar(ia, b.nome); abrirLogin(ia, contas.ambiente(ia, conta.id)); emitir(null, { k: 'contas' }); return json(res, 200, { conta, extras: contas.publico() }); }
      if (id && acao === 'login' && req.method === 'POST') { abrirLogin(ia, contas.ambiente(ia, alvo)); return json(res, 200, { ok: true }); }
      if (id && acao === 'padrao' && req.method === 'POST') { contas.definirPadrao(ia, alvo); emitir(null, { k: 'contas' }); return json(res, 200, { extras: contas.publico() }); }
      if (id && !acao && req.method === 'DELETE') { contas.remover(ia, id); emitir(null, { k: 'contas' }); return json(res, 200, { extras: contas.publico() }); }
    } catch (e) { return json(res, e instanceof ErroConta ? 400 : 500, { erro: e.message }); }
  }
  if (p === '/api/contas/gemini/usar-chave' && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    usarChaveNoGemini();
    return json(res, 200, { contas: await estadoContas({ forcar: true }) });
  }
  const mc = p.match(/^\/api\/contas\/(codex|gemini)\/(login|instalar)$/);
  if (mc && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    try {
      if (mc[2] === 'login') { abrirLogin(mc[1]); return json(res, 200, { ok: true }); }
      return json(res, 200, { contas: await instalarIa(mc[1]) });
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/vscode' && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    const b = await lerJson(req);
    const s = b.sessao ? sessoes.pegar(b.sessao) : null;
    const t = b.tarefa ? tarefas.pegar(b.tarefa) : null;
    const pasta = s ? s.meta.pasta : t ? (sessoes.pegar(t.escolhida || t.conversas?.[0]?.id)?.meta.pasta || t.pasta) : b.pasta;
    try { abrirNoVscode(pasta); return json(res, 200, { ok: true, pasta }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/voz' && req.method === 'GET') return json(res, 200, voz.estado());
  if (p === '/api/voz/falar' && req.method === 'POST') {
    try {
      const wav = await voz.falar((await lerJson(req)).texto);
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' });
      return res.end(wav);
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/projetos' && req.method === 'GET') return json(res, 200, await projetos.listar({ forcar: url.searchParams.has('forcar') }));
  if (p === '/api/projetos/novo' && req.method === 'GET') {
    const wf = sessoes.config().workfolder || workfolderPadrao();
    const nome = url.searchParams.get('nome') || '';
    return json(res, 200, { workfolder: wf, problema: nome ? problemaNoNome(nome, { workfolder: wf, dados: DADOS() }) : null });
  }
  if (p === '/api/projetos/novo' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    const b = await lerJson(req);
    try {
      const r = await criarProjeto({ nome: b.nome, descricao: String(b.descricao || '').slice(0, 300), visibilidade: b.visibilidade || 'privado',
        workfolder: sessoes.config().workfolder || workfolderPadrao(), dados: DADOS(), modelos: path.join(PLUGIN, 'templates'),
        progresso: (texto) => emitir(null, { k: 'projeto-novo', texto }) });
      return json(res, 200, r);
    } catch (e) { return json(res, e instanceof ErroProjeto ? 400 : 500, { erro: e.message }); }
  }
  if (p === '/api/projetos/clonar' && req.method === 'POST') {
    try { return json(res, 200, await projetos.clonar((await lerJson(req)).repo)); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/pastas') return json(res, 200, { pastas: sugerirPastas(url.searchParams.get('q') || '') });
  if (p === '/api/sessoes' && req.method === 'POST') {
    const b = await lerJson(req);
    const s = await sessoes.criar({ pasta: b.pasta?.replace(/^~/, os.homedir()), modelo: b.modelo, modo: b.modo, retomar: b.retomar, titulo: b.titulo, worktree: !!b.worktree, effort: b.effort, ia: b.ia || undefined });
    return json(res, 200, { sessao: s.publica() });
  }
  if (p === '/api/contexto') return json(res, 200, await contexto(url.searchParams.get('pasta')));
  if (p === '/api/config' && req.method === 'GET') return json(res, 200, { config: sessoes.config() });
  if (p === '/api/config' && req.method === 'PATCH') { const c = sessoes.salvarConfig(await lerJson(req)); emitir(null, { k: 'config', config: c }); return json(res, 200, { config: c }); }
  if (p === '/api/busca') return json(res, 200, { resultados: sessoes.buscar(url.searchParams.get('q') || '') });
  if (p === '/api/tarefas' && req.method === 'GET') return json(res, 200, { tarefas: tarefas.todas() });
  if (p === '/api/tarefas' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, { tarefa: tarefas.criar({ ...b, pasta: b.pasta && path.resolve(b.pasta.replace(/^~/, os.homedir())) }) }); }
  if (p === '/api/issues') return json(res, 200, await N.issues(url.searchParams));
  const mt = p.match(/^\/api\/tarefas\/([a-f0-9]+)(?:\/([a-z]+))?$/);
  if (mt) {
    const tf = tarefas.pegar(mt[1]);
    if (!mt[2] && req.method === 'PATCH') return json(res, 200, { tarefa: tarefas.mudar(tf.id, await lerJson(req)) });
    if (!mt[2] && req.method === 'DELETE') { tarefas.apagar(tf.id); return json(res, 200, { ok: true }); }
    if (mt[2] === 'iniciar' && req.method === 'POST') return json(res, 200, { tarefa: await iniciarTarefa(tf, await lerJson(req)) });
    if (mt[2] === 'escolher' && req.method === 'POST') return json(res, 200, await escolherVersao(tf, (await lerJson(req)).conversa));
  }
  if (p === '/api/limites' && req.method === 'GET') return json(res, 200, await montarLimites(url.searchParams.has('forcar')));
  if (p === '/api/uso') return json(res, 200, { uso: await sessoes.uso({ forcar: url.searchParams.has('forcar') }) });
  if (p === '/api/vigias' && req.method === 'GET') return json(res, 200, { vigias: vigias.todas(), tipos: TIPOS_VIGIA });
  if (p === '/api/vigias' && req.method === 'POST') {
    const b = await lerJson(req);
    if (b.conversa && !b.pasta) b.pasta = sessoes.pegar(b.conversa)?.meta.pasta;
    if (b.pasta) b.pasta = path.resolve(b.pasta.replace(/^~/, os.homedir()));
    const v = await vigias.criar(b);
    anotarVigia(v, 'criado');
    return json(res, 200, { vigia: v });
  }
  const mv = p.match(/^\/api\/vigias\/([a-f0-9]+)(?:\/([a-z]+))?$/);
  if (mv) {
    const [, id, acao] = mv;
    if (!acao && req.method === 'DELETE') { vigias.cancelar(id); return json(res, 200, { ok: true }); }
    if (acao === 'pausar') { vigias.pausar(id, true); return json(res, 200, { ok: true }); }
    if (acao === 'retomar') { vigias.pausar(id, false); return json(res, 200, { ok: true }); }
    if (acao === 'checar') return json(res, 200, { vigia: await vigias.checarAgora(id) });
  }
  if (p === '/api/rede' && req.method === 'GET') { if (!soLocal(req, res)) return; return json(res, 200, { rede: rede.publico(), escutando: [...servidoresRede.keys()], tailscale: await estadoTailscale(PORTA) }); }
  if (p === '/api/rede/tailscale/instalar' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try { instalarTailscale(); return json(res, 200, { tailscale: await estadoTailscale(PORTA) }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede/tailscale/login' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try {
      const { url } = await loginTailscale();
      if (url) abrirNoNavegador(url);
      return json(res, 200, { url, tailscale: await estadoTailscale(PORTA) });
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede/tailscale' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try { return json(res, 200, { tailscale: await ligarServeTailscale(PORTA, (await lerJson(req)).ligar !== false) }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    const b = await lerJson(req);
    rede.ativar(b.ativo);
    if (rede.cfg.ativo) await ligarRede(); else desligarRede();
    emitir(null, { k: 'rede', rede: rede.publico() });
    return json(res, 200, { rede: rede.publico(), escutando: [...servidoresRede.keys()] });
  }
  if (p === '/api/rede/parear' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    if (!rede.cfg.ativo) return json(res, 400, { erro: 'ligue o acesso pelo celular primeiro' });
    const b = await lerJson(req);
    let base;
    if (b.tailscale) {
      const ts = await estadoTailscale(PORTA);
      if (!ts.url) return json(res, 400, { erro: 'ligue o HTTPS do Tailscale primeiro' });
      base = ts.url;
    }
    return json(res, 200, await rede.parear(PORTA, b.ip, base));
  }
  const mr = p.match(/^\/api\/rede\/aparelhos\/([a-f0-9]+)$/);
  if (mr && req.method === 'DELETE') {
    if (!soLocal(req, res)) return;
    rede.revogar(mr[1]);
    emitir(null, { k: 'rede', rede: rede.publico() });
    return json(res, 200, { ok: true });
  }
  if (p === '/api/desligar' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    json(res, 200, { ok: true });
    encerrarServidor();
    return;
  }
  if (p === '/api/atualizar') {
    if (req.method === 'GET') return json(res, 200, { atualizacao: await atualizador.verificar({ forcar: url.searchParams.has('verificar') }) });
    if (!soLocal(req, res)) return;
    try {
      if (req.method === 'POST') {
        const b = await lerJson(req);
        return json(res, 200, { atualizacao: atualizador.iniciar({ quandoLivre: !!b.quandoLivre, conversa: b.conversa && sessoes.pegar(b.conversa) ? b.conversa : null, forcar: !!b.forcar }) });
      }
      if (req.method === 'DELETE') return json(res, 200, { atualizacao: atualizador.cancelar() });
    } catch (e) {
      if (e instanceof ErroAtualizacao) return json(res, e.status, { erro: e.message, ocupadas: e.ocupadas });
      throw e;
    }
  }

  const m = p.match(/^\/api\/sessoes\/([a-f0-9]+)(?:\/([a-z]+))?(?:\/([^/]+))?$/);
  if (m) {
    const s = sessoes.pegar(m[1]);
    if (!s) return json(res, 404, { erro: 'sessão não encontrada' });
    const acao = m[2];
    if (!acao && req.method === 'GET') return json(res, 200, { sessao: s.publica(), eventos: s.eventos(), pendentes: [...s.pendentes.keys()] });
    if (!acao && req.method === 'DELETE') { previews.parar(s.meta.id); s.apagar(); return json(res, 200, { ok: true }); }
    if (!acao && req.method === 'PATCH') { await s.configurar(await lerJson(req)); return json(res, 200, { sessao: s.publica() }); }
    if (acao === 'anexos' && req.method === 'POST') return json(res, 200, { anexo: await salvarAnexo(s, { nome: decodeURIComponent(String(req.headers['x-nome'] || 'arquivo')), tipo: String(req.headers['content-type'] || 'application/octet-stream').split(';')[0], dados: await lerCorpo(req) }) });
    if (acao === 'mensagens' && req.method === 'POST') {
      const b = await lerJson(req);
      const { conteudo, anexos } = montarConteudo(s, b.texto, b.anexos);
      if (b.voz) s.notaPendente = [s.notaPendente, NOTA_VOZ].filter(Boolean).join('\n\n');
      s.enviar({ texto: b.texto, conteudo, anexos });
      return json(res, 200, { ok: true });
    }
    if (acao === 'responder' && req.method === 'POST') { s.responder(decodeURIComponent(m[3]), await lerJson(req)); return json(res, 200, { ok: true }); }
    if (acao === 'parar' && req.method === 'POST') { await s.parar(); return json(res, 200, { ok: true }); }
    if (acao === 'contexto' && req.method === 'GET') return json(res, 200, { contexto: await s.atualizarContexto() });
    if (acao === 'diff' && req.method === 'GET') return json(res, 200, { diff: await s.diff() });
    if (acao === 'descartar' && req.method === 'POST') { await s.descartar((await lerJson(req)).caminho); return json(res, 200, { diff: await s.diff() }); }
    if (acao === 'voltar' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, { resultado: await s.voltar(decodeURIComponent(m[3] || ''), { simular: !!b.simular }) }); }
    if (acao === 'worktree' && req.method === 'DELETE') { previews.parar(s.meta.id); return json(res, 200, await s.removerWorktree()); }
    if (acao === 'preview' && req.method === 'GET') {
      const raiz = (await raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
      return json(res, 200, { preview: previews.estado(s.meta.id), salvo: previews.comandoSalvo(raiz), sugerido: sugerirComando(s.meta.pasta) });
    }
    if (acao === 'preview' && req.method === 'POST') {
      const b = await lerJson(req);
      const raiz = (await raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
      const comando = String(b.comando || previews.comandoSalvo(raiz) || sugerirComando(s.meta.pasta) || '').trim();
      const est = await previews.iniciar(s.meta.id, { pasta: s.meta.pasta, comando });
      previews.salvarComando(raiz, comando);
      s.notaPendente = `(Nota da tela: o preview desta conversa está rodando em ${est.url} (comando: ${comando}). Use essa URL para testar no navegador.)`;
      s.registrar({ k: 'aviso', texto: `▶ Preview subindo em ${est.url} (${comando.replaceAll('{porta}', String(est.porta))})` });
      return json(res, 200, { preview: est });
    }
    if (acao === 'preview' && req.method === 'DELETE') { previews.parar(s.meta.id); return json(res, 200, { ok: true }); }
    if (acao === 'compactar' && req.method === 'POST') { s.compactar('manual, pela tela'); return json(res, 200, { ok: true }); }
    if (acao === 'limite' && req.method === 'POST') {
      const b = await lerJson(req);
      if (s.meta.status !== 'limite') return json(res, 400, { erro: 'a conversa não está esperando o limite' });
      if (b.acao === 'agora') s.retomarAposLimite();
      else if (b.acao === 'cancelar') s.cancelarRetomada();
      else return json(res, 400, { erro: 'acao: agora ou cancelar' });
      return json(res, 200, { sessao: s.publica() });
    }
    if (acao === 'automerge' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, await autoMerge(s, b.metodo || 'merge')); }
  }
  return json(res, 404, { erro: 'rota não encontrada' });
}

function atender(req, res) {
  // Portão: fora do próprio PC, só com o acesso pela rede ligado e de IP privado.
  const de = origemReq(req);
  // repasse do tailscale serve: só com o acesso remoto ligado (a rede do Tailscale é só sua)
  const repasse = de === 'proxy' || (ehLocal(req.socket.remoteAddress) && !ehLocal(de));
  if (!ehLocal(de) && (!rede.cfg.ativo || !(repasse || ehPrivado(de)))) { res.writeHead(403); return res.end(); }
  rotear(req, res).catch((e) => {
    const status = N.statusDoErro(e);
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { erro: e.message });
    else res.end();
  });
}
const servidor = http.createServer(atender);
N.registrarServidor(servidor);
if (rede.cfg.ativo) ligarRede();

// Na troca de versão o antigo ainda pode estar soltando a porta: tenta de novo por alguns segundos.
escutar(servidor, PORTA, '127.0.0.1').then(() => {
  console.log(`dev-area tela ${VERSAO} em http://127.0.0.1:${PORTA} (pid ${process.pid})`);
  servidor.on('error', (e) => console.error(e.message));
  // veio de uma atualização? avisa a conversa que pediu e deixa o Claude confirmar que voltou na versão nova
  const p = atualizador.lerPendente();
  const s = p?.conversa && sessoes.pegar(p.conversa);
  if (s && p.ok) {
    const nota = `(Nota da tela: o dev-area foi atualizado de ${p.de} para ${p.para} e a tela reiniciou. Confirme em uma linha que voltou na versão ${p.para} e, se havia algo em andamento antes da atualização, continue.)`;
    s.enviar({ texto: `${p.de} → ${p.para}: a tela reiniciou e esta conversa continua daqui.`, conteudo: [{ type: 'text', text: nota }], origem: 'atualizacao' });
  } else if (s) s.registrar({ k: 'aviso', nivel: 'erro', texto: atualizador.estado().erro });
  atualizador.agendarVerificacao();
}).catch((e) => { console.error(e.message); process.exit(1); });
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => { sessoes.encerrarTodas(); vigias.encerrar(); previews.pararTodos(); process.exit(0); });
