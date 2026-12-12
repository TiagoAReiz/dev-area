'use client';
// Paleta (Ctrl+K): conversas, tarefas, ações e histórico (porta de web/app.js, seção "paleta").
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/api';
import { useAcoes, useEstado } from '../lib/estado';
import { nomePasta } from '../lib/formatacao';
import { STATUS } from '../lib/tipos';

type Item = { tipo: 'ação' | 'conversa' | 'tarefa' | 'histórico'; icone: string; classe?: string; nome: string; sub?: string; fn(): void };
const COLUNAS_QUADRO: [string, string][] = [['fazer', 'A fazer'], ['rodando', 'Rodando'], ['revisao', 'Revisão'], ['feito', 'Feito']];
const GRUPOS: Record<Item['tipo'], string> = { ação: 'Ações', conversa: 'Conversas', tarefa: 'Tarefas', histórico: 'No histórico' };
const normalizar = (s: unknown) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Sempre montada (escuta o Ctrl+K); só desenha quando ui.modal === 'paleta'.
export function Paleta() {
  const e = useEstado();
  const { abrirModal, fecharModal, toast } = useAcoes();
  const aberta = e.ui.modal === 'paleta';
  const aberta_ = useRef(aberta);
  aberta_.current = aberta;

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (aberta_.current) fecharModal(); else abrirModal('paleta');
      }
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [abrirModal, fecharModal]);

  return aberta ? <CaixaPaleta /> : null;
}

function CaixaPaleta() {
  const e = useEstado();
  const { abrirModal, fecharModal, toast } = useAcoes();
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState(0);
  const [historico, setHistorico] = useState<any[]>([]);
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => { campo.current?.focus(); }, []);

  // histórico: procura no servidor depois de uma pausa na digitação
  useEffect(() => {
    setHistorico([]);
    const q = busca.trim();
    if (q.length < 2) return;
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const { resultados } = await api<{ resultados: any[] }>('GET', `/api/busca?q=${encodeURIComponent(q)}`);
        if (vivo) setHistorico(resultados.slice(0, 15));
      } catch { /* sem histórico */ }
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [busca]);

  const itens = useMemo<Item[]>(() => {
    const q = normalizar(busca.trim());
    const bate = (txt: string) => !q || normalizar(txt).includes(q);
    const atualId = window.location.pathname.match(/^\/conversa\/([^/]+)/)?.[1];
    const atual = atualId ? e.sessoes[atualId] : undefined;
    const acoes: [string, string, () => void][] = [
      ['+', 'Nova conversa', () => router.push('/')],
      ['▦', 'Quadro de tarefas', () => router.push('/quadro')],
      ['◔', 'Gasto de tokens', () => router.push('/uso')],
      ['⌘', 'MCPs (integrações)', () => router.push('/mcp')],
      ['+', 'Nova tarefa', () => { router.push('/quadro'); abrirModal('tarefa'); }],
      ['⇣', 'Importar issues do GitHub', () => { router.push('/quadro'); abrirModal('issues'); }],
      ['✦', 'Criar projeto novo', () => { router.push('/'); abrirModal('projeto'); }],
      ['◌', 'Agentes rodando', () => router.push('/agentes')],
      ['≋', 'Trilha de auditoria', () => router.push('/trilha')],
      ['📱', 'Celular na rede local', () => abrirModal('celular')],
      ['◔', 'Limites das IAs', () => abrirModal('limites')],
    ];
    if (atual) {
      acoes.push(['◎', 'Vigiar algo', () => abrirModal('vigia', { conversa: atual.id })]);
      if (atual.temGit) {
        acoes.push(['⇢', 'Auto merge', async () => {
          try {
            const r = await api('POST', `/api/sessoes/${atual.id}/automerge`, { metodo: localStorage.getItem('metodoMerge') || 'merge' });
            if (r.semPr) toast('Ainda não tem PR: pedi pro Claude abrir e ligar o auto merge.', 6000);
            else if (r.estado === 'disparou') toast(`PR #${r.pr}: ${String(r.situacao).split('\n')[0]}`, 7000);
            else toast(`Auto merge ligado no PR #${r.pr}: mergeio sozinho quando aprovarem e o CI passar.`, 7000);
          } catch (x: any) { toast(x.message, 6000); }
        }]);
      }
    }
    const out: Item[] = acoes.filter(([, nome]) => bate(nome)).map(([icone, nome, fn]) => ({ tipo: 'ação', icone, nome, fn }));
    const convs = Object.values<any>(e.sessoes).sort((x, y) => y.atualizada - x.atualizada)
      .filter((s) => bate(`${s.titulo} ${s.pasta} ${s.worktree?.branch || ''}`)).slice(0, q ? 12 : 6);
    for (const s of convs) {
      out.push({ tipo: 'conversa', icone: '●', classe: s.status, nome: s.titulo || 'Nova conversa',
        sub: `${nomePasta(s.pasta)} · ${STATUS[s.status] || s.status}`, fn: () => router.push(`/conversa/${s.id}`) });
    }
    for (const t of e.tarefas.filter((x) => q && bate(x.titulo)).slice(0, 6)) {
      out.push({ tipo: 'tarefa', icone: '▦', nome: t.titulo, sub: COLUNAS_QUADRO.find(([c]) => c === t.coluna)?.[1], fn: () => router.push('/quadro') });
    }
    for (const r of historico) out.push({ tipo: 'histórico', icone: '💬', nome: r.titulo, sub: `${r.de}: ${r.trecho}`, fn: () => router.push(`/conversa/${r.id}`) });
    return out;
  }, [busca, historico, e.sessoes, e.tarefas, router, abrirModal, toast]);

  const atual = Math.min(sel, Math.max(0, itens.length - 1));
  useEffect(() => { lista.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }, [atual, itens]);

  const executar = (i: number) => {
    const it = itens[i];
    if (!it) return;
    fecharModal();
    it.fn();
  };
  const tecla = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') { ev.preventDefault(); fecharModal(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); setSel(itens.length ? (atual + 1) % itens.length : 0); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); setSel(itens.length ? (atual - 1 + itens.length) % itens.length : 0); }
    else if (ev.key === 'Enter') { ev.preventDefault(); executar(atual); }
  };

  let ultimo = '';
  return (
    <div className="modal paleta" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) fecharModal(); }} onKeyDown={tecla}>
      <div className="paleta-caixa" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <input id="paleta-busca" ref={campo} value={busca} onChange={(ev) => { setBusca(ev.target.value); setSel(0); }}
          placeholder="Conversa, tarefa, ação… ou procure no histórico" autoComplete="off" spellCheck={false} aria-controls="paleta-lista" />
        <div id="paleta-lista" ref={lista} className="paleta-lista" role="listbox">
          {itens.map((it, i) => {
            const cab = it.tipo !== ultimo ? <div className="pl-grupo">{GRUPOS[it.tipo]}</div> : null;
            ultimo = it.tipo;
            return (
              <div key={`${it.tipo}-${i}`}>
                {cab}
                <div className={`pl-item${i === atual ? ' sel' : ''}`} role="option" aria-selected={i === atual}
                  onMouseMove={() => { if (sel !== i) setSel(i); }} onClick={() => executar(i)}>
                  <span className={`pl-ic ${it.classe ? `ponto-txt ${it.classe}` : ''}`}>{it.icone}</span>
                  <span className="pl-nome">{it.nome}{it.sub ? <small className="sub"> {it.sub}</small> : null}</span>
                </div>
              </div>
            );
          })}
          {!itens.length ? <p className="sub pl-vazio">{busca.trim().length >= 2 ? 'Procurando no histórico…' : 'Nada encontrado.'}</p> : null}
        </div>
        <div className="paleta-dica sub"><kbd>↑</kbd><kbd>↓</kbd> navegar · <kbd>Enter</kbd> abrir · <kbd>Esc</kbd> fechar</div>
      </div>
    </div>
  );
}
