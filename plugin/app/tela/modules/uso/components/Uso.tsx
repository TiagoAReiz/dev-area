'use client';
// Painel de gasto: o que cada conversa e cada agente gastou hoje (tokens, turnos, custo RELATIVO por modelo),
// a janela de 5 h e a semana com o % real da assinatura, e o peso do contexto fixo. Dados de /api/gasto (gasto.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '../../../lib/api';
import { emQuanto, horaLocal } from '../../../lib/formatacao';

type Linha = { id: string; titulo: string; pai: string | null; principal: boolean; modelo: string; modeloAtual?: string; status: string | null;
  entrada: number; saida: number; cacheLido: number; cacheEscrito: number; turnos: number; rel: number;
  contextoFixo: { tokens: number; categorias: { nome: string; tokens: number }[] } | null; primeiroTurno: number | null; contextoPct: number | null };
type Janela = { rotulo: string; pct: number | null; reseta: number | null; gasto: { entrada: number; saida: number; cacheLido: number; cacheEscrito: number; turnos: number; rel: number } | null };
type Aviso = { limiares: { aviso: number; critico: number }; tetoOpus: number; nivel: '' | 'aviso' | 'critico' };
type Dados = { aviso?: Aviso; dia: string; total: Linha; ranking: Linha[]; conversas: number; janelas: Janela[]; plano: string | null; pesos: any; atualizado: number };

const mil = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : n >= 1e3 ? `${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(Math.round(n || 0)));
const un = (n: number) => (n >= 100 ? Math.round(n) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).toString().replace('.', ',');
const nivel = (pct: number | null) => (pct == null ? 'normal' : pct >= 90 ? 'critico' : pct >= 70 ? 'aviso' : 'normal');

function BarraJanela({ j }: { j: Janela }) {
  const nv = nivel(j.pct);
  return (
    <div className={`gs-janela nivel-${nv}`}>
      <div className="gs-janela-cab"><b>{j.rotulo}</b><span>{j.pct != null ? `${Math.round(j.pct)}%` : '—'}</span></div>
      <span className="gs-barra" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(j.pct ?? 0)} aria-label={j.rotulo}>
        <i style={{ width: `${Math.min(100, Math.max(0, j.pct ?? 0))}%` }} />
      </span>
      <small>
        {j.reseta ? `reseta ${emQuanto(j.reseta)} (${horaLocal(j.reseta)})` : 'sem horário de reset'}
        {j.gasto ? ` · aqui na tela: ${un(j.gasto.rel)} un, ${j.gasto.turnos} turno${j.gasto.turnos === 1 ? '' : 's'}` : ''}
      </small>
    </div>
  );
}

export function Uso() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');

  const carregar = useCallback(() => {
    api<Dados>('GET', '/api/gasto').then((j) => { setD(j); setErro(''); }).catch((e) => setErro(e.message));
  }, []);
  useEffect(() => {
    carregar();
    let t: ReturnType<typeof setTimeout> | undefined;
    const aoGasto = () => { clearTimeout(t); t = setTimeout(carregar, 1200); };
    window.addEventListener('devarea:gasto', aoGasto);
    const iv = setInterval(carregar, 60_000);
    return () => { window.removeEventListener('devarea:gasto', aoGasto); clearTimeout(t); clearInterval(iv); };
  }, [carregar]);

  const grupos = useMemo(() => {
    if (!d) return [];
    const ids = new Set(d.ranking.map((r) => r.id));
    // cada conversa raiz com os agentes dela embaixo; agente cujo pai não gastou hoje sobe como raiz
    const filhosDe = new Map<string, Linha[]>();
    for (const r of d.ranking) if (r.pai && ids.has(r.pai)) filhosDe.set(r.pai, [...(filhosDe.get(r.pai) || []), r]);
    const raizes = d.ranking.filter((r) => !(r.pai && ids.has(r.pai)));
    return raizes.map((r) => {
      const filhos = filhosDe.get(r.id) || [];
      return { r, filhos, total: r.rel + filhos.reduce((s, f) => s + f.rel, 0) };
    }).sort((a, b) => b.total - a.total);
  }, [d]);

  const maior = d?.ranking[0]?.rel || 1;

  return (
    <section className="visao uso-pagina">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro largo">
        <header className="tr-cab">
          <div>
            <p className="sobre">Visão geral</p>
            <h1>Gasto</h1>
            <p className="sub">Quanto cada conversa e cada agente gastou hoje. O custo é <b>relativo</b> (unidades para comparar, não dinheiro): tokens ponderados
              pelo tipo (saída pesa mais, cache lido pesa pouco) e pelo modelo (Haiku &lt; Sonnet &lt; Opus). Os pesos ficam em <code>~/.dev-area/app/pesos.json</code>.</p>
          </div>
        </header>
        {erro ? <p className="tr-erro" role="alert">{erro}</p> : null}
        {!d ? <p className="sub">Carregando…</p> : (<>
          {d.aviso?.nivel ? (
            <p className={`gs-aviso nivel-${d.aviso.nivel}`} role="status">
              {d.aviso.nivel === 'critico' ? '■' : '▲'} Janela de 5 h {d.aviso.nivel === 'critico' ? `acima de ${d.aviso.limiares.critico}%: agentes opus pedem confirmação antes de iniciar` : `acima de ${d.aviso.limiares.aviso}%`}.
              {(() => { const j = d.janelas.find((x) => /5 h/.test(x.rotulo)); return j?.reseta ? ` Reseta ${emQuanto(j.reseta)} (${horaLocal(j.reseta)}).` : ''; })()}
            </p>
          ) : null}
          <div className="gs-janelas">
            {d.janelas.length ? d.janelas.slice(0, 3).map((j, i) => <BarraJanela key={i} j={j} />) : <p className="sub">Limites da assinatura indisponíveis agora.</p>}
          </div>
          <div className="tr-numeros" aria-label="Total de hoje">
            <span className="tr-numeros-t">Hoje</span>
            <div className="tr-num destaque"><b>{un(d.total.rel)}</b><span>custo relativo</span></div>
            <div className="tr-num"><b>{mil(d.total.entrada + d.total.cacheEscrito)}</b><span>entrada + cache escrito</span></div>
            <div className="tr-num"><b>{mil(d.total.cacheLido)}</b><span>cache lido</span></div>
            <div className="tr-num"><b>{mil(d.total.saida)}</b><span>saída</span></div>
            <div className="tr-num"><b>{d.total.turnos}</b><span>turnos</span></div>
          </div>
          <h2 className="gs-titulo">Quem mais gastou hoje</h2>
          {!grupos.length ? <p className="sub">Nada medido hoje ainda. Os números aparecem quando uma conversa termina um turno.</p> : (
            <ol className="gs-lista">
              {grupos.map(({ r, filhos, total }) => (
                <li key={r.id} className="gs-item">
                  <Linha r={r} maior={maior} total={filhos.length ? total : undefined} />
                  {filhos.length ? <ul className="gs-filhos">{filhos.map((f) => <li key={f.id}><Linha r={f} maior={maior} filho /></li>)}</ul> : null}
                </li>
              ))}
            </ol>
          )}
          <p className="sub gs-nota">Tokens são medidos pelo que o SDK devolve ao fim de cada turno (inclui chamadas de apoio, como o título). Contexto fixo =
            system prompt, ferramentas, skills e instruções de MCP que cada conversa carrega antes da sua primeira palavra.</p>
        </>)}
      </div>
    </section>
  );
}

function Linha({ r, maior, filho, total }: { r: Linha; maior: number; filho?: boolean; total?: number }) {
  const fixo = r.contextoFixo;
  return (
    <div className={`gs-linha${filho ? ' filho' : ''}`}>
      <div className="gs-linha-cab">
        <Link href={r.principal ? '/taylor' : `/conversa/${r.id}`} className="gs-nome">{filho ? '🤖 ' : r.principal ? '✦ ' : ''}{r.titulo || r.id}</Link>
        <span className={`gs-modelo m-${r.modelo}`}>{r.modelo || '—'}</span>
        <b className="gs-rel">{un(total ?? r.rel)}{total != null ? ' (com agentes)' : ''}</b>
      </div>
      <span className="gs-barra fino" aria-hidden="true"><i style={{ width: `${Math.min(100, ((total ?? r.rel) / maior) * 100)}%` }} /></span>
      <small>
        {r.turnos} turno{r.turnos === 1 ? '' : 's'} · entrada {mil(r.entrada + r.cacheEscrito)} · cache lido {mil(r.cacheLido)} · saída {mil(r.saida)}
        {fixo ? ` · contexto fixo ${mil(fixo.tokens)}` : r.primeiroTurno ? ` · 1º turno ${mil(r.primeiroTurno)}` : ''}
        {r.contextoPct != null ? ` · contexto ${Math.round(r.contextoPct)}% cheio` : ''}
      </small>
      {fixo?.categorias.length ? <small className="gs-fixo">{fixo.categorias.map((c) => `${c.nome} ${mil(c.tokens)}`).join(' · ')}</small> : null}
    </div>
  );
}
