'use client';
// Painéis discretos do tema Taylor em volta da presença: agentes filhos, vigias, o que precisa de você e relatórios que chegaram.
// Tudo vem do estado global (lib/estado.tsx); as ações usam a mesma API da conversa (responder, vigias).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { quando, quandoFuturo } from '../../../lib/formatacao';
import { STATUS } from '../../../lib/tipos';
import { CartaoPergunta, CartaoPermissao } from '../../conversa/components/Pendentes';

export const ATIVOS = ['trabalhando', 'esperando', 'fila'];
export const tituloAgente = (s: any) => String(s?.titulo || 'Agente').replace(/^🤖\s*/u, '');

export function Painel({ titulo, conta, chama, children, className }: { titulo: string; conta?: number; chama?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={`tl-painel${chama ? ' chama' : ''}${className ? ` ${className}` : ''}`} aria-label={titulo}>
      <header><span className="tl-painel-t">{titulo}</span>{conta != null ? <span className="tl-painel-n">{String(conta).padStart(2, '0')}</span> : null}</header>
      <div className="tl-painel-corpo">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------- agentes
function progresso(eventos: any[] | undefined) {
  if (!eventos?.length) return { plano: null as null | { feitos: number; total: number; atual?: string }, ultimo: '' };
  let plano = null;
  let ultimo = '';
  for (let i = eventos.length - 1; i >= 0 && (!plano || !ultimo); i--) {
    const ev = eventos[i];
    if (!plano && ev.k === 'ferramenta' && ev.tipo === 'plano' && ev.detalhe) {
      try {
        const itens = JSON.parse(ev.detalhe);
        if (itens.length) plano = { feitos: itens.filter((t: any) => t.status === 'completed').length, total: itens.length, atual: itens.find((t: any) => t.status === 'in_progress')?.texto };
      } catch { /* plano ilegível */ }
    }
    if (!ultimo) {
      if (ev.k === 'ferramenta' && ev.tipo !== 'plano' && ev.tipo !== 'oculta') ultimo = `${ev.rotulo || ev.nome || ''} ${ev.resumo || ''}`.trim();
      else if (ev.k === 'texto') ultimo = String(ev.texto || '').split('\n').find((l: string) => l.trim()) || '';
      else if (ev.k === 'aviso') ultimo = String(ev.texto || '').split('\n')[0];
    }
  }
  return { plano, ultimo };
}

function LinhaAgente({ s, aoAbrir }: { s: any; aoAbrir(): void }) {
  const e = useEstado();
  const { plano, ultimo } = useMemo(() => progresso(e.eventos[s.id]), [e.eventos, s.id]);
  const ativo = ATIVOS.includes(s.status);
  const pct = plano ? Math.round((plano.feitos / plano.total) * 100) : null;
  return (
    <button type="button" className={`tl-agente st-${s.status}`} onClick={aoAbrir} title="Abrir detalhes do agente">
      <span className={`ponto ${s.status === 'fila' ? 'nova' : s.status}`} aria-hidden="true" />
      <span className="tl-agente-t">{tituloAgente(s)}</span>
      <span className="tl-agente-st">{s.status === 'fila' ? 'na fila' : STATUS[s.status] || s.status}</span>
      <span className="tl-agente-ev">{plano?.atual ? `▸ ${plano.atual}` : ultimo || (ativo ? 'iniciando…' : (s.agente?.relatorio || '').split('\n')[0] || quando(s.atualizada))}</span>
      {pct != null ? (
        <span className="tl-prog" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progresso do plano">
          <i style={{ width: `${pct}%` }} /><b>{`${plano!.feitos}/${plano!.total}`}</b>
        </span>
      ) : ativo ? <span className="tl-prog indeterminado" aria-hidden="true"><i /></span> : null}
    </button>
  );
}

export function PainelAgentes({ filhos, aoAbrir }: { filhos: any[]; aoAbrir(id: string): void }) {
  const [todos, setTodos] = useState(false);
  const ativos = filhos.filter((s) => ATIVOS.includes(s.status));
  const recentes = filhos.filter((s) => !ATIVOS.includes(s.status));
  const mostrar = todos ? [...ativos, ...recentes] : [...ativos, ...recentes.slice(0, Math.max(0, 3 - ativos.length))];
  return (
    <Painel titulo="Agentes" conta={ativos.length} className="tl-p-agentes">
      {mostrar.length ? mostrar.map((s) => <LinhaAgente key={s.id} s={s} aoAbrir={() => aoAbrir(s.id)} />)
        : <p className="tl-vazio">Nenhum agente. Peça algo e a Taylor delega.</p>}
      {filhos.length > mostrar.length || todos ? (
        <button type="button" className="tl-mais" onClick={() => setTodos((t) => !t)}>{todos ? 'Mostrar menos' : `Ver todos (${filhos.length})`}</button>
      ) : null}
    </Painel>
  );
}

// ---------------------------------------------------------------- vigias
const ICONE_VIGIA: Record<string, string> = { ativo: '◎', pausado: '‖', erro: '▲', disparou: '●', expirou: '⌛' };

export function PainelVigias() {
  const e = useEstado();
  const { recarregar, toast } = useAcoes();
  const vigias = e.vigias
    .filter((v) => ['ativo', 'pausado', 'erro'].includes(v.estado) || Date.now() - (v.disparos?.slice(-1)[0]?.t || 0) < 6 * 3600 * 1000)
    .sort((a, b) => (a.estado === 'ativo' ? 0 : 1) - (b.estado === 'ativo' ? 0 : 1) || b.criado - a.criado);
  const checar = (v: any) => api('POST', `/api/vigias/${v.id}/checar`).then(() => recarregar()).catch((x) => toast(x.message));
  return (
    <Painel titulo="Vigias" conta={vigias.filter((v) => v.estado === 'ativo').length} className="tl-p-vigias">
      {vigias.length ? vigias.slice(0, 6).map((v) => (
        <div key={v.id} className={`tl-vigia ${v.estado}`} title={`${v.situacao || ''}${v.entao ? `\n\nEntão: ${v.entao}` : ''}`}>
          <span className="tl-vigia-ic" aria-hidden="true">{ICONE_VIGIA[v.estado] || '◎'}</span>
          <span className="tl-vigia-t">{v.titulo}</span>
          <span className="tl-vigia-s">{v.estado === 'ativo' ? (v.tipo === 'script' ? 'contínuo' : `checa ${quandoFuturo(v.proxima)}`) : v.estado}</span>
          {v.estado === 'ativo' || v.estado === 'erro'
            ? <button type="button" className="tl-icone" title="Checar agora" aria-label={`Checar agora: ${v.titulo}`} onClick={() => checar(v)}>↻</button> : null}
        </div>
      )) : <p className="tl-vazio">Nada sendo vigiado.</p>}
    </Painel>
  );
}

// ---------------------------------------------------------------- precisa de você
// cartões de permissão/pergunta abertos nas conversas `sids` (a Taylor e os agentes dela)
export function usePendencias(sids: string[]) {
  const e = useEstado();
  const itens = sids.flatMap((sid) => (e.pendentes[sid] || []).map((pid) => {
    const ev = (e.eventos[sid] || []).find((x) => x.id === pid && (x.k === 'permissao' || x.k === 'pergunta'));
    return ev ? { sid, ev } : null;
  }).filter(Boolean) as { sid: string; ev: any }[]);
  // meta.pendentes conta antes de os eventos chegarem: mostra que há algo mesmo sem o cartão carregado
  const semCartao = sids.filter((sid) => (e.sessoes[sid]?.pendentes || 0) > 0 && !itens.some((i) => i.sid === sid));
  return { itens, semCartao, total: itens.length + semCartao.length };
}

export function PainelPendentes({ sids }: { sids: string[] }) {
  const e = useEstado();
  const { itens, semCartao, total } = usePendencias(sids);
  return (
    <Painel titulo="Precisa de você" conta={total} chama={total > 0} className="tl-p-pendentes">
      {itens.map(({ sid, ev }) => (
        <div key={`${sid}:${ev.id}`} className="tl-pendente">
          <div className="tl-pendente-quem">{e.sessoes[sid]?.pai ? `🤖 ${tituloAgente(e.sessoes[sid])}` : 'Taylor'}</div>
          {ev.k === 'pergunta' ? <CartaoPergunta sid={sid} ev={ev} pendente /> : <CartaoPermissao sid={sid} ev={ev} pendente />}
        </div>
      ))}
      {semCartao.map((sid) => <p key={sid} className="tl-vazio">{`${tituloAgente(e.sessoes[sid])}: carregando pedido…`}</p>)}
      {!total ? <p className="tl-vazio">Nada pendente.</p> : null}
    </Painel>
  );
}

// ---------------------------------------------------------------- relatórios
const CHAVE_VISTO = 'taylor-relatorios-visto';
const CHAVE_VISTO_ANTIGA = 'jarvis-relatorios-visto'; // de antes do nome Taylor: lida uma vez e apagada

export function PainelRelatorios({ filhos, aoAbrir }: { filhos: any[]; aoAbrir(id: string): void }) {
  const [visto, setVisto] = useState(0);
  useEffect(() => {
    try {
      const antiga = localStorage.getItem(CHAVE_VISTO_ANTIGA);
      if (antiga != null) { if (localStorage.getItem(CHAVE_VISTO) == null) localStorage.setItem(CHAVE_VISTO, antiga); localStorage.removeItem(CHAVE_VISTO_ANTIGA); }
      setVisto(Number(localStorage.getItem(CHAVE_VISTO)) || 0);
    } catch { /* sem storage */ }
  }, []);
  const lista = filhos.filter((s) => s.agente?.fim).sort((a, b) => b.agente.fim - a.agente.fim).slice(0, 5);
  const novos = lista.filter((s) => s.agente.fim > visto).length;
  const marcar = () => {
    const agora = Date.now();
    setVisto(agora);
    try { localStorage.setItem(CHAVE_VISTO, String(agora)); } catch { /* sem storage */ }
  };
  return (
    <Painel titulo="Relatórios" conta={novos} chama={novos > 0} className="tl-p-relatorios">
      {lista.length ? lista.map((s) => (
        <button key={s.id} type="button" className={`tl-relatorio${s.agente.fim > visto ? ' novo' : ''}${s.status === 'erro' ? ' falhou' : ''}`}
          onClick={() => { marcar(); aoAbrir(s.id); }}>
          <span className="tl-relatorio-cab"><b>{tituloAgente(s)}</b><small>{quando(s.agente.fim)}</small></span>
          <span className="tl-relatorio-txt">{String(s.agente.relatorio || '(sem relatório)').replace(/\s+/g, ' ').slice(0, 180)}</span>
        </button>
      )) : <p className="tl-vazio">Nenhum relatório ainda.</p>}
      {novos ? <button type="button" className="tl-mais" onClick={marcar}>Marcar como lidos</button> : null}
    </Painel>
  );
}
