'use client';
// Painel "Sem te perguntar" na visão da Taylor: as últimas coisas que ela fez sozinha nas últimas 24 h, ao vivo.
// A lista completa, com filtros, fica em /trilha.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../../../lib/api';
import { Painel } from '../../taylor/components/Paineis';
import { FILTROS_PADRAO, ICONES, RESULTADOS, consulta, hora, ordem, passa, type Filtros, type ItemTrilha } from '../trilha';

const FILTRO: Filtros = { ...FILTROS_PADRAO, modo: 'sozinha', periodo: '24h' };
const MAX = 4;

export function PainelTrilha() {
  const [itens, setItens] = useState<ItemTrilha[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let vivo = true;
    api('GET', `/api/auditoria?${consulta(FILTRO, { limite: String(MAX) })}`)
      .then((j) => { if (vivo) { setItens(j.itens); setTotal(j.resumo?.sozinha || j.itens.length); } })
      .catch(() => { if (vivo) setItens([]); });
    const aoItem = (ev: Event) => {
      const x = (ev as CustomEvent<ItemTrilha>).detail;
      if (!x?.id || !passa(x, FILTRO)) return;
      setItens((atual) => (atual?.some((a) => a.id === x.id) ? atual : [...(atual || []), x].sort(ordem).slice(0, MAX)));
      setTotal((n) => n + 1);
    };
    window.addEventListener('devarea:auditoria', aoItem);
    return () => { vivo = false; window.removeEventListener('devarea:auditoria', aoItem); };
  }, []);

  if (itens == null) return null;
  return (
    <Painel titulo="Sem te perguntar" conta={total} className="tl-trilha">
      {!itens.length ? <p className="tl-trilha-vazio">Nada nas últimas 24 h.</p> : itens.map((x) => (
        <Link key={x.id} href={x.ator?.id ? `/trilha?conversa=${encodeURIComponent(x.ator.id)}` : '/trilha'} className="tl-trilha-item"
          title={`${x.acao}${x.resumo ? `: ${x.resumo}` : ''}`}>
          <span className={`tr-ic c-${x.cat}`} aria-hidden="true">{ICONES[x.cat] || '·'}</span>
          <b>{x.resumo ? `${x.acao}: ${x.resumo}` : x.acao}</b>
          <small>
            {`${hora(x.t)} · `}
            <span className={`r-${x.resultado}`}>{(RESULTADOS[x.resultado] || RESULTADOS.info).rotulo.toLowerCase()}</span>
            {x.sensivel ? <span className="sens">{` · ⚑ ${x.sensivel}`}</span> : null}
          </small>
        </Link>
      ))}
      <Link href="/trilha" className="tl-trilha-ver">Ver a trilha completa →</Link>
    </Painel>
  );
}
