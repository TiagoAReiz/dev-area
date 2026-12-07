'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useEstado } from '../../../lib/estado';
import { STATUS_AG } from '../../../lib/tipos';
import { ha, nomePasta, paraMs, relogio, tokens } from '../../../lib/formatacao';
import { inline } from '../../../lib/markdown';

const rodandoAg = (a: any): boolean => a.status === 'rodando' || a.status === 'pausado';
const ativosDe = (s: any): number => s.agentesAtivos || 0;

function duracaoAg(a: any): number {
  if (rodandoAg(a)) return Date.now() - (a.inicio || Date.now());
  if (a.duracao) return a.duracao;
  if (a.fim && a.inicio) return (paraMs(a.fim) || 0) - a.inicio;
  return 0;
}

export function CartaoAgente({ a, sessao }: { a: any; sessao?: any }) {
  const vivo = rodandoAg(a);
  const tipo = a.tipo === 'local_bash' ? 'comando' : a.tipo;
  const resumo = a.resumo
    ? String(a.resumo).split(/\n/).filter((x: string) => x.trim()).map(inline).join('<br>')
    : '';
  return (
    <div className={`ag ${a.status}`}>
      <span className={`ponto ${a.status}`} aria-hidden="true" />
      <span className="ag-tit">
        <span className="tipo">{tipo}</span>
        <span className="desc" title={a.descricao || ''}>{a.descricao || '(sem descrição)'}</span>
        {a.segundoPlano ? <span className="bg-tag" title="Rodando em segundo plano: segue mesmo depois que o Claude responde">2º plano</span> : null}
      </span>
      <span className="relogio" title={vivo ? 'tempo rodando' : 'duração'}>{relogio(duracaoAg(a))}</span>
      <span className="linha2">
        <span className="estado-txt">{STATUS_AG[a.status] || a.status}</span>
        {a.acoes != null ? <span>{`${a.acoes} ${a.acoes === 1 ? 'ação' : 'ações'}`}</span> : null}
        {a.ultima && vivo ? <span>última: <span className="mono">{a.ultima}</span></span> : null}
        {a.tokens ? <span className="mono">{`${tokens(a.tokens)} tokens`}</span> : null}
        {sessao ? <span className="conv">{`em ${sessao.titulo || nomePasta(sessao.pasta)}`}</span> : null}
        {!vivo && a.fim ? <span>{`terminou ${ha(paraMs(a.fim) || 0)}`}</span> : null}
      </span>
      {resumo ? <span className="resumo" dangerouslySetInnerHTML={{ __html: resumo }} /> : null}
      {a.erro ? <span className="erro-txt">{`▲ ${a.erro}`}</span> : null}
      {sessao ? <Link className="ir pequeno fantasma" href={`/conversa/${sessao.id}`}>→ abrir conversa</Link> : null}
    </div>
  );
}

export function Agentes() {
  const e = useEstado();
  const [, tique] = useState(0);
  // relógios a cada 1 s e redesenho geral a cada 30 s (como hoje)
  useEffect(() => {
    const a = setInterval(() => tique((n) => n + 1), 1000);
    const b = setInterval(() => tique((n) => n + 1), 30000);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);

  const sess = Object.values(e.sessoes)
    .filter((s: any) => (s.agentes || []).length)
    .sort((a: any, b: any) => ativosDe(b) - ativosDe(a) || b.atualizada - a.atualizada);

  return (
    <section className="visao">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro largo">
        <p className="sobre">Visão geral</p>
        <h1>Agentes</h1>
        <p className="sub">Subagentes e comandos em segundo plano de todas as conversas. Fechar esta janela <b>não para nada</b>: o servidor continua e os agentes seguem rodando.</p>
        <div id="agentes-todos">
          {!sess.length ? <p className="sub">Nenhum agente registrado ainda.</p> : sess.map((s: any) => {
            const lista = [...(s.agentes || [])].sort((a: any, b: any) => (rodandoAg(b) ? 1 : 0) - (rodandoAg(a) ? 1 : 0));
            return (
              <section className="ag-grupo" key={s.id}>
                <h3>
                  <span className={`ponto ${ativosDe(s) ? 'rodando' : s.status}`} aria-hidden="true" />
                  {s.titulo || nomePasta(s.pasta)}
                  <span className="mono" style={{ color: 'var(--fraco)', fontWeight: 400 }}>{nomePasta(s.pasta)}</span>
                  <Link className="pequeno" href={`/conversa/${s.id}`}>Abrir conversa →</Link>
                </h3>
                <div className="ag-lista" style={{ padding: 0 }}>
                  {lista.map((a: any) => <CartaoAgente key={a.id} a={a} />)}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}
