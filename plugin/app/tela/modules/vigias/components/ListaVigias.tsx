'use client';
// Lista de vigias (porta de itemVigia da seção "vigias" de web/app.js): estado, próxima checagem,
// checar agora, pausar, retomar e cancelar/remover.
import { type KeyboardEvent, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { quando, quandoFuturo } from '../../../lib/formatacao';

const ICONE_VIGIA: Record<string, string> = { ativo: '◎', pausado: '‖', erro: '▲', disparou: '●', expirou: '⌛' };

function ItemVigia({ v }: { v: any }) {
  const e = useEstado();
  const { recarregar, toast } = useAcoes();
  const router = useRouter();
  const acao = (rota: string, metodo = 'POST') => (ev: MouseEvent) => {
    ev.stopPropagation();
    api(metodo, `/api/vigias/${v.id}${rota}`).then(() => recarregar()).catch((x) => toast(x.message));
  };
  const abrir = () => { if (v.conversa && e.sessoes[v.conversa]) router.push(`/conversa/${v.conversa}`); };
  const tecla = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.target !== ev.currentTarget) return;
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); }
  };
  const proxima = v.estado !== 'ativo' ? v.estado : v.tipo === 'script' ? 'contínuo' : `checa ${quandoFuturo(v.proxima)}`;
  return (
    <div className={`item vigia ${v.estado}`} role="button" tabIndex={0} onClick={abrir} onKeyDown={tecla}
      title={`${v.situacao}${v.entao ? `\n\nEntão: ${v.entao}` : ''}`}>
      <span className="olho" aria-hidden="true">{ICONE_VIGIA[v.estado] || '◎'}</span>
      <span className="t">{v.titulo}</span>
      <span className="q">{v.estado === 'disparou' ? quando(v.disparos.slice(-1)[0].t) : ''}</span>
      <span className="ops">
        {v.estado === 'ativo' || v.estado === 'erro' ? <button title="Checar agora" aria-label="Checar agora" onClick={acao('/checar')}>↻</button> : null}
        {v.estado === 'ativo' ? <button title="Pausar" aria-label="Pausar" onClick={acao('/pausar')}>⏸</button> : null}
        {v.estado === 'pausado' ? <button title="Retomar" aria-label="Retomar" onClick={acao('/retomar')}>▶</button> : null}
        <button title={v.estado === 'ativo' ? 'Cancelar' : 'Remover'} aria-label={v.estado === 'ativo' ? 'Cancelar vigia' : 'Remover vigia'} onClick={acao('', 'DELETE')}>✕</button>
      </span>
      <span className="s"><span className="txt">{`${v.situacao}${v.estado === 'ativo' ? ` · ${proxima}` : ''}`}</span></span>
    </div>
  );
}

// Sem `vigias`, usa os do estado; `conversa` filtra por conversa.
export function ListaVigias({ vigias, conversa }: { vigias?: any[]; conversa?: string }) {
  const e = useEstado();
  const lista = (vigias ?? e.vigias).filter((v) => !conversa || v.conversa === conversa);
  if (!lista.length) return null;
  return <>{lista.map((v) => <ItemVigia key={v.id} v={v} />)}</>;
}
