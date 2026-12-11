'use client';
// Estado global da tela: carrega /api/estado, acompanha /api/eventos (SSE, reconecta sozinho) e aplica cada ev.k
// como a seção 'tempo real' de web/app.js.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import { horaCurta } from './formatacao';
import { ehOverlay } from './modo-overlay';

import { normalizarTema, type Tema } from './tema';
export { TEMAS, type Tema } from './tema';
export type NomeModal = 'vigia' | 'tarefa' | 'issues' | 'projeto' | 'contas' | 'limites' | 'celular' | 'paleta';
export type Estado = {
  carregado: boolean; local: boolean; versao: string; atualizacao: any; home: string; config: any;
  sessoes: Record<string, any>; terminal: any[]; vigias: any[]; tiposVigia: any; tarefas: any[]; contas: any;
  eventos: Record<string, any[]>; pendentes: Record<string, string[]>;
  ui: { modal: NomeModal | null; modalArgs?: any; tema: Tema; temaPronto: boolean; toasts: { id: number; texto: string }[] };
  // extras do tempo real (além do contrato mínimo)
  conectado: boolean;
  delta: Record<string, string>;
  previews: Record<string, any>;
  uso: any; avisoUso: any; limite: any; limites: any; rede: any; progressoProjeto: string;
}
export type Acoes = {
  recarregar(): Promise<void>; carregarSessao(id: string): Promise<void>;
  abrirModal(nome: NomeModal, args?: any): void; fecharModal(): void;
  toast(texto: string, ms?: number): void; mudarTema(t: Tema): void;
  // tema só desta aba (deep link /taylor): não grava no localStorage, então não muda o tema salvo deste navegador
  temaDaAba(t: Tema): void;
}

const inicial: Estado = {
  carregado: false, local: true, versao: '', atualizacao: null, home: '', config: { compactarEm: 75 },
  sessoes: {}, terminal: [], vigias: [], tiposVigia: {}, tarefas: [], contas: {},
  eventos: {}, pendentes: {},
  ui: { modal: null, modalArgs: undefined, tema: 'classico', temaPronto: false, toasts: [] },
  conectado: false, delta: {}, previews: {}, uso: null, avisoUso: null, limite: null, limites: null, rede: null, progressoProjeto: '',
};

const TEMA_ABA = 'devarea-tema-aba';
const CtxEstado = createContext<Estado>(inicial);
const CtxAcoes = createContext<Acoes | null>(null);

const conversaAtual = () => (typeof window === 'undefined' ? undefined : window.location.pathname.match(/^\/conversa\/([^/]+)/)?.[1]);
const podeNotificar = () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted';

export function ProvedorEstado({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>(inicial);
  const ref = useRef(estado);
  ref.current = estado;
  const idToast = useRef(0);
  const timers = useRef<Record<string, any>>({});

  const mudar = useCallback((f: (e: Estado) => Estado) => setEstado((e) => f(e)), []);

  const toast = useCallback((texto: string, ms = 2600) => {
    const id = ++idToast.current;
    setEstado((e) => ({ ...e, ui: { ...e.ui, toasts: [...e.ui.toasts, { id, texto }] } }));
    setTimeout(() => setEstado((e) => ({ ...e, ui: { ...e.ui, toasts: e.ui.toasts.filter((t) => t.id !== id) } })), ms);
  }, []);

  const aplicarEstado = useCallback((j: any) => {
    mudar((e) => ({
      ...e,
      carregado: true, local: j.local !== false, versao: j.versao ?? e.versao, atualizacao: j.atualizacao ?? null, home: j.home ?? e.home,
      config: j.config || { compactarEm: 75 },
      sessoes: Object.fromEntries((j.sessoes || []).map((s: any) => [s.id, s])),
      terminal: j.terminal || [], vigias: j.vigias || [], tiposVigia: j.tiposVigia || {}, tarefas: j.tarefas || [], contas: j.contas || {},
    }));
  }, [mudar]);

  const recarregar = useCallback(async () => { aplicarEstado(await api('GET', '/api/estado')); }, [aplicarEstado]);

  const carregarSessao = useCallback(async (id: string) => {
    const j = await api('GET', `/api/sessoes/${id}`);
    mudar((e) => ({
      ...e,
      sessoes: { ...e.sessoes, [id]: j.sessao },
      eventos: { ...e.eventos, [id]: j.eventos || [] },
      pendentes: { ...e.pendentes, [id]: j.pendentes || [] },
      delta: { ...e.delta, [id]: '' },
    }));
  }, [mudar]);

  const abrirModal = useCallback((nome: NomeModal, args?: any) => mudar((e) => ({ ...e, ui: { ...e.ui, modal: nome, modalArgs: args } })), [mudar]);
  const fecharModal = useCallback(() => mudar((e) => ({ ...e, ui: { ...e.ui, modal: null, modalArgs: undefined } })), [mudar]);
  const mudarTema = useCallback((t: Tema) => {
    document.documentElement.dataset.tema = t;
    try { localStorage.setItem('devarea-tema', t); sessionStorage.removeItem(TEMA_ABA); } catch { /* sem storage */ }
    mudar((e) => ({ ...e, ui: { ...e.ui, tema: t } }));
    toast(t === 'taylor' ? 'Tema Taylor ligado' : 'Tema clássico');
  }, [mudar, toast]);
  const temaDaAba = useCallback((t: Tema) => {
    document.documentElement.dataset.tema = t;
    try { sessionStorage.setItem(TEMA_ABA, t); } catch { /* sem storage */ }
    mudar((e) => ({ ...e, ui: { ...e.ui, tema: t, temaPronto: true } }));
  }, [mudar]);

  const aoEvento = useCallback((sid: string, ev: any) => {
    const antes = ref.current;
    switch (ev.k) {
      case 'uso': mudar((e) => ({ ...e, uso: ev.uso })); return;
      // trilha de auditoria: não entra no estado global (pode ser muito); quem mostra (Trilha, painel da Taylor) escuta o evento
      case 'auditoria': window.dispatchEvent(new CustomEvent('devarea:auditoria', { detail: ev.item })); return;
      case 'aviso-uso':
        mudar((e) => ({ ...e, avisoUso: ev }));
        toast(`${ev.titulo}: ${ev.corpo}`, 8000);
        if (podeNotificar() && document.hidden) new Notification('dev-area', { body: `${ev.titulo}: ${ev.corpo}`, tag: 'limite-5h' });
        window.dispatchEvent(new CustomEvent('devarea:aviso-uso', { detail: ev })); // a Taylor fala (Voz.tsx)
        return;
      case 'gasto': window.dispatchEvent(new CustomEvent('devarea:gasto')); return;
      case 'atualizacao': mudar((e) => ({ ...e, atualizacao: ev.atualizacao })); return;
      case 'rede': mudar((e) => ({ ...e, rede: ev.rede })); return;
      case 'limite': {
        const info = ev.info;
        const antesStatus = antes.limite?.status;
        mudar((e) => ({ ...e, limite: info }));
        if (info && ['allowed_warning', 'rejected'].includes(info.status) && antesStatus !== info.status) {
          const txt = info.status === 'rejected' ? 'Limite da assinatura atingido' : 'Perto do limite da assinatura';
          toast(txt, 6000);
          if (podeNotificar() && document.hidden) new Notification('dev-area', { body: txt, tag: 'limite' });
        }
        return;
      }
      case 'limites':
        if (ev.erro?.tipo === 'limite') toast(`${ev.ia === 'codex' ? 'Codex' : 'Gemini'} bateu o limite da conta. Veja em Limites das IAs.`, 6000);
        clearTimeout(timers.current.limites);
        timers.current.limites = setTimeout(() => {
          api('GET', '/api/limites').then((j) => mudar((e) => ({ ...e, limites: j }))).catch(() => {});
        }, 1500);
        return;
      case 'meta': {
        const meta = ev.meta;
        const anterior = antes.sessoes[meta.id];
        mudar((e) => ({ ...e, sessoes: { ...e.sessoes, [meta.id]: meta } }));
        if (anterior && anterior.status !== meta.status && ['esperando', 'pronta', 'erro', 'limite'].includes(meta.status) && podeNotificar() && (document.hidden || meta.id !== conversaAtual())) {
          const n = new Notification(meta.titulo || 'dev-area', {
            body: meta.status === 'esperando' ? 'Precisa de você (permissão ou pergunta)' : meta.status === 'erro' ? 'Parou com erro'
              : meta.status === 'limite' ? `Limite da assinatura: continua sozinha às ${horaCurta(meta.retomarEm)}`
              : meta.agentesAtivos ? `Respondeu; ${meta.agentesAtivos} agente(s) seguem rodando` : 'Terminou',
            tag: meta.id,
          });
          n.onclick = () => { window.focus(); window.location.assign(`/conversa/${meta.id}`); n.close(); };
        }
        return;
      }
      case 'cortou': // "voltar para aqui": o servidor manda os eventos que ficaram
        mudar((e) => (e.eventos[sid] ? {
          ...e, eventos: { ...e.eventos, [sid]: ev.eventos || [] }, pendentes: { ...e.pendentes, [sid]: [] }, delta: { ...e.delta, [sid]: '' },
        } : e));
        return;
      case 'apagada':
        mudar((e) => {
          const { [sid]: _s, ...sessoes } = e.sessoes;
          const { [sid]: _e, ...eventos } = e.eventos;
          const { [sid]: _p, ...pendentes } = e.pendentes;
          return { ...e, sessoes, eventos, pendentes };
        });
        return;
      case 'vigia': {
        const v = ev.vigia;
        mudar((e) => ({ ...e, vigias: ev.acao === 'cancelado' ? e.vigias.filter((x) => x.id !== v.id) : e.vigias.some((x) => x.id === v.id) ? e.vigias.map((x) => (x.id === v.id ? v : x)) : [...e.vigias, v] }));
        if (ev.acao === 'disparou') {
          toast(`🔔 ${v.titulo}`, 5000);
          if (podeNotificar() && (document.hidden || v.conversa !== conversaAtual())) {
            const n = new Notification(`🔔 ${v.titulo}`, { body: (ev.resumo || '').split('\n')[0], tag: `vigia-${v.id}` });
            n.onclick = () => { window.focus(); if (v.conversa) window.location.assign(`/conversa/${v.conversa}`); n.close(); };
          }
        }
        return;
      }
      case 'tarefa': {
        const t = ev.tarefa;
        mudar((e) => ({ ...e, tarefas: ev.acao === 'apagada' ? e.tarefas.filter((x) => x.id !== t.id) : e.tarefas.some((x) => x.id === t.id) ? e.tarefas.map((x) => (x.id === t.id ? t : x)) : [...e.tarefas, t] }));
        return;
      }
      case 'config': mudar((e) => ({ ...e, config: ev.config })); return;
      case 'contas':
        api('GET', '/api/estado').then((j) => mudar((e) => ({ ...e, contas: j.contas || {} }))).catch(() => {});
        return;
      case 'taylor':
        if (ehOverlay()) return; // a overlay do Jorel não segue o ouvinte da Taylor (nem navega para a conversa dela)
        if (ev.acao === 'despertar' && ev.sessao) window.location.assign(`/conversa/${ev.sessao}?taylor=1`);
        else window.dispatchEvent(new CustomEvent('devarea:taylor', { detail: ev }));
        return;
      case 'projeto-novo': mudar((e) => ({ ...e, progressoProjeto: ev.texto })); return;
      case 'preview': mudar((e) => ({ ...e, previews: { ...e.previews, [sid]: { ...(e.previews[sid] || {}), preview: ev.preview } } })); return;
      default: break;
    }
    if (ev.k === 'delta') { mudar((e) => ({ ...e, delta: { ...e.delta, [sid]: ev.texto } })); return; }
    // eventos de conversa: só acumula nas que já foram carregadas (carregarSessao traz o histórico)
    mudar((e) => {
      if (!e.eventos[sid]) return e;
      const limpaDelta = ev.k === 'texto' || ev.k === 'fim';
      const pend = e.pendentes[sid] || [];
      const pendentes = ev.k === 'permissao' || ev.k === 'pergunta' ? (pend.includes(ev.id) ? pend : [...pend, ev.id])
        : ev.k === 'resposta' ? pend.filter((x) => x !== ev.id) : pend;
      return {
        ...e,
        eventos: { ...e.eventos, [sid]: [...e.eventos[sid], ev] },
        pendentes: { ...e.pendentes, [sid]: pendentes },
        delta: limpaDelta ? { ...e.delta, [sid]: '' } : e.delta,
      };
    });
  }, [mudar, toast]);

  // tema salvo (o da aba, vindo do deep link /taylor, vale antes do salvo e some ao fechar a aba);
  // quem tinha 'jarvis' salvo passa a 'taylor' e quem tinha 'neon' (removido) cai no clássico, já regravado
  useEffect(() => {
    let t: string | null = null;
    try {
      const salvo = localStorage.getItem('devarea-tema');
      if (salvo && salvo !== normalizarTema(salvo)) localStorage.setItem('devarea-tema', normalizarTema(salvo));
      t = sessionStorage.getItem(TEMA_ABA) || salvo;
    } catch { /* */ }
    const tema: Tema = normalizarTema(t);
    document.documentElement.dataset.tema = tema;
    mudar((e) => ({ ...e, ui: { ...e.ui, tema, temaPronto: true } }));
  }, [mudar]);

  // carga inicial + SSE (EventSource reconecta sozinho; ao reabrir, recarrega o estado e as conversas abertas)
  useEffect(() => {
    let vivo = true;
    const carregarUso = () => api('GET', '/api/uso').then((j) => vivo && mudar((e) => ({ ...e, uso: j.uso || null }))).catch(() => {});
    const carregarLimites = () => api('GET', '/api/limites').then((j) => vivo && mudar((e) => ({ ...e, limites: j }))).catch(() => {});
    const es = new EventSource('/api/eventos');
    es.onopen = () => {
      mudar((e) => ({ ...e, conectado: true }));
      recarregar().catch(() => {});
      for (const id of Object.keys(ref.current.eventos)) carregarSessao(id).catch(() => {});
      carregarUso();
      timers.current.limitesIni = setTimeout(carregarLimites, 3000);
    };
    es.onerror = () => mudar((e) => ({ ...e, conectado: false }));
    es.onmessage = (m) => {
      try { const { sid, ev } = JSON.parse(m.data); aoEvento(sid, ev); } catch { /* mensagem inválida */ }
    };
    const sondaTerminal = setInterval(async () => {
      try {
        const j = await api('GET', '/api/estado');
        mudar((e) => ({ ...e, terminal: j.terminal || [], vigias: j.vigias || [] }));
      } catch { /* offline */ }
    }, 5000);
    return () => {
      vivo = false;
      es.close();
      clearInterval(sondaTerminal);
      clearTimeout(timers.current.limites);
      clearTimeout(timers.current.limitesIni);
    };
  }, [aoEvento, carregarSessao, mudar, recarregar]);

  // título da aba: (n) quando há conversas esperando você
  useEffect(() => {
    const n = Object.values(estado.sessoes).filter((s: any) => s.status === 'esperando').length;
    document.title = n ? `(${n}) dev-area` : 'dev-area';
  }, [estado.sessoes]);

  const acoes = useMemo<Acoes>(() => ({ recarregar, carregarSessao, abrirModal, fecharModal, toast, mudarTema, temaDaAba }),
    [recarregar, carregarSessao, abrirModal, fecharModal, toast, mudarTema, temaDaAba]);

  return (
    <CtxAcoes.Provider value={acoes}>
      <CtxEstado.Provider value={estado}>{children}</CtxEstado.Provider>
    </CtxAcoes.Provider>
  );
}

export function useEstado(): Estado { return useContext(CtxEstado); }
export function useAcoes(): Acoes {
  const a = useContext(CtxAcoes);
  if (!a) throw new Error('useAcoes fora do ProvedorEstado');
  return a;
}
