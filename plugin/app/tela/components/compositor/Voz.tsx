'use client';
// Botões de voz do compositor (ditado, conversa por voz, ler respostas). A lógica vive em lib/voz.ts (porta de web/voz.js);
// aqui só se liga aos botões e se entrega a ela os eventos ao vivo da conversa aberta.
import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import { api } from '../../lib/api';
import { useAcoes, useEstado } from '../../lib/estado';
import { criarVoz, type ControleVoz } from '../../lib/voz';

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

  useEffect(() => {
    const entrada = entradaRef.current; const mic = botaoMic.current; const conversa = botaoConversa.current; const ler = botaoLer.current;
    if (!entrada || !mic || !conversa || !ler) return;
    const v = criarVoz({
      entrada, enviar: () => enviarRef.current(), toast: (t, ms) => toastRef.current(t, ms), api, sessaoId: () => sessaoRef.current,
      botaoMic: mic, botaoConversa: conversa, botaoLer: ler,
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
