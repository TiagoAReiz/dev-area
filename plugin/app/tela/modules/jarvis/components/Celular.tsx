'use client';
// Peças do Jarvis no celular: camada "toque para falar" (o iOS só libera microfone e som depois de um toque),
// câmera que anexa à próxima fala e tela acordada enquanto a conversa por voz está ligada.
import { useEffect, useRef } from 'react';

// O navegador deixaria tocar som agora, sem um toque? (no iOS um AudioContext novo nasce suspenso)
export function audioJaLiberado(): boolean {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return false;
    const ctx: AudioContext = new Ctx();
    const ok = ctx.state === 'running';
    ctx.close().catch(() => {});
    return ok;
  } catch { return false; }
}

// Screen Wake Lock: a tela não apaga enquanto `ligado` (o navegador solta ao esconder a aba; pede de novo ao voltar).
export function useTelaAcordada(ligado: boolean) {
  useEffect(() => {
    const wl = (navigator as any).wakeLock;
    if (!ligado || !wl?.request) return;
    let trava: any = null;
    let vivo = true;
    const pedir = () => {
      if (document.visibilityState !== 'visible' || (trava && !trava.released)) return;
      wl.request('screen').then((t: any) => { if (vivo) trava = t; else t.release().catch(() => {}); }).catch(() => {});
    };
    pedir();
    document.addEventListener('visibilitychange', pedir);
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', pedir);
      trava?.release?.().catch(() => {});
    };
  }, [ligado]);
}

// Foto da câmera do iPhone tem 12+ MP: reduz para no máximo 2048 px em JPEG (fica abaixo do limite de imagem
// que vai direto para o Claude). Vídeo e o que não der para ler passam como vieram.
export async function reduzirImagem(f: File, max = 2048): Promise<File> {
  if (!f.type.startsWith('image/') || f.type === 'image/gif') return f;
  try {
    const bmp = await createImageBitmap(f);
    const escala = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (escala === 1 && f.size < 3 * 1024 * 1024 && /jpe?g|png|webp/.test(f.type)) { bmp.close(); return f; }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) return f;
    return new File([blob], `${f.name.replace(/\.[^.]+$/, '') || 'foto'}.jpg`, { type: 'image/jpeg' });
  } catch { return f; }
}

export function CamadaFalar({ aoTocar, semVoz }: { aoTocar(): void; semVoz: boolean }) {
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { botao.current?.focus(); }, []);
  return (
    <div className="jv-camada" role="dialog" aria-modal="true" aria-label="Começar a conversa por voz">
      <button ref={botao} type="button" className="jv-camada-botao" onClick={aoTocar}>
        <span className="jv-camada-anel" aria-hidden="true"><span /></span>
        <b>Toque para falar</b>
        <small>{semVoz ? 'Este navegador não reconhece voz: dá para escrever e mandar fotos.' : 'Libera o microfone e o som e já começa a ouvir.'}</small>
      </button>
    </div>
  );
}

export function BotaoCamera({ aoEscolher }: { aoEscolher(arquivos: File[]): void }) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="jv-camera" onClick={() => entrada.current?.click()} title="Tirar foto ou gravar vídeo" aria-label="Câmera: foto ou vídeo">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg>
      </button>
      <input ref={entrada} type="file" accept="image/*,video/*" capture="environment" hidden
        onChange={(e) => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) aoEscolher(fs); }} />
    </>
  );
}
