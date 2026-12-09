'use client';
// Página da conversa: carrega a sessão, acompanha os eventos ao vivo e junta linha do tempo, plano, parar e compositor.
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { Compositor } from '../../../components/compositor/Compositor';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { Cabecalho } from './Cabecalho';
import { LinhaDoTempo } from './LinhaDoTempo';
import { PainelAgente } from './PainelAgente';
import { IrPendente } from './Pendentes';

function Plano({ ev }: { ev: any }): ReactNode {
  if (!ev?.detalhe) return null;
  let itens: any[] = [];
  try { itens = JSON.parse(ev.detalhe); } catch { /* sem plano legível */ }
  if (!itens.length) return null;
  const feitos = itens.filter((t) => t.status === 'completed').length;
  const atual = itens.find((t) => t.status === 'in_progress');
  return (
    <div id="plano">
      <details open={feitos < itens.length}>
        <summary>
          <b>Plano</b><span className="mono">{`${feitos}/${itens.length}`}</span>
          <span className="prog" aria-hidden="true"><i style={{ width: `${(feitos / itens.length) * 100}%` }} /></span>
          {atual ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{`▸ ${atual.texto}`}</span> : null}
        </summary>
        <ul>
          {itens.map((t, i) => (
            <li key={i} className={t.status === 'completed' ? 'feito' : t.status === 'in_progress' ? 'fazendo' : ''}>
              <span className="m" aria-hidden="true">{t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '▸' : '○'}</span>
              <span>{t.texto}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export function Conversa() {
  const id = String(useParams<{ id: string }>().id);
  const estado = useEstado();
  const { carregarSessao, toast } = useAcoes();
  const sessao = estado.sessoes[id];
  const eventos = estado.eventos[id];
  const ativa = ['trabalhando', 'esperando'].includes(sessao?.status);
  const pedido = useSearchParams().get('agente');
  const agenteId = pedido && estado.sessoes[pedido]?.pai === id ? pedido : null;
  const esperando = useMemo(
    () => Object.values(estado.sessoes).filter((s: any) => s.pai === id && s.status === 'esperando'),
    [estado.sessoes, id],
  );

  useEffect(() => { carregarSessao(id).catch((e) => toast(e.message)); }, [id, carregarSessao, toast]);

  const plano = useMemo(() => [...(eventos || [])].reverse().find((e) => e.k === 'ferramenta' && e.tipo === 'plano'), [eventos]);
  const pendentes = estado.pendentes[id] || [];

  const parar = useCallback(() => { api('POST', `/api/sessoes/${id}/parar`).catch((x) => toast(x.message)); }, [id, toast]);

  // Esc para o Claude quando nada mais está aberto e o foco está no compositor
  useEffect(() => {
    const aoTecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !ativa) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if ([document.getElementById('entrada'), document.body].includes(document.activeElement as HTMLElement)) parar();
    };
    document.addEventListener('keydown', aoTecla);
    return () => document.removeEventListener('keydown', aoTecla);
  }, [ativa, parar]);

  const aoEnviar = useCallback(async (texto: string, anexos: string[], voz: boolean) => {
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos, voz: voz || undefined });
  }, [id]);

  return (
    <section id="conversa" className={`visao${agenteId ? ' com-painel' : ''}`}>
      <div className="coluna-conversa">
      <Cabecalho sessaoId={id} />
      {esperando.length ? (
        <div className="aviso-agentes">
          {`◆ ${esperando.length} ${esperando.length === 1 ? 'agente esperando' : 'agentes esperando'} resposta`}
          {esperando.map((s: any) => (
            <Link key={s.id} href={`/conversa/${id}?agente=${s.id}`}>{String(s.titulo || s.id).replace(/^🤖\s*/, '')}</Link>
          ))}
        </div>
      ) : null}
      <LinhaDoTempo sid={id} eventos={eventos || []} pendentes={pendentes} delta={estado.delta[id] || ''} sessao={sessao} />
      <div className="pe-conversa">
        <IrPendente dep={`${eventos?.length}:${pendentes.join(',')}`} />
        <Plano ev={plano} />
        {ativa ? (
          <div className="barra-parar">
            <button id="btn-parar" type="button" className="perigo pequeno" title="Parar (Esc)" onClick={parar}>■ Parar <kbd>Esc</kbd></button>
          </div>
        ) : null}
        <Compositor sessaoId={id} aoEnviar={aoEnviar} />
      </div>
      </div>
      {agenteId ? <PainelAgente id={agenteId} paiId={id} /> : null}
    </section>
  );
}
