'use client';
// Botões de voz do compositor (ditado, conversa por voz, ler respostas). A lógica vive em lib/voz.ts (porta de web/voz.js);
// aqui só se liga aos botões e se entrega a ela os eventos ao vivo da conversa aberta.
import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import { api } from '../../lib/api';
import { useAcoes, useEstado } from '../../lib/estado';
import { planejarDecisao, type Pendencia } from '../../lib/decisao-voz';
import { criarVoz, type ControleVoz } from '../../lib/voz';
import { reconhecerPassagem } from '../../lib/passagem';
import { useBastao } from '../../lib/bastao';
import { ehOverlay } from '../../lib/modo-overlay';

// permissões/perguntas abertas na conversa e nos agentes filhos dela (os que têm os eventos carregados, como no painel)
function pendenciasAbertas(estado: any, sessaoId?: string): Pendencia[] {
  if (!sessaoId) return [];
  const sids = [sessaoId, ...Object.values<any>(estado.sessoes).filter((s) => s.pai === sessaoId).map((s) => s.id)];
  return sids.flatMap((sid) => (estado.pendentes[sid] || []).map((pid: string) => {
    const ev = (estado.eventos[sid] || []).find((x: any) => x.id === pid && (x.k === 'permissao' || x.k === 'pergunta'));
    return ev ? { sid, ev } : null;
  }).filter(Boolean) as Pendencia[]);
}

type Props = {
  sessaoId?: string;
  entradaRef: RefObject<HTMLTextAreaElement | null>;
  enviar: () => void;
  vozRef: MutableRefObject<ControleVoz | null>;
};

export function Voz({ sessaoId, entradaRef, enviar, vozRef }: Props) {
  const { toast } = useAcoes();
  const estado = useEstado();
  const botaoMic = useRef<HTMLButtonElement>(null);
  const botaoConversa = useRef<HTMLButtonElement>(null);
  const botaoLer = useRef<HTMLButtonElement>(null);
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const sessaoRef = useRef(sessaoId);
  sessaoRef.current = sessaoId;
  const pendencias = pendenciasAbertas(estado, sessaoId);
  const pendRef = useRef(pendencias);
  pendRef.current = pendencias;
  // com quem se fala (a conversa aberta é a do Jorel ou a da Taylor) e a passagem de bastão por voz
  const quem = sessaoId && estado.sessoes[sessaoId]?.jorel ? 'jorel' : 'taylor';
  const quemRef = useRef<'taylor' | 'jorel'>(quem);
  quemRef.current = quem;
  const bastao = useBastao();
  const bastaoRef = useRef(bastao);
  bastaoRef.current = bastao;

  useEffect(() => {
    const entrada = entradaRef.current; const mic = botaoMic.current; const conversa = botaoConversa.current; const ler = botaoLer.current;
    if (!entrada || !mic || !conversa || !ler) return;
    const v = criarVoz({
      entrada, enviar: () => enviarRef.current(), toast: (t, ms) => toastRef.current(t, ms), api, sessaoId: () => sessaoRef.current,
      botaoMic: mic, botaoConversa: conversa, botaoLer: ler,
      personagem: () => quemRef.current,
      passagem: {
        async tentar(texto) {
          const p = reconhecerPassagem(texto, quemRef.current);
          const de = sessaoRef.current;
          if (!p || !de) return false;
          if (ehOverlay()) { // overlay do Jorel: "volta pra Taylor" manda o relatório, mas a janela continua aqui
            if (p.para !== 'taylor') return false;
            await api('POST', '/api/jorel', { acao: 'voltar', de }).then(() => toastRef.current('Relatório indo para a Taylor.')).catch((e) => toastRef.current(e?.message || 'Não consegui voltar para a Taylor.'));
            return true;
          }
          try {
            if (p.para === 'jorel') await bastaoRef.current.paraJorel(de, { ouvir: true });
            else await bastaoRef.current.paraTaylor(de, { ouvir: true });
          } catch (e: any) {
            toastRef.current(e?.message || 'Não consegui passar o bastão.');
          }
          return true; // era um comando de passagem: não vira mensagem nem para o personagem atual
        },
      },
      // decidir por voz usa a mesma rota dos botões dos cartões (/api/sessoes/:id/responder/:pedido)
      decisao: {
        tem: () => pendRef.current.length > 0,
        async decidir(texto) {
          const plano = planejarDecisao(texto, pendRef.current);
          if (!plano) return null;
          try {
            await Promise.all(plano.acoes.map((a) => api('POST', `/api/sessoes/${a.sid}/responder/${encodeURIComponent(a.id)}`, a.corpo)));
          } catch (e: any) {
            toastRef.current(e?.message || 'Não consegui responder a pendência.');
            return 'Não consegui decidir.';
          }
          return plano.aviso;
        },
      },
    });
    vozRef.current = v;
    return () => { v.destruir(); if (vozRef.current === v) vozRef.current = null; };
  }, [entradaRef, vozRef]);

  // Taylor: ?taylor=1 liga a conversa por voz; nome/parar chegam do núcleo (repassados por estado.tsx)
  const taylorFeito = useRef<string | null>(null);
  useEffect(() => {
    if (!sessaoId || taylorFeito.current === sessaoId) return;
    if (new URLSearchParams(window.location.search).get('taylor') !== '1') return;
    taylorFeito.current = sessaoId;
    vozRef.current?.taylor('despertar');
  }, [sessaoId, vozRef]);
  useEffect(() => {
    const ouvir = (e: Event) => {
      const { acao, conf } = (e as CustomEvent).detail || {};
      if (acao === 'nome' || acao === 'parar') vozRef.current?.taylor(acao, typeof conf === 'number' ? conf : undefined);
    };
    window.addEventListener('devarea:taylor', ouvir);
    return () => window.removeEventListener('devarea:taylor', ouvir);
  }, [vozRef]);

  // aviso de limite da janela de 5 h: o servidor emite uma vez por nível; com a voz ligada a Taylor fala
  useEffect(() => {
    const ouvir = (e: Event) => { const f = (e as CustomEvent).detail?.fala; if (f) vozRef.current?.dizer(f); };
    window.addEventListener('devarea:aviso-uso', ouvir);
    return () => window.removeEventListener('devarea:aviso-uso', ouvir);
  }, [vozRef]);

  // eventos novos da conversa aberta (o histórico carregado não é falado)
  const eventos = sessaoId ? estado.eventos[sessaoId] : undefined;
  const visto = useRef<{ id?: string; n: number } | null>(null);
  useEffect(() => {
    if (!sessaoId || !eventos) { visto.current = null; return; }
    if (!visto.current || visto.current.id !== sessaoId || eventos.length < visto.current.n) {
      visto.current = { id: sessaoId, n: eventos.length };
      return;
    }
    for (let i = visto.current.n; i < eventos.length; i++) vozRef.current?.aoEvento(eventos[i]);
    visto.current.n = eventos.length;
  }, [sessaoId, eventos, vozRef]);

  // pendência nova com a conversa por voz ligada e o microfone fechado: abre para dar para decidir falando
  // (com a Taylor no PC o microfone fica fechado; o nome reabre)
  const nPend = pendencias.length;
  const nPendAntes = useRef(nPend);
  useEffect(() => {
    const subiu = nPend > nPendAntes.current;
    nPendAntes.current = nPend;
    const v = vozRef.current;
    if (!subiu || !v?.emConversa()) return;
    const st = v.estado;
    if (!st.ouvindo && !st.falando && !st.travada && !st.taylorPc) v.ouvir({ manterFala: true });
  }, [nPend, vozRef]);

  const delta = sessaoId ? estado.delta[sessaoId] : '';
  useEffect(() => { if (delta) vozRef.current?.aoDelta(delta); }, [delta, vozRef]);

  return (
    <>
      <button ref={botaoMic} type="button" className="fantasma pequeno btn-voz" aria-pressed="false" aria-label="Falar (ditado)" id="btn-mic">🎙</button>
      <button ref={botaoConversa} type="button" className="fantasma pequeno btn-voz" aria-pressed="false" aria-label="Conversa por voz" id="btn-conversa-voz"
        title="Conversa por voz: escuta, manda depois de uma pausa e responde falando">🗣</button>
      <button ref={botaoLer} type="button" className="fantasma pequeno btn-voz" aria-pressed="false" aria-label="Ler respostas em voz alta" id="btn-ler">🔊</button>
    </>
  );
}
