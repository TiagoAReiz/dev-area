'use client';
// Permissões e perguntas (seção 'permissões e perguntas' de web/app.js): cartões respondidos por botões em
// /api/sessoes/:id/responder/:arg, e o botão flutuante 'precisa de você' quando o cartão pendente está fora da vista.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';

type PropsCartao = { sid: string; ev: any; resp?: any; pendente: boolean };

export function CartaoPermissao({ sid, ev, resp, pendente }: PropsCartao) {
  const { toast } = useAcoes();
  const [motivo, setMotivo] = useState('');
  const responder = (decisao: string) => api('POST', `/api/sessoes/${sid}/responder/${encodeURIComponent(ev.id)}`, { decisao, mensagem: motivo })
    .catch((e) => toast(e.message));
  return (
    <div className={`cartao${pendente ? ' pendente' : ' resolvido'}`} data-tipo="permissao" role={pendente ? 'group' : undefined} aria-label={pendente ? 'Permissão pendente' : undefined}>
      <div className="selo">{pendente ? '◆ Precisa de você · permissão' : 'Permissão'}</div>
      <h4>{`O Claude quer: ${ev.rotulo} ${ev.resumo || ''}`}</h4>
      {ev.motivo ? <div className="aviso">{ev.motivo}</div> : null}
      {ev.detalhe ? <div className="det mono">{ev.detalhe}</div> : null}
      {pendente ? (
        <div className="botoes">
          <button className="primario" type="button" onClick={() => responder('permitir')}>✓ Permitir</button>
          {ev.temSugestao ? <button type="button" title="Não pergunta de novo para ações iguais" onClick={() => responder('sempre')}>Sempre permitir isso</button> : null}
          <button className="perigo" type="button" onClick={() => responder('negar')}>✕ Negar</button>
          <input
            placeholder="Motivo (opcional, se negar)…" aria-label="Motivo para negar (opcional)" value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void responder('negar'); } }}
          />
        </div>
      ) : (
        <div className="estado">
          {resp
            ? (resp.decisao === 'negar' ? `✗ negado${resp.mensagem ? `: ${resp.mensagem}` : ''}` : resp.decisao === 'sempre' ? '✓ permitido (sempre)' : '✓ permitido')
            : 'expirou (a sessão foi reiniciada)'}
        </div>
      )}
    </div>
  );
}

export function CartaoPergunta({ sid, ev, resp, pendente }: PropsCartao) {
  const { toast } = useAcoes();
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [outro, setOutro] = useState<Record<string, string>>({});

  const enviar = (selecao = sel, texto = outro) => {
    const respostas: Record<string, string> = {};
    for (const q of ev.perguntas) {
      respostas[q.question] = (texto[q.question] || '').trim() || (selecao[q.question] || []).join(', ');
    }
    if (Object.values(respostas).some((v) => !v)) { toast('Responda todas as perguntas.'); return; }
    api('POST', `/api/sessoes/${sid}/responder/${encodeURIComponent(ev.id)}`, { respostas }).catch((e) => toast(e.message));
  };

  const escolher = (q: any, rotulo: string) => {
    const atual = q.multiSelect ? (sel[q.question] || []) : [];
    const novo = { ...sel, [q.question]: sel[q.question]?.includes(rotulo) ? atual.filter((x) => x !== rotulo) : [...atual, rotulo] };
    const semOutro = { ...outro, [q.question]: '' };
    setSel(novo); setOutro(semOutro);
    if (!q.multiSelect && ev.perguntas.length === 1) enviar(novo, semOutro);
  };

  return (
    <div className={`cartao${pendente ? ' pendente' : ' resolvido'}`} data-tipo="pergunta">
      <div className="selo">{pendente ? '◆ Precisa de você · pergunta' : 'Pergunta'}</div>
      {ev.perguntas.map((q: any) => (
        <div className="pergunta" role="group" aria-label={q.question} key={q.question}>
          <div className="q">{q.question}</div>
          {pendente ? (
            <div className={`opcoes${q.multiSelect ? ' multi' : ''}`}>
              {q.options.map((o: any) => {
                const marcado = !!sel[q.question]?.includes(o.label);
                return (
                  <button key={o.label} type="button" className={`opcao${marcado ? ' sel' : ''}`} aria-pressed={marcado} onClick={() => escolher(q, o.label)}>
                    <b>{o.label}</b>
                    {o.description ? <small>{o.description}</small> : null}
                    {o.preview ? <pre>{o.preview}</pre> : null}
                  </button>
                );
              })}
              <input
                placeholder="Outra resposta…" aria-label="Outra resposta" value={outro[q.question] || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  setOutro({ ...outro, [q.question]: v });
                  if (v) setSel({ ...sel, [q.question]: [] });
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } }}
              />
            </div>
          ) : resp?.respostas ? (
            <div className="estado">{`→ ${resp.respostas[q.question] ?? '(sem resposta)'}`}</div>
          ) : null}
        </div>
      ))}
      {pendente
        ? <div className="botoes"><button className="primario" type="button" onClick={() => enviar()}>Responder</button></div>
        : !resp ? <div className="estado">expirou (a sessão foi reiniciada)</div> : null}
    </div>
  );
}

// botão flutuante "precisa de você" quando o cartão pendente está fora da vista
export function IrPendente({ dep }: { dep: unknown }) {
  const [info, setInfo] = useState<{ texto: string; ir(): void } | null>(null);
  useEffect(() => {
    const linha = document.getElementById('linha');
    if (!linha) return;
    const verificar = () => {
      const cartoes = [...linha.querySelectorAll<HTMLElement>('.cartao.pendente')];
      if (!cartoes.length) { setInfo(null); return; }
      const r = linha.getBoundingClientRect();
      const fora = cartoes.filter((c) => { const x = c.getBoundingClientRect(); return x.bottom < r.top + 20 || x.top > r.bottom - 20; });
      if (!fora.length) { setInfo(null); return; }
      const perg = cartoes.filter((c) => c.dataset.tipo === 'pergunta').length;
      const perm = cartoes.length - perg;
      const partes = [perm && `${perm} permiss${perm > 1 ? 'ões' : 'ão'}`, perg && `${perg} pergunta${perg > 1 ? 's' : ''}`].filter(Boolean).join(' e ');
      setInfo({
        texto: `◆ Precisa de você: ${partes} ↧`,
        ir: () => { fora[0].scrollIntoView({ block: 'center' }); fora[0].querySelector('button')?.focus({ preventScroll: true }); },
      });
    };
    const quadro = requestAnimationFrame(verificar);
    linha.addEventListener('scroll', verificar, { passive: true });
    window.addEventListener('resize', verificar);
    return () => { cancelAnimationFrame(quadro); linha.removeEventListener('scroll', verificar); window.removeEventListener('resize', verificar); };
  }, [dep]);
  if (!info) return null;
  return <button id="ir-pendente" type="button" className="ir-pendente" onClick={info.ir}>{info.texto}</button>;
}
