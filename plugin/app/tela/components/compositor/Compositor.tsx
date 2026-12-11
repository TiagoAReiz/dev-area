'use client';
// Compositor de mensagens (seção 'compositor' de web/app.js): Enter envia, Shift+Enter quebra linha, chips de ação,
// Ctrl+V cola imagem, arrastar arquivo, anexos enviados para /api/sessoes/:id/anexos (x-nome) e voz.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { api } from '../../lib/api';
import { useAcoes } from '../../lib/estado';
import { CHIPS } from '../../lib/tipos';
import type { ControleVoz } from '../../lib/voz';
import { Anexos, useAnexos } from './Anexos';
import { Voz } from './Voz';

// O que o compositor expõe para quem o hospeda (o tema Taylor usa para a câmera e para a voz no toque).
export type ControleCompositor = {
  voz(): ControleVoz | null;
  adicionar(arquivos: Iterable<File>): void;
  enviar(): void;
  limparAnexos(): void;
};

type Props = {
  controle?: MutableRefObject<ControleCompositor | null>;
  aoMudarAnexos?(n: number): void;
  sessaoId?: string;
  aoEnviar(texto: string, anexos: string[], voz: boolean): Promise<void>;
  // Extra opcional (sem sessaoId): cria a conversa só quando há arquivos para subir; devolve o id ou undefined para desistir.
  garantirSessao?(): Promise<string | undefined>;
};

let notifPedida = false;
function pedirNotificacao() {
  if (notifPedida || typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'default') return;
  notifPedida = true;
  Notification.requestPermission();
}

export function Compositor({ sessaoId, aoEnviar, garantirSessao, controle, aoMudarAnexos }: Props) {
  const { toast } = useAcoes();
  const entrada = useRef<HTMLTextAreaElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const vozRef = useRef<ControleVoz | null>(null);
  const ocupado = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [soltando, setSoltando] = useState(false);
  const { lista, adicionar, remover, limpar } = useAnexos(toast);

  const ajustarAltura = useCallback(() => {
    const t = entrada.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, window.innerHeight * 0.4)}px`;
  }, []);

  const enviar = useCallback(async () => {
    pedirNotificacao();
    const t = entrada.current;
    if (!t) return;
    const texto = t.value.trim();
    if (!texto && !lista.length) return;
    if (ocupado.current) return;
    ocupado.current = true; setEnviando(true);
    try {
      let id = sessaoId;
      if (lista.length && !id) {
        id = await garantirSessao?.();
        if (!id) return;
      }
      const ids: string[] = [];
      for (const a of lista) {
        const { anexo } = await api('POST', `/api/sessoes/${id}/anexos`, a.arquivo,
          { 'content-type': a.arquivo.type || 'application/octet-stream', 'x-nome': encodeURIComponent(a.arquivo.name) });
        ids.push(anexo.id);
      }
      const comVoz = !!vozRef.current?.emConversa();
      // conversa por voz: a Taylor já reage em voz (Gemini) enquanto o pedido vai para o agente
      if (comVoz) vozRef.current?.aoPedido(texto);
      try { await aoEnviar(texto, ids, comVoz); } catch (e) { vozRef.current?.cancelarPedido(); throw e; }
      t.value = ''; limpar(); ajustarAltura();
    } catch (e: any) {
      toast(e.message, 4000);
    } finally {
      ocupado.current = false; setEnviando(false);
    }
  }, [sessaoId, lista, garantirSessao, aoEnviar, limpar, ajustarAltura, toast]);

  // a voz e o botão chamam sempre a versão mais nova (lista de anexos atual)
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  const enviarEstavel = useCallback(() => { void enviarRef.current(); }, []);

  useEffect(() => {
    if (!controle) return;
    controle.current = { voz: () => vozRef.current, adicionar, enviar: enviarEstavel, limparAnexos: limpar };
    return () => { controle.current = null; };
  }, [controle, adicionar, enviarEstavel, limpar]);
  useEffect(() => { aoMudarAnexos?.(lista.length); }, [lista.length, aoMudarAnexos]);

  // altura automática (a voz muda o valor e dispara 'input' sem borbulhar, por isso o listener direto)
  useEffect(() => {
    const t = entrada.current;
    if (!t) return;
    t.addEventListener('input', ajustarAltura);
    return () => t.removeEventListener('input', ajustarAltura);
  }, [ajustarAltura]);

  // "voltar para aqui" devolve o texto da mensagem apagada para editar e reenviar
  useEffect(() => {
    const preencher = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const t = entrada.current;
      if (!t || (sessaoId && d.sessao !== sessaoId)) return;
      t.value = String(d.texto || ''); t.focus(); t.setSelectionRange(t.value.length, t.value.length); ajustarAltura();
    };
    window.addEventListener('devarea:preencher', preencher);
    return () => window.removeEventListener('devarea:preencher', preencher);
  }, [sessaoId, ajustarAltura]);

  // colar imagem e arrastar arquivo (documento todo)
  useEffect(() => {
    let contador = 0;
    const colar = (e: ClipboardEvent) => {
      const arquivos = [...(e.clipboardData?.files || [])];
      if (arquivos.length) { e.preventDefault(); adicionar(arquivos); }
    };
    const entrou = (e: DragEvent) => { if (e.dataTransfer?.types?.includes('Files')) { contador++; setSoltando(true); } };
    const saiu = () => { if (--contador <= 0) { contador = 0; setSoltando(false); } };
    const sobre = (e: DragEvent) => e.preventDefault();
    const soltou = (e: DragEvent) => {
      e.preventDefault(); contador = 0; setSoltando(false);
      if (e.dataTransfer?.files?.length) adicionar([...e.dataTransfer.files]);
    };
    document.addEventListener('paste', colar);
    document.addEventListener('dragenter', entrou);
    document.addEventListener('dragleave', saiu);
    document.addEventListener('dragover', sobre);
    document.addEventListener('drop', soltou);
    return () => {
      document.removeEventListener('paste', colar);
      document.removeEventListener('dragenter', entrou);
      document.removeEventListener('dragleave', saiu);
      document.removeEventListener('dragover', sobre);
      document.removeEventListener('drop', soltou);
    };
  }, [adicionar]);

  const usarChip = (txt: string) => {
    const t = entrada.current;
    if (!t) return;
    t.value = txt; t.focus(); t.setSelectionRange(txt.length, txt.length); ajustarAltura();
  };

  return (
    <div id="compositor" className="compositor">
      <div id="chips" aria-label="Pedidos prontos">
        {CHIPS.map(([rot, txt]) => <button key={rot} type="button" onClick={() => usarChip(txt)}>{rot}</button>)}
      </div>
      <div className="caixa" id="caixa">
        <Anexos lista={lista} aoRemover={(i) => { remover(i); entrada.current?.focus(); }} />
        <textarea
          id="entrada" ref={entrada} rows={1} aria-label="Mensagem para o Claude" placeholder="Escreva para o Claude…"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviarEstavel(); } }}
        />
        <div className="caixa-acoes">
          <button id="btn-anexar" type="button" className="fantasma pequeno" title="Anexar arquivo, imagem, vídeo ou PDF" onClick={() => arquivo.current?.click()}>
            <span aria-hidden="true">⊕</span> Anexar
          </button>
          <input id="arquivo" ref={arquivo} type="file" multiple hidden onChange={(e) => { adicionar([...(e.target.files || [])]); e.target.value = ''; }} />
          <Voz sessaoId={sessaoId} entradaRef={entrada} enviar={enviarEstavel} vozRef={vozRef} />
          <span className="dica" title="Enter envia · Shift+Enter quebra linha · Alt+V fala · cole (Ctrl+V) ou arraste arquivos"><kbd>Enter</kbd> envia · <kbd>Shift Enter</kbd> nova linha · <kbd>Alt V</kbd> fala</span>
          <button id="btn-enviar" type="button" className="primario" disabled={enviando} onClick={enviarEstavel}>Enviar <span aria-hidden="true">↵</span></button>
        </div>
      </div>
      {soltando && <div id="soltar"><div>Solte para anexar</div></div>}
    </div>
  );
}
