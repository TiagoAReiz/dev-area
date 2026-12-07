'use client';
// Projeto novo (porta abrirProjetoNovo/criarProjetoNovo de web/app.js): pasta + git + memória + repo no GitHub, depois kickoff.
// Ao terminar, avisa a página Nova conversa (evento + sessionStorage) para selecionar a pasta e mandar o kickoff.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { Modal } from '../../../components/Modal';
import { Botao } from '../../../components/Botao';
import { carregarProjetos } from '../../../components/SeletorProjeto';

export const EVENTO_PROJETO_CRIADO = 'devarea:projeto-criado';
export const CHAVE_PROJETO_CRIADO = 'devarea:projetoCriado';
export type ProjetoCriado = { pasta: string; kickoff: string | null };

export function ModalProjetoNovo({ fechar }: { args?: any; fechar(): void }) {
  const { toast } = useAcoes();
  const router = useRouter();
  const [nome, setNome] = useState('');
  const [desc, setDesc] = useState('');
  const [vis, setVis] = useState('privado');
  const [kickoff, setKickoff] = useState(true);
  const [wf, setWf] = useState('~/workfolder');
  const [problema, setProblema] = useState('');
  const [progresso, setProgresso] = useState('');
  const [criando, setCriando] = useState(false);
  const tNome = useRef<any>(null);

  useEffect(() => {
    api<{ workfolder?: string }>('GET', '/api/projetos/novo').then((r) => { if (r?.workfolder) setWf(r.workfolder); }).catch(() => {});
    return () => clearTimeout(tNome.current);
  }, []);

  const mudarNome = (v: string) => {
    const n = v.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    setNome(n);
    clearTimeout(tNome.current);
    tNome.current = setTimeout(async () => {
      const t = n.trim();
      const r = t ? await api('GET', `/api/projetos/novo?nome=${encodeURIComponent(t)}`).catch(() => null) : null;
      setProblema(r?.problema || '');
    }, 250);
  };

  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    const n = nome.trim(), d = desc.trim();
    setCriando(true); setProgresso('Criando…');
    try {
      const r = await api('POST', '/api/projetos/novo', { nome: n, descricao: d, visibilidade: vis });
      fechar();
      for (const av of r.avisos || []) toast(av, 7000);
      toast(r.repo ? `Projeto ${r.nome} criado: ${r.repo}` : `Projeto ${r.nome} criado em ${r.pasta}`, 6000);
      try { localStorage.setItem('ultimaPasta', r.pasta); } catch { /* sem storage */ }
      carregarProjetos(true).catch(() => {});
      const criado: ProjetoCriado = {
        pasta: r.pasta,
        kickoff: kickoff ? `Projeto novo "${r.nome}"${d ? ` (${d})` : ''}${r.repo ? `, repo ${r.repo}` : ''}. Use a skill dev-area:kickoff para preencher a memória do projeto ${r.nome} comigo.` : null,
      };
      sessionStorage.setItem(CHAVE_PROJETO_CRIADO, JSON.stringify(criado));
      if (window.location.pathname !== '/') router.push('/');
      else window.dispatchEvent(new Event(EVENTO_PROJETO_CRIADO));
    } catch (x: any) {
      setProgresso(x.message);
      setCriando(false);
    }
  };

  return (
    <Modal fechar={fechar} rotulo="Projeto novo">
      <form className="form-projeto" autoComplete="off" onSubmit={criar} style={{ display: 'contents' }}>
        <h3><span aria-hidden="true">✦</span> Projeto novo</h3>
        <p className="sub">Cria a pasta em <code className="mono">{wf}</code>, git com commit inicial, a memória do projeto e o repositório no GitHub. Depois abre a conversa fazendo o kickoff.</p>
        <label className="largo"><span>Nome (pasta, repo e memória)</span>
          <input className="mono" required placeholder="meu-app" pattern="[a-z0-9]+(-[a-z0-9]+)*" autoCapitalize="off" spellCheck={false}
            value={nome} onChange={(e) => mudarNome(e.target.value)} /></label>
        {problema ? <small className="texto-perigo">{problema}</small> : null}
        <label className="largo"><span>Em uma linha, o que é (opcional)</span>
          <input placeholder="Marketplace de serviços com Next.js e Supabase" value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
        <label className="largo"><span>GitHub</span>
          <select value={vis} onChange={(e) => setVis(e.target.value)}>
            <option value="privado">Repositório privado</option>
            <option value="publico">Repositório público</option>
            <option value="local">Só local (sem GitHub)</option>
          </select></label>
        <label className="check"><input type="checkbox" checked={kickoff} onChange={(e) => setKickoff(e.target.checked)} /> Começar a conversa com o kickoff (objetivo, stack, arquitetura, roadmap)</label>
        {progresso ? <p className="sub">{progresso}</p> : null}
        <div className="botoes">
          <Botao onClick={fechar}>Cancelar</Botao>
          <Botao type="submit" variante="primario" disabled={criando}>Criar projeto</Botao>
        </div>
      </form>
    </Modal>
  );
}
