'use client';
// Gaveta de mudanças: arquivos, diff com comentários por linha, descartar e enviar pro Claude
// (porta da seção "mudanças (diff), checkpoints, worktree, auto merge" de web/app.js).
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';

export type Comentario = { arquivo: string; linha: number; tipo: string; trecho: string; texto: string };
type LinhaDiff = { tipo: 'ctx' | 'add' | 'del' | 'hunk' | 'info'; velho?: number; novo?: number; texto: string };

// diff unificado -> [{caminho, linhas}]
export function parseDiff(texto: string): { caminho: string; linhas: LinhaDiff[] }[] {
  const arquivos: { caminho: string; linhas: LinhaDiff[] }[] = [];
  let atual: { caminho: string; linhas: LinhaDiff[] } | null = null;
  let velho = 0; let novo = 0;
  for (const linha of String(texto || '').split('\n')) {
    if (linha.startsWith('diff --git ')) {
      const m = linha.match(/^diff --git a\/(.*) b\/(.*)$/);
      atual = { caminho: m ? m[2] : linha.slice(11), linhas: [] };
      arquivos.push(atual);
      continue;
    }
    if (!atual) continue;
    if (linha.startsWith('+++ ')) { const c = linha.slice(4).replace(/^b\//, ''); if (c !== '/dev/null') atual.caminho = c; continue; }
    if (linha.startsWith('--- ') || /^(index |new file|deleted file|similarity|rename |old mode|new mode)/.test(linha)) continue;
    if (linha.startsWith('Binary files')) { atual.linhas.push({ tipo: 'info', texto: 'arquivo binário' }); continue; }
    const h = linha.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (h) { velho = Number(h[1]); novo = Number(h[2]); atual.linhas.push({ tipo: 'hunk', texto: linha }); continue; }
    if (linha.startsWith('+')) atual.linhas.push({ tipo: 'add', novo: novo++, texto: linha.slice(1) });
    else if (linha.startsWith('-')) atual.linhas.push({ tipo: 'del', velho: velho++, texto: linha.slice(1) });
    else if (linha.startsWith(' ')) atual.linhas.push({ tipo: 'ctx', velho: velho++, novo: novo++, texto: linha.slice(1) });
    else if (linha.startsWith('\\')) atual.linhas.push({ tipo: 'info', texto: linha.slice(2) });
  }
  return arquivos;
}

const cssId = (s: string) => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');

// botão com confirmação em 2 cliques (sem diálogo do navegador)
export function BotaoConfirmar({ rotulo, pergunta, acao }: { rotulo: string; pergunta: string; acao(): Promise<void> }) {
  const { toast } = useAcoes();
  const [armado, setArmado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!armado) return undefined;
    const t = setTimeout(() => setArmado(false), 4000);
    return () => clearTimeout(t);
  }, [armado]);
  return (
    <button type="button" className="perigo pequeno" title={pergunta} disabled={ocupado} onClick={async (e) => {
      e.stopPropagation();
      if (!armado) { setArmado(true); return; }
      setArmado(false); setOcupado(true);
      try { await acao(); } catch (x: any) { toast(x.message, 5000); } finally { setOcupado(false); }
    }}>{armado ? 'Confirmar?' : rotulo}</button>
  );
}

type Props = {
  sessao: any;
  diff: any;
  comentarios: Comentario[];
  setComentarios(fn: (c: Comentario[]) => Comentario[]): void;
  aoAtualizar(): Promise<void>;
  aoDescartado(diff: any): void;
  fechar(): void;
  enviarTexto(texto: string): Promise<void>;
  autoMerge(): Promise<void>;
  removerWorktree(): Promise<void>;
};

export function GavetaDiff({ sessao, diff: d, comentarios, setComentarios, aoAtualizar, aoDescartado, fechar, enviarTexto, autoMerge, removerWorktree }: Props) {
  const { toast } = useAcoes();
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState('');
  const botaoFechar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.body.classList.add('com-gaveta');
    botaoFechar.current?.focus();
    return () => document.body.classList.remove('com-gaveta');
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) fechar(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [fechar]);

  const arquivos = d?.repo ? parseDiff(d.texto) : [];
  const n = comentarios.length;
  const wt = sessao?.worktree && !sessao.worktree.removida ? sessao.worktree : null;

  const salvar = (arquivo: string, l: LinhaDiff) => {
    const texto = rascunho.trim();
    if (texto) setComentarios((c) => [...c, { arquivo, linha: (l.novo ?? l.velho) as number, tipo: l.tipo, trecho: l.texto.trim().slice(0, 120), texto }]);
    setEditando(null); setRascunho('');
  };

  const enviar = async () => {
    if (!n) return;
    const linhas = comentarios.map((c) => `- \`${c.arquivo}\` linha ${c.linha}${c.tipo === 'del' ? ' (removida)' : ''} — \`${c.trecho}\`: ${c.texto}`);
    await enviarTexto(`Revisei as mudanças. Ajuste isto:\n${linhas.join('\n')}`);
    setComentarios(() => []);
    fechar();
  };

  const linhaTabela = (arquivo: string, l: LinhaDiff, i: number): ReactNode => {
    if (l.tipo === 'hunk' || l.tipo === 'info') return <tr key={i} className={`gd-${l.tipo}`}><td colSpan={3} className="mono">{l.texto}</td></tr>;
    const num = l.novo ?? l.velho;
    const chave = `${arquivo}:${i}`;
    const coment = comentarios.filter((c) => c.arquivo === arquivo && c.linha === num && c.tipo === l.tipo);
    const abrir = () => { setEditando(chave); setRascunho(''); };
    return (
      <Fragment key={i}>
        <tr className={`gd-${l.tipo}${coment.length ? ' com-coment' : ''}`} title="Clique para comentar esta linha" tabIndex={0}
          onClick={abrir} onKeyDown={(e) => { if (e.key === 'Enter') abrir(); }}>
          <td className="gd-num">{l.velho ?? ''}</td>
          <td className="gd-num">{l.novo ?? ''}</td>
          <td className="gd-cod mono">{`${l.tipo === 'add' ? '+' : l.tipo === 'del' ? '−' : ' '} ${l.texto}`}</td>
        </tr>
        {coment.map((c, j) => (
          <tr className="gd-coment" key={`c${j}`}><td colSpan={3}><div className="gd-c">
            <span>{`💬 ${c.texto}`}</span>
            <button type="button" className="fantasma pequeno" aria-label="Remover comentário" onClick={() => setComentarios((lista) => lista.filter((x) => x !== c))}>✕</button>
          </div></td></tr>
        ))}
        {editando === chave ? (
          <tr className="gd-editor"><td colSpan={3}>
            <textarea rows={2} autoFocus value={rascunho} placeholder="O que mudar aqui? (Enter salva, Esc cancela)" onChange={(e) => setRascunho(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); salvar(arquivo, l); }
                if (e.key === 'Escape') { e.stopPropagation(); setEditando(null); }
              }} />
            <div className="botoes">
              <button type="button" className="primario pequeno" onClick={() => salvar(arquivo, l)}>Comentar</button>
              <button type="button" className="pequeno" onClick={() => setEditando(null)}>Cancelar</button>
            </div>
          </td></tr>
        ) : null}
      </Fragment>
    );
  };

  return (
    <aside id="gaveta-diff" className="gaveta-diff" role="dialog" aria-label="Mudanças da conversa">
      <header className="gd-cab">
        <div>
          <b>Mudanças</b>{' '}
          <span className="sub">{d?.totais ? `${d.totais.arquivos} arquivo${d.totais.arquivos === 1 ? '' : 's'} · +${d.totais.add} −${d.totais.del}` : 'carregando…'}</span>
          <div id="gd-base" className="sub mono">
            {sessao?.worktree ? `${sessao.worktree.branch} ← ${sessao.worktree.base}` : d?.base ? `desde ${d.base.slice(0, 8)} (início da conversa)` : ''}
          </div>
        </div>
        <div className="gd-acoes">
          {n ? <button type="button" className="primario pequeno" onClick={() => enviar().catch((x) => toast(x.message))}>{`Enviar ${n} comentário${n === 1 ? '' : 's'} pro Claude`}</button> : null}
          <button type="button" className="pequeno" title="Atualizar" onClick={() => aoAtualizar()}>↻</button>
          <button type="button" className="fantasma pequeno" aria-label="Fechar" ref={botaoFechar} onClick={fechar}>✕</button>
        </div>
      </header>
      <div className="gd-corpo">
        <nav className="gd-arquivos">
          {d && !d.arquivos?.length ? <p className="sub">{d.removida ? 'Worktree removida.' : 'Nada mudou ainda.'}</p> : null}
          {(d?.arquivos || []).map((f: any) => (
            <div className="gd-arq" key={f.caminho}>
              <button type="button" className="gd-arq-nome" title={f.caminho}
                onClick={() => document.getElementById(`gd-f-${cssId(f.caminho)}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
                <span className={`gd-st st-${f.status === '?' ? 'A' : f.status}`}>{f.status === '?' ? 'A' : f.status}</span>
                <span className="mono">{f.caminho}</span>
                <span className="gd-n"><span className="add">{`+${f.add || 0}`}</span>{' '}<span className="del">{`−${f.del || 0}`}</span></span>
              </button>
              <BotaoConfirmar rotulo="Descartar" pergunta={`Descartar mudanças em ${f.caminho}?`} acao={async () => {
                const r = await api('POST', `/api/sessoes/${sessao.id}/descartar`, { caminho: f.caminho });
                aoDescartado(r.diff);
                toast(`${f.caminho}: mudanças descartadas`);
              }} />
            </div>
          ))}
        </nav>
        <div className="gd-diff">
          {arquivos.map((a) => (
            <section className="gd-file" id={`gd-f-${cssId(a.caminho)}`} key={a.caminho}>
              <h4 className="mono">{a.caminho}</h4>
              <table className="gd-tab"><tbody>{a.linhas.map((l, i) => linhaTabela(a.caminho, l, i))}</tbody></table>
            </section>
          ))}
          {d?.truncado ? <p className="sub">Diff grande demais: mostrando só o começo.</p> : null}
          {d?.novosOmitidos ? <p className="sub">{`+${d.novosOmitidos} arquivos novos sem conteúdo aqui.`}</p> : null}
        </div>
      </div>
      <footer className="gd-rodape">
        <span className="sub">Clique numa linha para comentar. Os comentários vão juntos pro Claude.</span>
        <span className="gd-acoes">
          <button type="button" className="pequeno" onClick={() => enviarTexto('Abre um PR com estas mudanças.')}>Abrir PR</button>
          <button type="button" className="pequeno" onClick={() => autoMerge()}>⇢ Auto merge</button>
          {wt ? <BotaoConfirmar rotulo="Remover worktree" pergunta="Remover a worktree? (a branch fica se tiver commits)" acao={removerWorktree} /> : null}
        </span>
      </footer>
    </aside>
  );
}
