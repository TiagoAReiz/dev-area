'use client';
// Seletor de projeto (porta seletorProjeto() de web/app.js): repos locais + GitHub, clona ao escolher,
// busca, colar caminho, teclado (setas, Enter, Esc) e ↻ Atualizar.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../lib/api';
import { nomePasta } from '../lib/formatacao';
import { useAcoes } from '../lib/estado';
import { Botao } from './Botao';
import { Popover } from './Popover';

type Projeto = { nome?: string; repo?: string; pasta?: string; descricao?: string; privado?: boolean; local?: boolean; caminho?: boolean; todos?: boolean };
type Gh = { ok: boolean; erro?: string } | null;
type Cache = { lista: Projeto[] | null; gh: Gh; carregando: Promise<Projeto[]> | null };

// cache de módulo, compartilhado entre todos os seletores (como o objeto proj do app.js)
const proj: Cache = { lista: null, gh: null, carregando: null };
export const mesmaPasta = (a?: string | null, b?: string | null): boolean =>
  String(a || '').replace(/[\\/]+$/, '').toLowerCase() === String(b || '').replace(/[\\/]+$/, '').toLowerCase();

export function carregarProjetos(forcar = false): Promise<Projeto[]> {
  if (proj.lista && !forcar) return Promise.resolve(proj.lista);
  if (!proj.carregando || forcar) {
    proj.carregando = api<{ projetos: Projeto[]; gh: Gh }>('GET', `/api/projetos${forcar ? '?forcar=1' : ''}`)
      .then((r) => { proj.lista = r.projetos; proj.gh = r.gh; return r.projetos; })
      .finally(() => { proj.carregando = null; });
  }
  return proj.carregando;
}
export function nomeDoProjeto(pasta: string): string {
  const p = (proj.lista || []).find((x) => x.pasta && mesmaPasta(x.pasta, pasta));
  return p ? (p.repo || p.nome || nomePasta(pasta)) : nomePasta(pasta);
}

type Props = { valor?: string; todos?: boolean; aoEscolher(p: { pasta: string; [k: string]: any }): void };

export function SeletorProjeto({ valor: valorInicial = '', todos = false, aoEscolher }: Props) {
  const { toast } = useAcoes();
  const [valor, setValor] = useState(valorInicial);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState(0);
  const [, redesenhar] = useState(0);
  const [msg, setMsg] = useState<string | null>('Carregando repos do GitHub…');
  const [clonando, setClonando] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => { setValor(valorInicial); }, [valorInicial]);
  useEffect(() => { if (valor && !proj.lista) carregarProjetos().then(() => redesenhar((n) => n + 1)).catch(() => {}); }, [valor]);

  const fechar = useCallback(() => { setAberto(false); setBusca(''); setClonando(null); }, []);

  const bruto = busca.trim();
  const q = bruto.toLowerCase();
  const itens: Projeto[] = (proj.lista || []).filter((p) => !q || `${p.repo || ''} ${p.nome} ${p.pasta || ''} ${p.descricao || ''}`.toLowerCase().includes(q)).slice(0, 60);
  if (/^([a-z]:[\\/]|[\\/]|~)/i.test(bruto)) itens.unshift({ nome: bruto, pasta: bruto, local: true, caminho: true });
  if (todos && !q) itens.unshift({ todos: true, local: true });
  const atual = Math.min(sel, Math.max(0, itens.length - 1));

  const abrir = async () => {
    setAberto(true); setSel(0); setMsg(proj.lista ? null : 'Carregando repos do GitHub…');
    try { await carregarProjetos(); setMsg(null); } catch (x: any) { setMsg(x.message); }
    redesenhar((n) => n + 1);
  };
  useEffect(() => { if (aberto) campo.current?.focus(); }, [aberto]);

  const escolher = async (p: Projeto) => {
    if (p.todos) { setValor(''); fechar(); aoEscolher({ pasta: '' }); return; }
    let escolhido = p;
    if (!p.pasta) {
      setClonando(p.repo || p.nome || '');
      try {
        const r = await api<{ pasta: string; clonado?: boolean }>('POST', '/api/projetos/clonar', { repo: p.repo });
        escolhido = { ...p, pasta: r.pasta, local: true };
        toast(r.clonado ? `Clonado em ${r.pasta}` : `Já estava em ${r.pasta}`);
        carregarProjetos(true).then(() => redesenhar((n) => n + 1)).catch(() => {});
      } catch (x: any) { toast(x.message, 6000); fechar(); return; }
    }
    setValor(escolhido.pasta!); fechar(); aoEscolher(escolhido as any);
  };
  const atualizar = async () => { await carregarProjetos(true).catch(() => {}); redesenhar((n) => n + 1); };

  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    const mover = (d: number) => {
      e.preventDefault();
      const n = Math.max(0, Math.min(atual + d, itens.length - 1));
      setSel(n);
      lista.current?.querySelectorAll('.proj-item')[n]?.scrollIntoView({ block: 'nearest' });
    };
    if (e.key === 'ArrowDown') mover(1);
    else if (e.key === 'ArrowUp') mover(-1);
    else if (e.key === 'Enter') { e.preventDefault(); if (itens[atual]) escolher(itens[atual]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); botao.current?.focus(); }
  };

  const aviso = proj.gh && !proj.gh.ok ? `${proj.gh.erro} · mostrando só o que está no computador` : null;
  return (
    <div className="proj-sel" ref={raiz}>
      <button ref={botao} type="button" className="proj-botao" aria-haspopup="listbox" aria-expanded={aberto} onClick={() => (aberto ? fechar() : abrir())}>
        <span className="proj-ic" aria-hidden="true">{valor ? '◆' : '▦'}</span>
        <span className="proj-nome">{valor ? nomeDoProjeto(valor) : todos ? 'Todos os projetos' : 'Escolher projeto…'}</span>
        <span className="proj-seta" aria-hidden="true">▾</span>
      </button>
      {aberto && (
        <Popover className="proj-pop" aoFechar={fechar} ignorar={raiz}>
          <input ref={campo} type="search" className="proj-busca" placeholder="Buscar repo ou colar caminho…" aria-label="Buscar projeto" autoComplete="off"
            value={busca} onChange={(e) => { setBusca(e.target.value); setSel(0); }} onKeyDown={tecla} />
          <div className="proj-lista" role="listbox" ref={lista}>
            {clonando ? <p className="sub proj-msg">Clonando {clonando} com o gh…</p>
              : !proj.lista && msg ? <p className="sub proj-msg">{msg}</p>
              : <>
                {aviso && <p className="sub proj-msg">{aviso}</p>}
                {!itens.length && !aviso && <p className="sub proj-msg">Nada encontrado.</p>}
                {itens.map((p, i) => (
                  <button key={`${p.pasta || p.repo || 'todos'}-${i}`} type="button" role="option" aria-selected={i === atual}
                    className={`proj-item${i === atual ? ' sel' : ''}${p.local ? ' local' : ' nuvem'}`}
                    onMouseEnter={() => setSel(i)} onClick={() => escolher(p)}>
                    <span className="proj-ic" aria-hidden="true">{p.todos ? '▦' : p.caminho ? '📁' : p.local ? '●' : '☁'}</span>
                    <span className="proj-txt">
                      <b>{p.todos ? 'Todos os projetos' : p.caminho ? `Usar a pasta ${p.pasta}` : (p.repo || p.nome)}</b>
                      <small>{p.todos ? 'sem filtro' : p.caminho ? '' : [p.pasta || 'no GitHub · clona ao escolher', p.descricao].filter(Boolean).join(' · ')}</small>
                    </span>
                    {p.privado ? <span className="proj-tag">privado</span> : null}
                  </button>
                ))}
              </>}
          </div>
          <div className="proj-rodape">
            <span className="sub">● no computador · ☁ só no GitHub</span>
            <Botao variante={['fantasma', 'pequeno']} onClick={atualizar}>↻ Atualizar</Botao>
          </div>
        </Popover>
      )}
    </div>
  );
}
