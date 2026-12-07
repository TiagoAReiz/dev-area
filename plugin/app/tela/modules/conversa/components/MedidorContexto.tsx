'use client';
// Medidor de contexto: anel + tokens no cabeçalho; passar o mouse abre o popover, clicar fixa
// (porta da seção "medidor de contexto" de web/app.js).
import { useEffect, useRef, useState } from 'react';
import { Popover } from '../../../components/Popover';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { nivelCtx, quando, tokens } from '../../../lib/formatacao';

function Compactacao({ sessao, fechar }: { sessao: any; fechar(): void }) {
  const estado = useEstado();
  const { toast } = useAcoes();
  const limite = estado.config?.compactarEm ?? 75;
  const ocupado = ['trabalhando', 'esperando'].includes(sessao?.status);
  const mudarLimite = async (valor: number) => {
    try {
      const r = await api('PATCH', '/api/config', { compactarEm: valor });
      toast(r.config.compactarEm ? `Compacta sozinho em ${r.config.compactarEm}%` : 'Compactação automática da tela desligada');
    } catch (x: any) { toast(x.message); }
  };
  return (
    <div className="ctx-compactar">
      <div className="linha">
        <span>Compactar sozinho em</span>
        <select className="pequeno" aria-label="Compactar sozinho em" value={String(limite)} onChange={(e) => mudarLimite(Number(e.target.value))}>
          {[['60', '60%'], ['70', '70%'], ['75', '75%'], ['80', '80%'], ['90', '90%'], ['0', 'desligado (só o Claude Code)']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      <button type="button" className="pequeno" disabled={ocupado}
        title={ocupado ? 'Espere a resposta terminar' : 'Resume a conversa agora e segue de onde parou'}
        onClick={async () => { await api('POST', `/api/sessoes/${sessao.id}/compactar`).catch((x) => toast(x.message)); fechar(); }}>
        🗜 Compactar agora
      </button>
      <p className="sub">Compacta entre uma resposta e outra (nunca no meio), espera agentes em segundo plano terminarem, e salva um ponto de retomada antes: pedido, plano, arquivos, git e próximo passo voltam pro Claude logo depois.</p>
    </div>
  );
}

export function MedidorContexto({ sessao }: { sessao: any }) {
  const { toast } = useAcoes();
  const [modo, setModo] = useState<null | 'hover' | 'fixo'>(null);
  const [medido, setMedido] = useState<any>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(temporizador.current), []);
  useEffect(() => { setMedido(null); setModo(null); }, [sessao?.id]);

  const c = medido && (medido.t || 0) >= (sessao?.contexto?.t || 0) ? medido : sessao?.contexto;
  if (!c || !c.max) return null;
  const pct = c.pct ?? (c.usados / c.max) * 100;
  const nv = nivelCtx(pct);

  const atualizar = async () => {
    try {
      const { contexto } = await api('GET', `/api/sessoes/${sessao.id}/contexto`);
      if (contexto) setMedido(contexto); else toast('Contexto indisponível agora (a conversa não está ativa).');
    } catch (e: any) { toast(e.message); }
  };

  const cats = (c.categorias || []).slice(0, 8);
  const cor = (i: number) => `var(--c${i + 1})`;
  const pctDe = (n: number) => `${((n / c.max) * 100).toFixed(n / c.max < 0.01 ? 1 : 0).replace('.', ',')}%`;
  const base = (c.usados || 0) + (c.reserva || 0) || c.max;
  const medidoHa = c.t ? ` · medido ${quando(c.t) === 'agora' ? 'agora' : `há ${quando(c.t)}`}` : '';

  return (
    <div ref={caixa} className={`ctx ${nv}`}
      onMouseEnter={() => { clearTimeout(temporizador.current); if (!modo) temporizador.current = setTimeout(() => setModo('hover'), 180); }}
      onMouseLeave={() => { clearTimeout(temporizador.current); if (modo === 'hover') temporizador.current = setTimeout(() => setModo(null), 220); else if (!modo) clearTimeout(temporizador.current); }}>
      <button type="button" className="ctx-btn" aria-haspopup="dialog" aria-expanded={!!modo}
        title={`Contexto da conversa: ${pct}% usado${nv ? ' (perto de compactar)' : ''}`}
        aria-label={`Contexto da conversa: ${tokens(c.usados)} de ${tokens(c.max)} tokens, ${pct}%. Abrir detalhes`}
        onClick={() => {
          clearTimeout(temporizador.current);
          if (modo === 'fixo') { setModo(null); return; }
          setModo('fixo');
          if (!c.t || Date.now() - c.t > 60000) atualizar();
        }}>
        <span className="anel" style={{ '--p': Math.min(100, pct) } as any} aria-hidden="true" />
        {`${tokens(c.usados)} / ${tokens(c.max)}`}{nv ? ` · ${Math.round(pct)}%` : ''}
      </button>
      {modo ? (
        <Popover className="pop-ctx" aoFechar={() => setModo(null)} ignorar={caixa}>
          <div role="dialog" aria-label="Contexto da conversa" onClick={() => { if (modo) setModo('fixo'); }}>
            <h4>
              <span>{`Contexto · ${pct}%`}</span>
              <button type="button" className="fantasma pequeno" title="Medir de novo agora" onClick={atualizar}>↻ Atualizar</button>
            </h4>
            <div className="meta">{`${c.modelo || sessao.modeloReal || sessao.modelo || 'modelo padrão'}${medidoHa}`}</div>
            <div className="ctx-pilha" role="img" aria-label={`${tokens(c.usados)} usados de ${tokens(c.max)}`}>
              {cats.map((x: any, i: number) => <i key={i} style={{ width: `${(x.tokens / base) * 100}%`, background: cor(i) }} title={`${x.nome}: ${tokens(x.tokens)}`} />)}
              {c.reserva ? <i className="reserva" style={{ width: `${(c.reserva / base) * 100}%` }} title={`Reserva de compactação: ${tokens(c.reserva)}`} /> : null}
            </div>
            <div className="ctx-pilha-legenda">
              <span>{`${tokens(c.usados)} usados + reserva`}</span>
              <span>{`${tokens(c.livre ?? (c.max - c.usados))} livres de ${tokens(c.max)}`}</span>
            </div>
            <h5>Divisão (% da janela)</h5>
            <div className="ctx-cats">
              {cats.map((x: any, i: number) => (
                <div className="c" key={i}>
                  <span className="sw" style={{ background: cor(i) }} /><span>{x.nome}</span>
                  <span className="mono">{tokens(x.tokens)}</span><span className="mono">{pctDe(x.tokens)}</span>
                </div>
              ))}
              {c.reserva ? (
                <div className="c"><span className="sw reserva" /><span>Reserva (compactação)</span><span className="mono">{tokens(c.reserva)}</span><span className="mono">{pctDe(c.reserva)}</span></div>
              ) : null}
              {c.livre != null ? (
                <div className="c"><span className="sw livre" /><span>Livre</span><span className="mono">{tokens(c.livre)}</span><span className="mono">{pctDe(c.livre)}</span></div>
              ) : null}
            </div>
            {nv ? (
              <div className={`ctx-alerta ${nv}`}>
                {nv === 'n90'
                  ? '! Acima de 90%: a conversa vai ser compactada a qualquer momento. Para um assunto novo, comece outra conversa.'
                  : '▲ Passou de 70%: perto de compactar. Detalhes antigos podem ser resumidos.'}
              </div>
            ) : null}
            <Compactacao sessao={sessao} fechar={() => setModo(null)} />
          </div>
        </Popover>
      ) : null}
    </div>
  );
}
