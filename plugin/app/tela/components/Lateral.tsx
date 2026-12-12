'use client';
// Lateral: conversas por status, busca, quadro, agentes, uso da assinatura e rodapé
// (porta das seções "lista lateral" e "uso da assinatura" de web/app.js). Em tela estreita vira gaveta.
import { Fragment, Suspense, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { api } from '../lib/api';
import { useAcoes, useEstado } from '../lib/estado';
import { emQuanto, horaLocal, nivelCtx, nomePasta, paraMs, quando, quandoFuturo, tokens } from '../lib/formatacao';
import { STATUS } from '../lib/tipos';
import { Paleta } from './Paleta';
import { AlternarTema } from './AlternarTema';
import { AvisoAtualizacao } from './AvisoAtualizacao';

const ICONE_VIGIA: Record<string, string> = { ativo: '◎', pausado: '‖', erro: '▲', disparou: '●', expirou: '⌛' };
const SEV_IC: Record<string, string> = { aviso: '▲', critico: '!' };

function nivelJanela(j: any): 'normal' | 'aviso' | 'critico' {
  const sev = String(j.severidade || '').toLowerCase();
  if (/crit|exceed|reject|error|danger|block|high/.test(sev)) return 'critico';
  if (/warn|aviso|medium|approach/.test(sev)) return 'aviso';
  if (j.pct >= 90) return 'critico';
  if (j.pct >= 70) return 'aviso';
  return 'normal';
}
const nivelLimite = (j: any) => (j.pct == null ? 'normal' : nivelJanela(j));

function LinhaJanela({ j }: { j: any }) {
  const nv = nivelJanela(j);
  const pct = Math.round(j.pct ?? 0);
  const reset = j.reseta ? `reseta ${emQuanto(j.reseta)}` : '';
  return (
    <div className={`janela nivel-${nv}`} title={j.reseta ? `Reseta ${horaLocal(j.reseta)}` : ''}>
      <span className="rot">{SEV_IC[nv] ? <span className="sev-ic">{SEV_IC[nv]}</span> : null}{j.rotulo}</span>
      <span className="pct">{pct}%</span>
      <span className="barra" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={j.rotulo}>
        <i style={{ width: `${Math.min(100, Math.max(0, j.pct ?? 0))}%` }} />
      </span>
      {reset ? <span className="reset">{reset}</span> : null}
    </div>
  );
}

// elemento clicável com teclado (Enter/Espaço), para itens que têm botões dentro
function Clicavel({ className, onClick, children, ...resto }: { className: string; onClick(): void; children: ReactNode; [k: string]: any }) {
  const tecla = (ev: KeyboardEvent<HTMLDivElement>) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === ev.currentTarget) { ev.preventDefault(); onClick(); }
  };
  return <div className={className} tabIndex={0} role="button" onClick={onClick} onKeyDown={tecla} {...resto}>{children}</div>;
}

function ItemSessao({ s, atual }: { s: any; atual: boolean }) {
  const router = useRouter();
  const { toast } = useAcoes();
  const [armado, setArmado] = useState(false); // apagar em dois cliques, sem diálogo do navegador
  useEffect(() => { if (!armado) return; const t = setTimeout(() => setArmado(false), 3000); return () => clearTimeout(t); }, [armado]);
  const apagar = async (ev: MouseEvent) => {
    ev.preventDefault(); ev.stopPropagation();
    if (!armado) { setArmado(true); return; }
    try { await api('DELETE', `/api/sessoes/${s.id}`); if (atual) router.push('/'); } catch (x: any) { toast(x.message); }
  };
  const ag = s.agentesAtivos || 0;
  const ocupada = ['trabalhando', 'esperando'].includes(s.status);
  const classePonto = ag && !ocupada ? 'rodando' : s.status;
  const pct = s.contexto?.pct;
  const nv = pct != null ? nivelCtx(pct) : '';
  const statusTxt = STATUS[s.status] || s.status;
  return (
    <Link href={`/conversa/${s.id}`} data-sid={s.id} className={`item${atual ? ' ativo' : ''}${s.status === 'esperando' ? ' precisa' : ''}`}
      title={`${s.pasta}${pct != null ? `\nContexto: ${tokens(s.contexto.usados)} de ${tokens(s.contexto.max)} (${pct}%)` : ''}${ag ? `\n${ag} agente(s) rodando` : ''}`}
      aria-label={`${s.titulo || 'Nova conversa'}: ${statusTxt}${ag ? `, ${ag} agentes rodando` : ''}`} aria-current={atual ? 'page' : undefined}>
      <span className={`ponto ${classePonto}`} aria-hidden="true" />
      <span className="t">{s.jorel ? "🤠 " : ""}{s.titulo || 'Nova conversa'}</span>
      <span className="q">{quando(s.atualizada)}</span>
      <span className="s">
        <span className="txt">{`${nomePasta(s.pasta)} · ${statusTxt}`}</span>
        {ag ? <span className="ag-tag">{`${ag} agente${ag > 1 ? 's' : ''} rodando`}</span> : null}
        {s.pc?.ativo ? <span className="pc-tag">🖱 PC</span> : null}
        {nv ? <span className={`ctx-tag ${nv}`} title="Contexto da conversa">{`ctx ${Math.round(pct)}%`}</span> : null}
      </span>
      {pct != null ? <span className={`ctx-fio ${nv}`} aria-hidden="true"><i style={{ width: `${Math.min(100, pct)}%` }} /></span> : null}
      <button type="button" className={`apagar-item${armado ? ' armado' : ''}`} onClick={apagar}
        title={armado ? 'Clique de novo para apagar' : 'Apagar conversa'} aria-label={armado ? 'Confirmar: apagar conversa' : 'Apagar conversa'}>
        {armado ? 'apagar?' : '✕'}
      </button>
    </Link>
  );
}

function ItemAgente({ s }: { s: any }) {
  const agenteUrl = useSearchParams().get('agente');
  const statusTxt = STATUS[s.status] || s.status;
  const titulo = String(s.titulo || 'Agente').replace(/^🤖\s*/, '');
  return (
    <Link href={`/conversa/${s.pai}?agente=${s.id}`} data-agente={s.id} className={`item agente${agenteUrl === s.id ? ' ativo' : ''}${s.status === 'esperando' ? ' precisa' : ''}`}
      title={`${titulo}
${statusTxt}`} aria-label={`Agente ${titulo}: ${statusTxt}`} aria-current={agenteUrl === s.id ? 'page' : undefined}>
      <span className={`ponto ${s.status === 'fila' ? 'nova' : s.status}`} aria-hidden="true" />
      <span className="t">{titulo}</span>
      <span className="q">{quando(s.atualizada)}</span>
    </Link>
  );
}

function ItemVigia({ v }: { v: any }) {
  const e = useEstado();
  const { recarregar, toast } = useAcoes();
  const router = useRouter();
  const acao = (rota: string, metodo = 'POST') => (ev: MouseEvent) => {
    ev.stopPropagation();
    api(metodo, `/api/vigias/${v.id}${rota}`).then(() => recarregar()).catch((x) => toast(x.message));
  };
  const proxima = v.estado !== 'ativo' ? v.estado : v.tipo === 'script' ? 'contínuo' : `checa ${quandoFuturo(v.proxima)}`;
  return (
    <Clicavel className={`item vigia ${v.estado}`} title={`${v.situacao}${v.entao ? `\n\nEntão: ${v.entao}` : ''}`}
      onClick={() => { if (v.conversa && e.sessoes[v.conversa]) router.push(`/conversa/${v.conversa}`); }}>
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
    </Clicavel>
  );
}

function Uso() {
  const e = useEstado();
  const { abrirModal } = useAcoes();
  const u = e.uso;
  const outras = (e.limites?.ias || []).filter((it: any) => it.id !== 'claude' && it.conectado);
  const temOutras = (e.limites?.ias || []).some((it: any) => it.conectado);
  if (!u && !temOutras) return null;

  let classe = 'uso';
  let resumo: ReactNode;
  if (!u) {
    resumo = (<>
      <span className="uso-cab"><span>Limites das IAs</span></span>
      <span className="janela">Claude: sem leitura da assinatura agora</span>
    </>);
  } else {
    const l = e.limite;
    const fim = l ? paraMs(l.resetsAt) : null;
    const lim = l && ['allowed_warning', 'rejected'].includes(l.status) && !(fim && fim < Date.now()) ? l : null;
    const pior = (u.janelas || []).map(nivelJanela).reduce((a: string, n: string) => (n === 'critico' || a === 'critico' ? 'critico' : n === 'aviso' || a === 'aviso' ? 'aviso' : 'normal'), 'normal');
    classe = `uso${lim?.status === 'rejected' ? ' bloqueado' : lim || pior !== 'normal' ? ' alerta' : ''}`;
    const janelas = (u.janelas || []).slice(0, 3);
    resumo = (<>
      <span className="uso-cab"><span>Assinatura</span><span className="plano">{u.plano || ''}</span></span>
      {lim ? <span className="uso-alerta">{lim.status === 'rejected' ? `■ Limite atingido${lim.resetsAt ? ` · ${emQuanto(lim.resetsAt)}` : ''}` : '▲ Perto do limite'}</span> : null}
      {janelas.length ? janelas.map((j: any, i: number) => <LinhaJanela key={i} j={j} />)
        : <span className="janela">{u.disponivel ? 'Sem limites informados' : 'Limites indisponíveis'}</span>}
    </>);
  }
  return (
    <div className={classe}>
      <button className="uso-resumo" aria-haspopup="dialog" aria-expanded={e.ui.modal === 'limites'} aria-controls="modal-limites"
        title="Limites das IAs (clique para ver Claude, Codex e Gemini)" onClick={() => abrirModal('limites')}>{resumo}</button>
      {outras.length ? (
        <button className="uso-outras" type="button" title="Limites do Codex e do Gemini" onClick={() => abrirModal('limites')}>
          {outras.map((it: any) => {
            const j = (it.janelas || []).find((x: any) => x.pct != null);
            const nv = it.bloqueado ? 'critico' : j ? nivelLimite(j) : 'normal';
            const txt = it.bloqueado ? 'limite' : j ? `${Math.round(j.pct)}%` : `${it.hoje?.execucoes || 0} hoje`;
            return (
              <span key={it.id} className={`mini-lim nivel-${nv}`} title={`${it.nome}: ${j ? `${j.rotulo} ${Math.round(j.pct)}%` : txt}`}>
                <span>{it.nome}</span><b>{txt}</b>
              </span>
            );
          })}
        </button>
      ) : null}
    </div>
  );
}

export function Lateral() {
  const e = useEstado();
  const { abrirModal } = useAcoes();
  const pathname = usePathname();
  const router = useRouter();
  const [filtro, setFiltro] = useState('');
  const [aberta, setAberta] = useState(false);
  const campoFiltro = useRef<HTMLInputElement>(null);
  const [arquivadasAbertas, setArquivadasAbertas] = useState(false);

  const idConversa = pathname.match(/^\/conversa\/([^/]+)/)?.[1];
  const idTerminal = pathname.match(/^\/terminal\/([^/]+)/)?.[1];

  // gaveta: fecha ao navegar; abre pelos botões ☰ (.btn-lateral) das páginas
  useEffect(() => { setAberta(false); }, [pathname]);
  useEffect(() => {
    document.body.classList.toggle('lateral-aberta', aberta);
    if (aberta && !window.matchMedia('(pointer: coarse)').matches) campoFiltro.current?.focus();
    return () => document.body.classList.remove('lateral-aberta');
  }, [aberta]);
  useEffect(() => {
    const clique = (ev: globalThis.MouseEvent) => { if ((ev.target as Element | null)?.closest?.('.btn-lateral')) setAberta(true); };
    const tecla = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && document.body.classList.contains('lateral-aberta') && !e.ui.modal) { setAberta(false); return; }
      if (ev.altKey && ev.key.toLowerCase() === 'q') { ev.preventDefault(); router.push('/quadro'); return; }
      if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
        ev.preventDefault();
        const itens = [...document.querySelectorAll<HTMLElement>('#lista .item[data-sid]')]
          .filter((x) => x.offsetParent || !window.matchMedia('(min-width: 901px)').matches);
        if (!itens.length) return;
        const i = itens.findIndex((x) => x.dataset.sid === idConversa);
        const dir = ev.key === 'ArrowUp' ? -1 : 1;
        const prox = itens[(i + dir + itens.length) % itens.length] || itens[0];
        router.push(`/conversa/${prox.dataset.sid}`);
      }
    };
    document.addEventListener('click', clique);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', clique); document.removeEventListener('keydown', tecla); };
  }, [e.ui.modal, idConversa, router]);

  const f = filtro.toLowerCase();
  const filhosDe: Record<string, any[]> = {};
  for (const s of Object.values<any>(e.sessoes)) {
    if (s.pai && e.sessoes[s.pai]) (filhosDe[s.pai] ||= []).push(s);
  }
  for (const l of Object.values(filhosDe)) l.sort((a, b) => (a.criada || 0) - (b.criada || 0));
  const todas = Object.values<any>(e.sessoes).sort((a, b) => b.atualizada - a.atualizada)
    .filter((s) => !(s.pai && e.sessoes[s.pai]))
    .filter((s) => !f || `${s.titulo} ${s.pasta}`.toLowerCase().includes(f));
  const precisa = todas.filter((s) => !s.arquivada && s.status === 'esperando');
  const ativas = todas.filter((s) => !s.arquivada && s.status !== 'esperando');
  const arquivadas = todas.filter((s) => s.arquivada);
  const term = e.terminal.filter((s) => !f || `${s.pedido} ${s.pasta}`.toLowerCase().includes(f));
  const vigias = e.vigias
    .filter((v) => ['ativo', 'pausado', 'erro'].includes(v.estado) || Date.now() - (v.disparos?.slice(-1)[0]?.t || 0) < 6 * 3600 * 1000)
    .filter((v) => !f || `${v.titulo} ${v.entao}`.toLowerCase().includes(f))
    .sort((a, b) => (a.estado === 'ativo' ? 0 : 1) - (b.estado === 'ativo' ? 0 : 1) || b.criado - a.criado);

  const nAgentes = Object.values<any>(e.sessoes).reduce((t, s) => t + (s.agentesAtivos || 0), 0);
  const nConvs = Object.values<any>(e.sessoes).filter((s) => s.agentesAtivos).length;
  const nQuadro = e.tarefas.filter((t) => t.coluna === 'rodando' || t.coluna === 'revisao').length;

  const itemComAgentes = (s: any) => (
    <Fragment key={s.id}>
      <ItemSessao s={s} atual={s.id === idConversa} />
      {filhosDe[s.id]?.length ? (
        <div className="arvore-agentes">
          <Suspense fallback={null}>{filhosDe[s.id].map((a) => <ItemAgente key={a.id} s={a} />)}</Suspense>
        </div>
      ) : null}
    </Fragment>
  );

  const abrirComGaveta = (nome: 'limites' | 'contas' | 'celular') => { setAberta(false); abrirModal(nome); };

  return (
    <>
      <aside id="lateral" aria-label="Conversas">
        <div className="marca">
          <span className="logo" aria-hidden="true">›<i /></span><b>dev-area</b>
          <AlternarTema />
          <Link href="/?nova=1" className="primario pequeno btn-nova" role="button" title="Nova conversa">+ Nova</Link>
        </div>
        <div className="busca">
          <input ref={campoFiltro} id="filtro" type="search" placeholder="Buscar conversas…" autoComplete="off" aria-label="Buscar conversas"
            value={filtro} onChange={(ev) => setFiltro(ev.target.value)} />
          <button type="button" className="atalho-paleta" title="Buscar e fazer qualquer coisa (Ctrl+K)" aria-label="Buscar e fazer qualquer coisa"
            onClick={() => abrirModal('paleta')}><kbd>Ctrl K</kbd></button>
        </div>
        <Link href="/quadro" className={`nav-quadro${pathname === '/quadro' ? ' ativo' : ''}`} title="Quadro de tarefas (Alt+Q)">
          <span aria-hidden="true">▦</span> Quadro de tarefas <span>{nQuadro ? String(nQuadro) : ''}</span>
        </Link>
        <Link href="/trilha" className={`nav-quadro nav-trilha${pathname === '/trilha' ? ' ativo' : ''}`} title="Trilha de auditoria: o que a Taylor, as conversas e os vigias fizeram">
          <span aria-hidden="true">≋</span> Trilha de auditoria <span />
        </Link>
        <Link href="/uso" className={`nav-quadro nav-trilha${pathname === '/uso' ? ' ativo' : ''}`} title="Gasto de tokens por conversa e por agente, e as janelas de 5 h e da semana">
          <span aria-hidden="true">◔</span> Gasto de tokens <span />
        </Link>
        <Link href="/mcp" className={`nav-quadro nav-trilha${pathname === '/mcp' ? ' ativo' : ''}`} title="MCPs: integrações que a Taylor, os agentes e o Jorel podem usar">
          <span aria-hidden="true">⌘</span> MCPs <span />
        </Link>
        {(nAgentes || pathname === '/agentes') ? (
          <Link href="/agentes" className="agentes-global" title="Ver todos os agentes (fechar a janela não para os agentes: o servidor continua)">
            <span className={`ponto ${nAgentes ? 'rodando' : 'concluido'}`} aria-hidden="true" />
            <span>
              <b>{nAgentes ? `${nAgentes} agente${nAgentes > 1 ? 's' : ''} rodando` : 'Nenhum agente rodando'}</b>
              {nAgentes ? ` em ${nConvs} conversa${nConvs > 1 ? 's' : ''}` : ''}
              <small>Fechar a janela não para nada</small>
            </span>
            <span className="seta" aria-hidden="true">→</span>
          </Link>
        ) : null}
        <nav id="lista" aria-label="Lista de conversas">
          {precisa.length ? <>
            <div className="grupo-titulo chama">{`◆ Precisa de você (${precisa.length})`}</div>
            {precisa.map(itemComAgentes)}
          </> : null}
          {vigias.length ? <>
            <div className="grupo-titulo">{`Vigiando (${vigias.filter((v) => v.estado === 'ativo').length})`}</div>
            {vigias.map((v) => <ItemVigia key={v.id} v={v} />)}
          </> : null}
          <div className="grupo-titulo">Conversas</div>
          {ativas.length ? ativas.map(itemComAgentes)
            : <div className="vazio-lista">Nenhuma ainda. Comece uma nova.</div>}
          {term.length ? <>
            <div className="grupo-titulo">No terminal</div>
            {term.map((s) => (
              <Link key={s.sid} href={`/terminal/${s.sid}`} className={`item${s.sid === idTerminal ? ' ativo' : ''}`} title={s.pasta}>
                <span className={`ponto ${s.status}`} aria-hidden="true" />
                <span className="t">{s.pedido || nomePasta(s.pasta)}</span>
                <span className="q">{quando(s.t)}</span>
                <span className="s">
                  <span className="txt">{`${nomePasta(s.pasta)} · ${STATUS[s.status]}`}</span>
                  {s.agentes ? <span className="ag-tag">{`${s.agentes} agente(s)`}</span> : null}
                </span>
              </Link>
            ))}
          </> : null}
          {arquivadas.length ? (
            <details open={arquivadasAbertas} onToggle={(ev) => setArquivadasAbertas((ev.target as HTMLDetailsElement).open)}>
              <summary className="grupo-titulo">{`Arquivadas (${arquivadas.length})`}</summary>
              {arquivadas.map(itemComAgentes)}
            </details>
          ) : null}
        </nav>

        <Uso />
        <AvisoAtualizacao />
        <div className="rodape-lateral">
          <span className={`conexao ${e.conectado ? 'on' : e.carregado ? 'off' : ''}`} role="status" aria-live="polite">
            <i /><span>{e.conectado ? 'ao vivo' : e.carregado ? 'sem conexão' : 'conectando…'}</span>
          </span>
          <button className="fantasma pequeno" title="Contas das IAs (Claude, Codex, Gemini)" onClick={() => abrirComGaveta('contas')}>🔑 Contas</button>
          {e.local ? <button className="fantasma pequeno" title="Usar a tela pelo celular, na rede local" onClick={() => abrirComGaveta('celular')}>📱 Celular</button> : null}
          <span>{e.versao ? `tela ${e.versao}` : ''}</span>
        </div>
      </aside>
      {aberta ? <div id="veu" onClick={() => setAberta(false)} /> : null}
      <Paleta />
    </>
  );
}
