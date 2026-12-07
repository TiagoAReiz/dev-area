'use client';
// Preview: sobe o servidor de dev da conversa numa porta própria (porta da seção "preview" de web/app.js).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Popover } from '../../../components/Popover';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';

export function Preview({ sessaoId, enviarTexto }: { sessaoId: string; enviarTexto(texto: string): Promise<void> }) {
  const estado = useEstado();
  const { toast } = useAcoes();
  const [info, setInfo] = useState<any>({});
  const [aberto, setAberto] = useState(false);
  const [comando, setComando] = useState('');
  const caixa = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    try { const r = await api('GET', `/api/sessoes/${sessaoId}/preview`); setInfo(r); return r; } catch { return null; }
  }, [sessaoId]);

  useEffect(() => { setInfo({}); setAberto(false); carregar(); }, [carregar]);
  // eventos 'preview' ao vivo (subiu, caiu, parou)
  const aoVivo = estado.previews[sessaoId]?.preview;
  useEffect(() => { if (aoVivo !== undefined) setInfo((i: any) => ({ ...i, preview: aoVivo })); }, [aoVivo]);

  const p = info.preview;
  const parado = !p || p.status === 'parado';
  useEffect(() => { if (aberto && parado) setComando((c) => c || info.salvo || info.sugerido || ''); }, [aberto, parado, info.salvo, info.sugerido]);

  const subir = async () => {
    try {
      const r = await api('POST', `/api/sessoes/${sessaoId}/preview`, { comando: comando.trim() });
      setInfo((i: any) => ({ ...i, preview: r.preview, salvo: comando.trim() }));
    } catch (x: any) { toast(x.message, 5000); }
  };
  const parar = async () => {
    try { await api('DELETE', `/api/sessoes/${sessaoId}/preview`); setInfo((i: any) => ({ ...i, preview: null })); }
    catch (x: any) { toast(x.message, 5000); }
  };

  return (
    <div className="preview-box" ref={caixa}>
      <button type="button" className={`pequeno pv-${p?.status || 'off'}`} title="Subir o servidor de dev desta conversa numa porta própria"
        onClick={() => { const abrir = !aberto; setAberto(abrir); if (abrir) carregar(); }}>
        {p?.status === 'rodando' ? <span className="ponto pronta" aria-hidden="true" />
          : p?.status === 'subindo' ? <span className="ponto trabalhando" aria-hidden="true" />
            : <span aria-hidden="true">▶</span>}
        {p?.status === 'rodando' ? ` :${p.porta}` : p?.status === 'subindo' ? ' subindo…' : p?.status === 'parado' ? ' Preview parou' : ' Preview'}
      </button>
      {aberto ? (
        <Popover className="pop-preview" aoFechar={() => setAberto(false)} ignorar={caixa}>
          <div role="dialog" aria-label="Preview" style={{ display: 'contents' }}>
            {parado ? (
              <>
                <b>Preview desta conversa</b>
                <p className="sub">Sobe o servidor de dev na pasta da conversa (worktree), numa porta só dela. {'{porta}'} vira a porta; PORT também vai no ambiente.</p>
                <input className="mono" autoFocus value={comando} placeholder="npm run dev -- --port {porta}" aria-label="Comando do servidor de dev"
                  onChange={(e) => setComando(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') subir(); }} />
                {p?.status === 'parado' ? <pre className="pv-log mono">{(p.log || []).slice(-12).join('\n') || `saiu com código ${p.codigo}`}</pre> : null}
                <div className="botoes"><button type="button" className="primario pequeno" onClick={subir}>▶ Subir</button></div>
              </>
            ) : (
              <>
                <div className="pv-cab">
                  <span className={`ponto ${p.status === 'rodando' ? 'pronta' : 'trabalhando'}`} aria-hidden="true" />
                  <b>{p.status === 'rodando' ? 'No ar' : 'Subindo…'}</b><span className="sub mono">{` · porta ${p.porta}`}</span>
                </div>
                <a className="pv-url mono" href={p.url} target="_blank" rel="noopener">{`${p.url} ↗`}</a>
                <pre className="pv-log mono">{(p.log || []).slice(-14).join('\n') || '(sem saída ainda)'}</pre>
                <div className="botoes">
                  <button type="button" className="pequeno" onClick={() => {
                    enviarTexto(`Abra ${p.url} no navegador (Claude in Chrome), teste o que mudou nesta conversa e me diga o que achou.`);
                    setAberto(false);
                  }}>Pedir pro Claude testar</button>
                  <button type="button" className="perigo pequeno" onClick={parar}>■ Parar</button>
                </div>
              </>
            )}
          </div>
        </Popover>
      ) : null}
    </div>
  );
}
