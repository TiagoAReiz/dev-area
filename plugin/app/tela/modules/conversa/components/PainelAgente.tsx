'use client';
// Painel do agente (filho da conversa principal): cabeçalho, relatório, linha do tempo e instrução, ao lado da conversa.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { LinhaDoTempo } from './LinhaDoTempo';

export function PainelAgente({ id, paiId }: { id: string; paiId: string }) {
  const estado = useEstado();
  const { carregarSessao, toast } = useAcoes();
  const router = useRouter();
  const [texto, setTexto] = useState('');
  const sessao = estado.sessoes[id];
  const eventos = estado.eventos[id];
  const ativo = ['trabalhando', 'esperando'].includes(sessao?.status);

  useEffect(() => { carregarSessao(id).catch((e) => toast(e.message)); }, [id, carregarSessao, toast]);

  const parar = useCallback(() => { api('POST', `/api/sessoes/${id}/parar`).catch((x) => toast(x.message)); }, [id, toast]);

  const enviar = useCallback(async (e: FormEvent) => {
    e.preventDefault();
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    try { await api('POST', `/api/sessoes/${id}/mensagens`, { texto: t, anexos: [] }); }
    catch (x: any) { setTexto(t); toast(x.message); }
  }, [id, texto, toast]);

  const titulo = String(sessao?.titulo || 'Agente').replace(/^🤖\s*/, '');
  const relatorio = sessao?.agente?.relatorio;

  return (
    <aside className="painel-agente">
      <header className="painel-agente-cab">
        <span className={`ponto ${sessao?.status === 'fila' ? 'nova' : sessao?.status || 'nova'}`} aria-hidden="true" />
        <b className="t">{titulo}</b>
        <span className="mono st">{sessao?.status || ''}</span>
        <span className="acoes">
          {ativo ? <button type="button" className="perigo pequeno" title="Parar o agente" onClick={parar}>■ Parar</button> : null}
          <Link className="botao pequeno" href={`/conversa/${id}`} title="Abrir em tela cheia">⤢</Link>
          <button type="button" className="pequeno" title="Fechar" onClick={() => router.replace(`/conversa/${paiId}`)}>✕</button>
        </span>
      </header>
      {relatorio ? <div className="painel-agente-relatorio">{relatorio}</div> : null}
      <LinhaDoTempo sid={id} eventos={eventos || []} pendentes={estado.pendentes[id] || []} delta={estado.delta[id] || ''} sessao={sessao} />
      <form className="painel-agente-form" onSubmit={enviar}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Mandar instrução" aria-label="Mandar instrução ao agente" />
        <button type="submit" className="pequeno" disabled={!texto.trim()}>Mandar instrução</button>
      </form>
    </aside>
  );
}
