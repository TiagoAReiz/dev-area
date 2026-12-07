'use client';
// Página Nova conversa (porta a tela #inicio de index.html e irInicio/definirPastaNova/checarWorktree/enviar de web/app.js).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { EFFORTS, IAS_OPCOES, MODELOS, MODOS } from '../../../lib/tipos';
import { SeletorProjeto } from '../../../components/SeletorProjeto';
import { Botao } from '../../../components/Botao';
import { Compositor } from '../../../components/compositor/Compositor';
import { Recentes } from './Recentes';
import { CHAVE_PROJETO_CRIADO, EVENTO_PROJETO_CRIADO, type ProjetoCriado } from './ModalProjetoNovo';

const ler = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem storage */ } };
const focarSemTeclado = () => {
  if (!window.matchMedia('(pointer: coarse)').matches) document.getElementById('entrada')?.focus();
};

export function NovaConversa() {
  const router = useRouter();
  const { toast, abrirModal, carregarSessao } = useAcoes();
  const [pasta, setPasta] = useState('');
  const [ia, setIa] = useState('claude');
  const [modelo, setModelo] = useState('');
  const [effort, setEffort] = useState('');
  const [modo, setModo] = useState('default');
  const [ehGit, setEhGit] = useState(false);
  const [worktree, setWorktree] = useState(true);
  const [pronto, setPronto] = useState(false);
  const sessaoCriada = useRef<string | null>(null);
  const dados = useRef({ pasta, ia, modelo, effort, modo, ehGit, worktree });
  dados.current = { pasta, ia, modelo, effort, modo, ehGit, worktree };

  // redireciona os links antigos (#quadro, #agentes, #<id da conversa>) e lembra as últimas escolhas
  useEffect(() => {
    const h = window.location.hash.replace(/^#/, '');
    if (h === 'quadro') { router.replace('/quadro'); return; }
    if (h === 'agentes') { router.replace('/agentes'); return; }
    if (h) { router.replace(`/conversa/${encodeURIComponent(h)}`); return; }
    setModelo(ler('ultimoModelo') || '');
    setEffort(ler('ultimoEffort') || '');
    setIa(ler('ultimaIa') || 'claude');
    setModo(ler('ultimoModo') || 'default');
    setPasta(ler('ultimaPasta') || '');
    setPronto(true);
    focarSemTeclado();
  }, [router]);

  // oferece worktree quando a pasta é um repo git
  useEffect(() => {
    if (!pasta.trim()) { setEhGit(false); return; }
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const ctx = await api('GET', `/api/contexto?pasta=${encodeURIComponent(pasta.trim())}`);
        if (!vivo) return;
        setEhGit(!!ctx.branch);
        if (ctx.branch) setWorktree(ler('ultimoWorktree') !== '0');
      } catch { if (vivo) setEhGit(false); }
    }, 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [pasta]);

  const escolherPasta = useCallback((p: string) => { setPasta(p); if (p) gravar('ultimaPasta', p); }, []);

  // cria a sessão uma única vez (também usada pelo Compositor ao subir anexos antes do envio)
  const criarSessao = useCallback(async (): Promise<string | undefined> => {
    if (sessaoCriada.current) return sessaoCriada.current;
    const d = dados.current;
    const p = d.pasta.trim();
    if (!p) { toast('Escolha o projeto.'); document.querySelector<HTMLElement>('.proj-botao')?.click(); return undefined; }
    const wt = d.ehGit && d.worktree;
    if (wt) toast('Criando a worktree…');
    const claude = d.ia === 'claude';
    const { sessao } = await api('POST', '/api/sessoes', { pasta: p, ia: d.ia, modelo: claude ? d.modelo : '', modo: d.modo, worktree: wt, effort: claude ? d.effort : '' });
    gravar('ultimaIa', d.ia); gravar('ultimoEffort', d.effort); gravar('ultimaPasta', p);
    gravar('ultimoModelo', d.modelo); gravar('ultimoModo', d.modo);
    if (d.ehGit) gravar('ultimoWorktree', wt ? '1' : '0');
    sessaoCriada.current = sessao.id;
    return sessao.id as string;
  }, [toast]);

  const aoEnviar = useCallback(async (texto: string, anexos: string[], voz: boolean) => {
    const id = await criarSessao();
    if (!id) throw new Error('Escolha o projeto.');
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos, voz: voz || undefined });
    sessaoCriada.current = null;
    await carregarSessao(id).catch(() => {});
    router.push(`/conversa/${id}`);
  }, [criarSessao, carregarSessao, router]);

  // projeto novo criado pelo modal: seleciona a pasta e, se pedido, já manda o kickoff
  const aoCriarProjeto = useCallback(async () => {
    let c: ProjetoCriado | null = null;
    try { c = JSON.parse(sessionStorage.getItem(CHAVE_PROJETO_CRIADO) || 'null'); sessionStorage.removeItem(CHAVE_PROJETO_CRIADO); } catch { /* ignora */ }
    if (!c) return;
    dados.current = { ...dados.current, pasta: c.pasta };
    setPasta(c.pasta); gravar('ultimaPasta', c.pasta);
    if (c.kickoff) {
      try { await aoEnviar(c.kickoff, [], false); } catch (x: any) { toast(x.message, 4000); }
    } else focarSemTeclado();
  }, [aoEnviar, toast]);
  useEffect(() => {
    if (!pronto) return;
    void aoCriarProjeto();
    const f = () => { void aoCriarProjeto(); };
    window.addEventListener(EVENTO_PROJETO_CRIADO, f);
    return () => window.removeEventListener(EVENTO_PROJETO_CRIADO, f);
  }, [pronto, aoCriarProjeto]);

  if (!pronto) return <section id="inicio" className="visao" />;
  const claude = ia === 'claude';
  return (
    <section id="inicio" className="visao">
      <div className="barra-mini"><button type="button" className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro">
        <p className="sobre">Nova conversa</p>
        <h1>O que vamos fazer?</h1>
        <p className="sub">Peça do seu jeito. Cole print (Ctrl+V), arraste vídeo, PDF ou arquivo, e mande link.</p>
        <div className="config-nova">
          <div className="campo-pasta" title="Projeto no computador, repo do seu GitHub (clona em Documentos/Projetos) ou cole um caminho">
            <span>Projeto</span>
            <SeletorProjeto valor={pasta} aoEscolher={(p) => { escolherPasta(p.pasta); focarSemTeclado(); }} />
            <Botao variante={['fantasma', 'pequeno']} className="nova-proj" title="Criar um projeto novo: pasta, git, memória e repo no GitHub" onClick={() => abrirModal('projeto')}>+ Projeto novo</Botao>
          </div>
          <label><span>IA</span>
            <select value={ia} onChange={(e) => setIa(e.target.value)}>{IAS_OPCOES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          {claude && <label><span>Modelo</span>
            <select value={modelo} onChange={(e) => setModelo(e.target.value)}>{MODELOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}
          {claude && <label><span>Effort</span>
            <select value={effort} onChange={(e) => setEffort(e.target.value)}>{EFFORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}
          <label><span>Permissões</span>
            <select value={modo} onChange={(e) => setModo(e.target.value)}>{MODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        </div>
        {ehGit && (
          <label className="check nova-wt"><input type="checkbox" checked={worktree} onChange={(e) => setWorktree(e.target.checked)} />
            <span><b>Isolar em branch própria</b> <small className="sub">(worktree: uma cópia do repo só desta conversa; rode várias no mesmo projeto sem uma pisar na outra)</small></span></label>
        )}
        <Compositor aoEnviar={aoEnviar} garantirSessao={criarSessao} />
        <Recentes aoEscolher={(p) => { escolherPasta(p); document.getElementById('entrada')?.focus(); }} />
      </div>
    </section>
  );
}
