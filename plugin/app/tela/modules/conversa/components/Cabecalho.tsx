'use client';
// Cabeçalho da conversa: título editável, status, branch/pasta, medidor de contexto, mudanças, auto merge,
// preview, vigiar e menu de ações (porta da seção "cabeçalho" de web/app.js).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { horaCurta } from '../../../lib/formatacao';
import { STATUS } from '../../../lib/tipos';
import { GavetaDiff, type Comentario } from './GavetaDiff';
import { MedidorContexto } from './MedidorContexto';
import { MenuAcoes } from './MenuAcoes';
import { Preview } from './Preview';

export function Cabecalho({ sessaoId }: { sessaoId: string }) {
  const estado = useEstado();
  const { abrirModal, toast } = useAcoes();
  const s = estado.sessoes[sessaoId];
  const [titulo, setTitulo] = useState('');
  const [diff, setDiff] = useState<any>(null);
  const [gaveta, setGaveta] = useState(false);
  const [comentarios, setComentarios] = useState<Comentario[]>([]);
  const inputTitulo = useRef<HTMLInputElement>(null);

  useEffect(() => { if (document.activeElement !== inputTitulo.current) setTitulo(s?.titulo || 'Nova conversa'); }, [s?.titulo, sessaoId]);
  useEffect(() => { setDiff(null); setGaveta(false); setComentarios([]); }, [sessaoId]);

  const temGit = !!s?.temGit;
  const atualizarDiff = useCallback(async () => {
    if (!temGit) return;
    try { const { diff: d } = await api('GET', `/api/sessoes/${sessaoId}/diff`); setDiff(d); } catch { /* sem diff agora */ }
  }, [sessaoId, temGit]);
  // atualiza ao abrir e quando o status muda (ex.: terminou de responder)
  useEffect(() => { atualizarDiff(); }, [atualizarDiff, s?.status]);

  const enviarTexto = useCallback(async (texto: string) => {
    await api('POST', `/api/sessoes/${sessaoId}/mensagens`, { texto, anexos: [] }).catch((e) => toast(e.message, 5000));
  }, [sessaoId, toast]);

  const autoMerge = useCallback(async () => {
    const metodo = localStorage.getItem('metodoMerge') || 'merge';
    try {
      const r = await api('POST', `/api/sessoes/${sessaoId}/automerge`, { metodo });
      if (r.semPr) toast('Ainda não tem PR: pedi pro Claude abrir e ligar o auto merge.', 6000);
      else if (r.estado === 'disparou') toast(`PR #${r.pr}: ${String(r.situacao).split('\n')[0]}`, 7000);
      else toast(`Auto merge ligado no PR #${r.pr}: mergeio sozinho quando aprovarem e o CI passar.`, 7000);
    } catch (e: any) { toast(e.message, 6000); }
  }, [sessaoId, toast]);

  const removerWorktree = useCallback(async () => {
    const r = await api('DELETE', `/api/sessoes/${sessaoId}/worktree`);
    toast(r.branchApagada ? 'Worktree e branch removidas' : 'Worktree removida (a branch ficou: tem commits próprios)', 6000);
    setGaveta(false);
  }, [sessaoId, toast]);

  const acaoLimite = (acao: string) => api('POST', `/api/sessoes/${sessaoId}/limite`, { acao }).catch((e) => toast(e.message));

  if (!s) return <header id="cab" />;

  const ag = s.agentesAtivos || 0;
  const wt = s.worktree && !s.worktree.removida ? s.worktree : null;
  const nVigias = (estado.vigias || []).filter((v: any) => v.conversa === s.id && v.estado === 'ativo').length;
  const mudancasVisivel = temGit && !s.worktree?.removida;
  const nMud = diff?.totais?.arquivos || 0;
  const outrasContas = ((estado.contas || {})[s.ia || 'claude'] || []).filter((c: any) => (c.id || null) !== (s.conta || null)).slice(0, 3);

  return (
    <>
      <header id="cab">
        <button type="button" className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button>
        <div className="cab-titulo">
          <input id="titulo" ref={inputTitulo} spellCheck={false} aria-label="Título da conversa (editável)" value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            onBlur={(e) => { if (e.target.value !== (s.titulo || 'Nova conversa')) api('PATCH', `/api/sessoes/${s.id}`, { titulo: e.target.value }).catch((x) => toast(x.message)); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <div className="cab-sub">
            <span id="cab-status" className={s.status}>
              <span className={`ponto ${s.status}`} aria-hidden="true" />
              {STATUS[s.status] || s.status}
              {ag ? <span className="ag-tag" style={{ color: 'var(--ciano)' }}>{`· ${ag} agente${ag > 1 ? 's' : ''} rodando`}</span> : null}
              {s.status === 'limite' ? (
                <span className="cab-limite">
                  {` · volta às ${horaCurta(s.retomarEm)} `}
                  <button type="button" className="mini" title="Tenta continuar já (se o limite ainda não voltou, volta a esperar)" onClick={() => acaoLimite('agora')}>Retomar agora</button>
                  <button type="button" className="mini" title="Não continuar sozinho" onClick={() => acaoLimite('cancelar')}>Cancelar</button>
                  {outrasContas.map((c: any) => (
                    <button type="button" key={c.id || '0'} className="mini primario" title="Troca para esta conta e continua agora, na mesma sessão" onClick={async () => {
                      try {
                        await acaoLimite('cancelar');
                        await api('PATCH', `/api/sessoes/${s.id}`, { conta: c.id || '0' });
                        await api('POST', `/api/sessoes/${s.id}/mensagens`, { texto: `Continue de onde parou (troquei para a conta ${c.nome}).` });
                      } catch (x: any) { toast(x.message, 6000); }
                    }}>{`Continuar com ${c.nome}`}</button>
                  ))}
                </span>
              ) : null}
            </span>
            {s.pc?.ativo ? (
              <span className="pc-tag">
                🖱 controlando o PC
                <button type="button" className="mini perigo" title="Interrompe a resposta e bloqueia o controle do PC até a próxima mensagem"
                  onClick={() => api('POST', `/api/sessoes/${sessaoId}/pc`, { acao: 'parar' }).then(() => toast('Controle do PC parado')).catch((x) => toast(x.message, 5000))}>⏹ parar controle</button>
              </span>
            ) : null}
            <span id="cab-branch" className="mono cab-branch" title={wt ? `Worktree isolada: branch ${wt.branch}, criada a partir de ${wt.base}` : ''}>{wt ? `⑂ ${wt.branch} ← ${wt.base}` : ''}</span>
            <span id="cab-pasta" className="mono" title={s.pasta}>{s.pasta}</span>
          </div>
        </div>
        <div className="cab-acoes">
          <MedidorContexto sessao={s} />
          {mudancasVisivel ? (
            <button type="button" className="pequeno" title="Ver e revisar o que esta conversa mudou" onClick={() => { setGaveta(true); atualizarDiff(); }}>
              <span aria-hidden="true">±</span> Mudanças
              {nMud ? (
                <span className="n-mud"><b>{nMud}</b><span className="add">{` +${diff.totais.add}`}</span><span className="del">{` −${diff.totais.del}`}</span></span>
              ) : null}
            </button>
          ) : null}
          {mudancasVisivel ? (
            <button type="button" className="pequeno" title="Mergeia o PR agora se estiver pronto; senão mergeia sozinho quando aprovarem e o CI passar" onClick={autoMerge}>
              <span aria-hidden="true">⇢</span> Auto merge
            </button>
          ) : null}
          <Preview sessaoId={s.id} enviarTexto={enviarTexto} />
          <button type="button" className="pequeno" title="Ficar de olho em algo e agir quando acontecer" onClick={() => abrirModal('vigia', { conversa: s.id })}>
            <span aria-hidden="true">◎</span> Vigiar{nVigias ? <span>{nVigias}</span> : null}
          </button>
        </div>
        <MenuAcoes sessao={s} renomear={() => inputTitulo.current?.focus()} autoMerge={autoMerge} removerWorktree={removerWorktree} />
      </header>
      {gaveta ? (
        <GavetaDiff sessao={s} diff={diff} comentarios={comentarios} setComentarios={(fn) => setComentarios(fn)}
          aoAtualizar={atualizarDiff} aoDescartado={(d) => setDiff(d)} fechar={() => setGaveta(false)}
          enviarTexto={enviarTexto} autoMerge={autoMerge} removerWorktree={removerWorktree} />
      ) : null}
    </>
  );
}
