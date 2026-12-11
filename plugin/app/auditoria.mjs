// Trilha de auditoria: tudo o que a Taylor (e as conversas, agentes e vigias da tela) faz, com quando, o quê,
// o que disparou e como terminou. Serve para conferir o que ela fez sozinha antes de dar mais autonomia.
// Só acrescenta (nunca edita): um JSONL por dia em ~/.dev-area/app/auditoria/AAAA-MM-DD.jsonl, guardado por 90 dias.
// Nada aqui pode derrubar uma ação: toda falha de disco é engolida.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { saiDoComputador } from './orquestrador.mjs';

const DIA = 24 * 3600 * 1000;
export const DIAS_PADRAO = 90;

// Categorias (a tela usa os mesmos ids nos filtros).
export const CATEGORIAS = {
  comando: 'Comandos', arquivo: 'Arquivos', navegador: 'Navegador', web: 'Web', pc: 'Controle do PC', agente: 'Agentes',
  vigia: 'Vigias', push: 'Notificações', sessao: 'Conversa', mcp: 'Integrações', leitura: 'Leituras', outro: 'Outros',
};
// O que disparou a ação. 'voce' = uma mensagem sua; o resto ela começou sem você pedir.
export const GATILHOS = {
  voce: 'Você pediu', vigia: 'Vigia', agente: 'Agente', principal: 'Taylor delegou', limite: 'Retomada após o limite',
  atualizacao: 'Após atualizar', voz: 'Voz (Olá Taylor)', sistema: 'Automático',
};
export const RESULTADOS = ['ok', 'erro', 'negado', 'interrompido', 'info'];

const corta = (s, n) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// ---- segredos ---------------------------------------------------------------------------------
// O log fica no disco e aparece no celular: chaves e senhas que passem num comando ou numa saída viram [segredo].
const SEGREDOS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[chave privada]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '[segredo]'],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g, '[segredo]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[segredo]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[segredo]'],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, '[segredo]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[segredo]'],
  [/(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[segredo]'],
  [/(\b(?:password|passwd|pwd|senha|secret|token|api[_-]?key|apikey|access[_-]?key|client[_-]?secret|auth)\b["']?\s*[:=]\s*["']?)[^\s"'&;,]{4,}/gi, '$1[segredo]'],
  [/(https?:\/\/[^\s:/@]+:)[^\s@/]+@/g, '$1[segredo]@'],
];
export function redigir(texto) {
  let t = String(texto ?? '');
  for (const [re, troca] of SEGREDOS) t = t.replace(re, troca);
  return t;
}

// ---- classificação das ferramentas ------------------------------------------------------------
const LEITURAS = new Set(['Read', 'Grep', 'Glob', 'LS', 'ToolSearch', 'TodoWrite', 'Skill', 'BashOutput', 'TaskOutput', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'NotebookRead']);
const DESTRUTIVO = /\brm\s+-[a-z]*(?:rf|fr)\b|\bgit\s+reset\s+--hard\b|\bgit\s+push\b[^\n;&|]*\s(?:--force(?:-with-lease)?|-f)\b|\bgit\s+clean\s+-[a-z]*f|\bgit\s+branch\s+-D\b|\bRemove-Item\b[^\n;]*-Recurse|\bdrop\s+(?:table|database)\b|\bmkfs\b|\bformat\s+[a-z]:/i;
const NAVEGADOR_AGE = new Set(['form_input', 'file_upload', 'javascript_tool']);

// -> { cat, sensivel?, rotina? }  (rotina = leitura de baixo risco; a tela esconde por padrão)
export function classificarFerramenta(nome, detalhe = '') {
  const n = String(nome || '');
  if (n === 'Bash' || n === 'PowerShell') {
    const cmd = String(detalhe || '');
    const motivo = n === 'Bash' ? saiDoComputador('Bash', { command: cmd }) : null;
    return { cat: 'comando', sensivel: motivo || (DESTRUTIVO.test(cmd) ? 'apaga ou reescreve' : undefined) };
  }
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(n)) return { cat: 'arquivo' };
  if (n === 'WebFetch' || n === 'WebSearch') return { cat: 'web', rotina: true };
  if (n === 'Agent' || n === 'Task') return { cat: 'agente' };
  if (LEITURAS.has(n)) return { cat: 'leitura', rotina: true };
  if (n.startsWith('mcp__claude-in-chrome__')) {
    const f = n.slice('mcp__claude-in-chrome__'.length);
    const age = NAVEGADOR_AGE.has(f) || (f === 'computer' && /\b(left_click|right_click|double_click|type|key|scroll|left_click_drag)\b/.test(String(detalhe || '')));
    return { cat: 'navegador', ...(age ? { sensivel: 'agiu numa página' } : { rotina: !['navigate', 'tabs_create_mcp'].includes(f) }) };
  }
  if (n.startsWith('mcp__dev-area-tela__')) {
    const f = n.slice('mcp__dev-area-tela__'.length);
    if (f.startsWith('pc_')) return { cat: 'pc', ...(['pc_janelas', 'pc_arvore', 'pc_print'].includes(f) ? { rotina: true } : { sensivel: 'mexeu no computador' }) };
    if (f.startsWith('vigia_')) return { cat: 'vigia', ...(f === 'vigia_listar' ? { rotina: true } : {}) };
    if (f.startsWith('agente_') || f.startsWith('subagente_')) return { cat: 'agente', ...(/_(listar|detalhes)$/.test(f) ? { rotina: true } : {}) };
    return { cat: 'mcp' };
  }
  if (n.startsWith('mcp__')) return { cat: 'mcp' };
  return { cat: 'outro' };
}

// "sozinha": começou sem mensagem sua ou rodou sem pedir sua permissão
export function ehSozinha(item) {
  if (item.gatilho && item.gatilho !== 'voce') return true;
  return item.permissao === 'automatica' || item.permissao === 'taylor';
}

const dataLocal = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const RE_ARQ = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export class Auditoria {
  // emitir(item) -> void (tempo real para a tela); dias: quanto guardar
  constructor({ dir, emitir, dias = Number(process.env.DEV_AREA_AUDITORIA_DIAS) || DIAS_PADRAO, agora = Date.now } = {}) {
    this.dir = dir;
    this.emitir = emitir || (() => {});
    this.dias = Math.max(1, dias);
    this.agora = agora;
    this.conversas = new Map(); // estado do observador por conversa
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* sem disco: só não grava */ }
    this.limpar();
    this.timer = setInterval(() => this.limpar(), 12 * 3600 * 1000);
    this.timer.unref?.();
  }

  // Grava um item. Campos: cat, acao, resumo, detalhe, resultado, gatilho, permissao, ator {tipo,id,nome,pai}, conversa,
  // pasta, ferramenta, dur, sensivel, rotina, vigia {id,titulo}, extra, t. Devolve o item gravado (ou null).
  registrar(dados) {
    try {
      const item = {
        id: crypto.randomBytes(6).toString('hex'),
        t: Number(dados.t) || this.agora(),
        cat: CATEGORIAS[dados.cat] ? dados.cat : 'outro',
        acao: corta(redigir(dados.acao || ''), 80),
        resumo: corta(redigir(dados.resumo || ''), 400),
        resultado: RESULTADOS.includes(dados.resultado) ? dados.resultado : 'info',
        gatilho: GATILHOS[dados.gatilho] ? dados.gatilho : 'sistema',
      };
      if (dados.detalhe) item.detalhe = corta(redigir(dados.detalhe), 1500);
      if (dados.saida) item.saida = corta(redigir(dados.saida), 400);
      if (dados.permissao) item.permissao = dados.permissao;
      if (dados.ator) item.ator = { tipo: dados.ator.tipo, ...(dados.ator.id ? { id: dados.ator.id } : {}), nome: corta(dados.ator.nome || '', 80), ...(dados.ator.pai ? { pai: dados.ator.pai } : {}) };
      for (const k of ['pasta', 'ferramenta', 'sensivel', 'extra']) if (dados[k]) item[k] = corta(redigir(dados[k]), 300);
      if (Number(dados.dur) >= 0 && dados.dur != null) item.dur = Math.round(Number(dados.dur));
      if (dados.rotina) item.rotina = true;
      if (dados.sub) item.sub = true;
      if (dados.vigia) item.vigia = { id: dados.vigia.id, titulo: corta(dados.vigia.titulo || '', 80) };
      if (Number(dados.custo) > 0) item.custo = Math.round(Number(dados.custo) * 10000) / 10000;
      item.sozinha = ehSozinha(item);
      fs.appendFileSync(path.join(this.dir, `${dataLocal(item.t)}.jsonl`), `${JSON.stringify(item)}\n`);
      this.emitir(item);
      return item;
    } catch {
      return null;
    }
  }

  arquivos() {
    try { return fs.readdirSync(this.dir).filter((f) => RE_ARQ.test(f)).sort().reverse(); } catch { return []; }
  }

  lerArquivo(nome) {
    try {
      return fs.readFileSync(path.join(this.dir, nome), 'utf8').split('\n').filter(Boolean).map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
    } catch { return []; }
  }

  // Filtros: modo ('sozinha' | 'propria' | 'tudo'), cats (lista), gatilho, resultado, conversa, q, leituras (inclui rotina),
  // desde (ms), antes (cursor "t:id"), limite. Mais novo primeiro.
  listar({ modo = 'tudo', cats, gatilho, resultado, conversa, q, leituras = false, desde, antes, limite = 100 } = {}) {
    const max = Math.max(1, Math.min(500, Number(limite) || 100));
    const listaCats = (Array.isArray(cats) ? cats : String(cats || '').split(',')).filter((c) => CATEGORIAS[c]);
    const [antesT, antesId] = antes ? String(antes).split(':') : [];
    const tAntes = Number(antesT) || Infinity;
    const tDesde = Number(desde) || 0;
    const busca = normalizar(q).trim();
    const passa = (x) => {
      if (x.t > tAntes || (x.t === tAntes && !(antesId && x.id < antesId))) return false;
      if (x.t < tDesde) return false;
      if (!leituras && x.rotina) return false;
      if (modo === 'sozinha' && !x.sozinha) return false;
      if (modo === 'propria' && (x.gatilho || 'voce') === 'voce') return false;
      if (listaCats.length && !listaCats.includes(x.cat)) return false;
      if (gatilho && x.gatilho !== gatilho) return false;
      if (resultado && x.resultado !== resultado) return false;
      if (conversa && x.ator?.id !== conversa && x.ator?.pai !== conversa) return false;
      if (busca && !normalizar([x.acao, x.resumo, x.detalhe, x.saida, x.ator?.nome, x.vigia?.titulo, x.pasta].join(' ')).includes(busca)) return false;
      return true;
    };
    const diaDesde = tDesde ? dataLocal(tDesde) : '';
    const diaAntes = Number.isFinite(tAntes) ? dataLocal(tAntes) : '9999';
    const achados = [];
    for (const arq of this.arquivos()) {
      const dia = arq.slice(0, 10);
      if (dia > diaAntes) continue;
      if (diaDesde && dia < diaDesde) break;
      const itens = this.lerArquivo(arq).filter(passa).sort((a, b) => b.t - a.t || (b.id < a.id ? -1 : 1));
      achados.push(...itens);
      if (achados.length > max) break;
    }
    const itens = achados.slice(0, max);
    const ultimo = itens[itens.length - 1];
    return { itens, mais: achados.length > max, cursor: achados.length > max && ultimo ? `${ultimo.t}:${ultimo.id}` : null };
  }

  // Números das últimas `horas` (para o topo da tela e o painel da Taylor).
  resumo({ horas = 24 } = {}) {
    const desde = this.agora() - horas * 3600 * 1000;
    const r = { horas, total: 0, sozinha: 0, propria: 0, erros: 0, negadas: 0, sensiveis: 0, porCat: {}, ultima: null };
    const diaDesde = dataLocal(desde);
    for (const arq of this.arquivos()) {
      if (arq.slice(0, 10) < diaDesde) break;
      for (const x of this.lerArquivo(arq)) {
        if (x.t < desde || x.rotina) continue;
        r.total++;
        if (x.sozinha) r.sozinha++;
        if (x.gatilho && x.gatilho !== 'voce') r.propria++;
        if (x.resultado === 'erro') r.erros++;
        if (x.resultado === 'negado') r.negadas++;
        if (x.sensivel) r.sensiveis++;
        r.porCat[x.cat] = (r.porCat[x.cat] || 0) + 1;
        if (!r.ultima || x.t > r.ultima) r.ultima = x.t;
      }
    }
    return r;
  }

  limpar() {
    const limite = dataLocal(this.agora() - this.dias * DIA);
    for (const arq of this.arquivos()) {
      if (arq.slice(0, 10) >= limite) continue;
      try { fs.unlinkSync(path.join(this.dir, arq)); } catch { /* fica para a próxima */ }
    }
  }

  encerrar() {
    clearInterval(this.timer);
    for (const c of this.conversas.values()) this.fecharAbertas(c, 'a tela foi desligada');
  }

  // ---- observador das conversas ----------------------------------------------------------------
  // Recebe cada evento que uma conversa grava (Sessao.registrar) e transforma em itens: uma linha por ferramenta
  // (com permissão e resultado), mensagens que chegaram sem você, retomadas e compactações automáticas.
  observar(s, ev) {
    try { this.observarSemErro(s, ev); } catch { /* o log nunca derruba a conversa */ }
  }

  estadoDe(s) {
    let c = this.conversas.get(s.meta.id);
    if (!c) {
      c = { gatilho: null, abertas: new Map(), decisoes: new Map() };
      this.conversas.set(s.meta.id, c);
    }
    if (!c.gatilho) {
      // conversa que já existia antes do servidor subir: vale a última mensagem que ela recebeu
      let ult = null;
      try { ult = [...(s.eventos?.() || [])].reverse().find((e) => e.k === 'user'); } catch { /* sem histórico */ }
      c.gatilho = ult?.origem || 'voce';
    }
    return c;
  }

  ator(s) {
    const m = s.meta || {};
    const nome = String(m.titulo || path.basename(m.pasta || '') || 'conversa').replace(/^🤖\s*/u, '');
    if (m.pai) return { tipo: 'agente', id: m.id, nome, pai: m.pai };
    if (m.principal) return { tipo: 'taylor', id: m.id, nome: 'Taylor' };
    return { tipo: 'conversa', id: m.id, nome };
  }

  observarSemErro(s, ev) {
    if (!s?.meta?.id || !ev?.k) return;
    const c = this.estadoDe(s);
    const base = () => ({ t: ev.t, ator: this.ator(s), pasta: s.meta.pasta, gatilho: c.gatilho });
    switch (ev.k) {
      case 'user': {
        c.gatilho = ev.origem || 'voce';
        if (!ev.origem) return;
        const rotulos = { vigia: 'Acordou com um vigia', agente: 'Recebeu mensagem de um agente', principal: 'Recebeu tarefa da Taylor',
          limite: 'Retomou sozinha após o limite', atualizacao: 'Continuou após uma atualização' };
        this.registrar({ ...base(), cat: 'sessao', acao: rotulos[ev.origem] || 'Recebeu mensagem automática', resumo: String(ev.texto || '').split('\n').find((l) => l.trim()) || '',
          detalhe: ev.texto, resultado: 'info', rotina: ev.origem === 'agente' || ev.origem === 'principal' });
        return;
      }
      case 'ferramenta': {
        if (ev.tipo === 'oculta' || !ev.id) return;
        c.abertas.set(ev.id, { t: ev.t || this.agora(), nome: ev.nome, rotulo: ev.rotulo, resumo: ev.resumo, detalhe: ev.detalhe, sub: !!ev.pai,
          gatilho: c.gatilho, ator: this.ator(s), pasta: s.meta.pasta });
        return;
      }
      case 'permissao':
        if (ev.id) c.decisoes.set(ev.id, { pediu: true });
        return;
      case 'resposta':
        if (ev.id && ev.decisao) c.decisoes.set(ev.id, { pediu: true, decisao: ev.decisao, por: ev.por });
        return;
      case 'resultado': {
        const a = c.abertas.get(ev.id);
        if (!a) return;
        c.abertas.delete(ev.id);
        const d = c.decisoes.get(ev.id);
        c.decisoes.delete(ev.id);
        this.registrarFerramenta(a, { erro: ev.erro, saida: ev.resumo, decisao: d, fim: ev.t });
        return;
      }
      case 'fim':
        // o turno acabou (resposta, erro, limite ou parada) com ferramenta sem resultado: ela não terminou.
        // Ferramenta de subagente em segundo plano pode chegar depois do fim do turno: só fecha se já for velha.
        this.fecharAbertas(c, ev.erro || 'o turno acabou antes do resultado', (a) => !a.sub || this.agora() - a.t > 3600_000);
        for (const id of c.decisoes.keys()) if (!c.abertas.has(id)) c.decisoes.delete(id);
        return;
      case 'aviso': {
        const txt = String(ev.texto || '');
        if (/^⏳/u.test(txt)) this.registrar({ ...base(), gatilho: 'sistema', cat: 'sessao', acao: 'Parou no limite da assinatura', resumo: txt.replace(/^⏳\s*/u, ''), resultado: 'info' });
        else if (/^🗜/u.test(txt) && /automático/.test(txt)) this.registrar({ ...base(), gatilho: 'sistema', cat: 'sessao', acao: 'Compactou a conversa sozinha', resumo: txt.replace(/^🗜\s*/u, ''), resultado: 'ok', rotina: true });
        else if (ev.nivel === 'erro' && /^O Claude parou com erro/.test(txt)) this.registrar({ ...base(), cat: 'sessao', acao: 'Parou com erro', resumo: txt, resultado: 'erro' });
        return;
      }
      default:
    }
  }

  registrarFerramenta(a, { erro, saida, decisao, fim, interrompida }) {
    const classe = classificarFerramenta(a.nome, a.detalhe);
    let permissao = 'automatica';
    if (decisao?.decisao === 'negar') permissao = decisao.por === 'parada' ? 'interrompida' : decisao.por === 'taylor' ? 'negada-taylor' : 'negada';
    else if (decisao?.decisao === 'sempre') permissao = 'sempre';
    else if (decisao?.decisao) permissao = decisao.por === 'taylor' ? 'taylor' : 'aprovada';
    const resultado = interrompida || decisao?.por === 'parada' ? 'interrompido' : permissao.startsWith('negada') ? 'negado' : erro ? 'erro' : 'ok';
    this.registrar({
      ator: a.ator, pasta: a.pasta, gatilho: a.gatilho, t: a.t, dur: Math.max(0, (fim || this.agora()) - a.t),
      cat: classe.cat, sensivel: classe.sensivel, rotina: classe.rotina, sub: a.sub,
      ferramenta: a.nome, acao: a.rotulo || a.nome, resumo: a.resumo, detalhe: a.detalhe, saida, resultado, permissao,
    });
  }

  fecharAbertas(c, motivo, quais = () => true) {
    if (!c?.abertas?.size) return;
    for (const [tid, a] of [...c.abertas]) {
      if (!quais(a)) continue;
      this.registrarFerramenta(a, { saida: motivo, decisao: c.decisoes.get(tid), interrompida: true });
      c.abertas.delete(tid);
      c.decisoes.delete(tid);
    }
  }
}
