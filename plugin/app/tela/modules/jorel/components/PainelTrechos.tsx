'use client';
// Painel dos trechos de código que o Jorel mostra: arquivo:linha, realce leve, diff antes/depois ("eu faria assim"), copiar e
// abrir no VS Code. Serve ao painel lateral da conversa e à rota /jorel/painel (feita para ir num iframe/webview).
import { useMemo, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { diffLinhas, realcarLinha, trechosDosEventos, type Trecho } from '../../../lib/trechos';

export function CorpoCodigo({ t }: { t: Trecho }) {
  const linhas = useMemo(() => {
    if (t.antes != null && t.depois != null) return diffLinhas(t.antes, t.depois).map((l) => ({ ...l, html: realcarLinha(l.s, t.linguagem) }));
    return String(t.codigo ?? '').split('\n').map((s) => ({ t: ' ' as const, s, html: realcarLinha(s, t.linguagem) }));
  }, [t]);
  const diff = t.antes != null && t.depois != null;
  let n = t.linha - 1; // número da linha no arquivo novo (as removidas não contam)
  return (
    <pre className={`jl-codigo${diff ? ' diff' : ''}`} tabIndex={0} aria-label={diff ? 'Diff antes e depois' : 'Trecho de código'}>
      {linhas.map((l, i) => {
        if (l.t !== '-') n++;
        return (
          <span key={i} className={`jl-l ${l.t === '+' ? 'mais' : l.t === '-' ? 'menos' : ''}`}>
            <i className="jl-n" aria-hidden="true">{l.t === '-' ? '' : n}</i>
            <i className="jl-m" aria-hidden="true">{diff ? (l.t === ' ' ? '' : l.t) : ''}</i>
            <code dangerouslySetInnerHTML={{ __html: l.html || ' ' }} />
          </span>
        );
      })}
    </pre>
  );
}

function CartaoTrecho({ t, sessaoId, novo }: { t: Trecho; sessaoId: string; novo: boolean }) {
  const { toast } = useAcoes();
  const { local } = useEstado();
  const sugestao = t.antes != null && t.depois != null;
  const textoCopia = sugestao ? String(t.depois) : String(t.codigo ?? '');
  const copiar = () => navigator.clipboard.writeText(textoCopia).then(() => toast(sugestao ? 'Sugestão copiada' : 'Trecho copiado')).catch(() => toast('Não consegui copiar'));
  const abrir = () => api('POST', '/api/vscode', { sessao: sessaoId, arquivo: t.arquivo, linha: t.linha }).then(() => toast('Abrindo no VS Code…')).catch((e) => toast(e.message, 5000));
  return (
    <article className={`jl-trecho${novo ? ' novo' : ''}`}>
      <header>
        <span className="jl-arq" title={t.arquivo}><b>{t.arquivo.split(/[\/]/).pop()}</b><small>{`:${t.linha}`}</small></span>
        {sugestao ? <span className="jl-selo">sugestão</span> : null}
      </header>
      {t.titulo ? <p className="jl-titulo">{t.titulo}</p> : null}
      <CorpoCodigo t={t} />
      {t.comentario ? <p className="jl-coment">{t.comentario}</p> : null}
      <footer>
        <button type="button" className="tl-botao" onClick={copiar}>{sugestao ? 'Copiar sugestão' : 'Copiar'}</button>
        {local ? <button type="button" className="tl-botao" onClick={abrir} title={`Abre ${t.arquivo} na linha ${t.linha} no VS Code`}>Abrir no VS Code</button> : null}
      </footer>
    </article>
  );
}

export function PainelTrechos({ sessaoId, compacto = false }: { sessaoId: string; compacto?: boolean }) {
  const e = useEstado();
  const trechos = useMemo(() => trechosDosEventos(e.eventos[sessaoId]).reverse(), [e.eventos, sessaoId]);
  return (
    <section className={`tl-painel jl-painel${compacto ? ' compacto' : ''}`} aria-label="Trechos do Jorel">
      <header><span className="tl-painel-t">Trechos</span><span className="tl-painel-n">{String(trechos.length).padStart(2, '0')}</span></header>
      <div className="tl-painel-corpo jl-lista">
        {trechos.length
          ? trechos.map((t, i) => <CartaoTrecho key={t.id} t={t} sessaoId={sessaoId} novo={i === 0} />)
          : <p className="tl-vazio">Quando o Jorel mostrar um trecho de código, ele aparece aqui, com arquivo e linha.</p>}
      </div>
    </section>
  );
}
