'use client';
// Quadro de tarefas (porta a seção 'quadro de tarefas (+ melhor de N)' de web/app.js).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { Botao } from '../../../components/Botao';
import { SeletorProjeto, mesmaPasta } from '../../../components/SeletorProjeto';
import { Cartao, iniciarTarefa } from './Cartao';

const COLUNAS: [string, string][] = [['fazer', 'A fazer'], ['rodando', 'Rodando'], ['revisao', 'Revisão'], ['feito', 'Feito']];

export function Quadro() {
  const e = useEstado();
  const { toast, recarregar, abrirModal } = useAcoes();
  const [filtro, setFiltro] = useState('');
  const [alvo, setAlvo] = useState<string | null>(null);
  const [diffs, setDiffs] = useState<Record<string, any>>({});
  const pedidos = useRef(new Set<string>());

  useEffect(() => { setFiltro(localStorage.getItem('projetoQuadro') || ''); }, []);

  const pedirDiff = useCallback((id: string) => {
    if (pedidos.current.has(id)) return;
    pedidos.current.add(id);
    api<{ diff: any }>('GET', `/api/sessoes/${id}/diff`)
      .then(({ diff }) => setDiffs((d) => ({ ...d, [id]: diff })))
      .catch(() => {})
      .finally(() => { setTimeout(() => pedidos.current.delete(id), 0); });
  }, []);

  const todas = e.tarefas.filter((t) => !filtro || mesmaPasta(t.pasta, filtro)).sort((a, b) => (a.ordem ?? a.criada) - (b.ordem ?? b.criada));

  const soltar = async (ev: React.DragEvent, id: string) => {
    ev.preventDefault(); setAlvo(null);
    const tid = ev.dataTransfer.getData('text/tarefa');
    const t = e.tarefas.find((x) => x.id === tid);
    if (!t || t.coluna === id) return;
    if (id === 'rodando') return iniciarTarefa(t, '1', toast, recarregar);
    await api('PATCH', `/api/tarefas/${tid}`, { coluna: id }).catch((x) => toast(x.message));
  };

  return (
    <section id="quadro" className="visao">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="quadro-cab">
        <div>
          <p className="sobre">Tarefas</p><h1>Quadro</h1>
          <p className="sub">Arraste entre as colunas. <b>Iniciar</b> abre uma conversa (em worktree própria) com o pedido; com 2-3 versões, cada uma roda na sua branch e você escolhe a melhor na revisão.</p>
        </div>
        <div className="quadro-acoes">
          <div id="qd-projeto" title="Projeto do quadro: filtra os cards e já vale para + Tarefa e Importar issues">
            <SeletorProjeto valor={filtro} todos aoEscolher={(p) => {
              if (p.pasta) localStorage.setItem('projetoQuadro', p.pasta); else localStorage.removeItem('projetoQuadro');
              setFiltro(p.pasta || '');
            }} />
          </div>
          <Botao variante="pequeno" onClick={() => abrirModal('issues')}>⇣ Importar issues</Botao>
          <Botao variante={['primario', 'pequeno']} onClick={() => abrirModal('tarefa')}>+ Tarefa</Botao>
        </div>
      </div>
      <div id="quadro-colunas" className="quadro-colunas">
        {COLUNAS.map(([id, nome]) => {
          const cards = todas.filter((t) => t.coluna === id);
          return (
            <section key={id} className={`qd-col qd-${id}${alvo === id ? ' alvo' : ''}`} aria-label={nome}
              onDragOver={(ev) => { ev.preventDefault(); setAlvo(id); }}
              onDragLeave={() => setAlvo((a) => (a === id ? null : a))}
              onDrop={(ev) => soltar(ev, id)}>
              <h2>{nome}<span className="qd-n">{cards.length}</span></h2>
              <div className="qd-cards">{cards.map((t) => <Cartao key={t.id} tarefa={t} diffs={diffs} pedirDiff={pedirDiff} />)}</div>
              {id === 'fazer' && !cards.length ? <p className="sub qd-vazio">Crie uma tarefa ou importe issues do GitHub.</p> : null}
            </section>
          );
        })}
      </div>
    </section>
  );
}
