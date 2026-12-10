// Notificações push no aparelho (iPhone: só com o Jarvis aberto pelo ícone da Tela de Início, iOS 16.4+).
// O service worker é public/sw.js; o servidor guarda a inscrição por aparelho pareado (/api/push/*).
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export type EstadoNotificacoes =
  | 'carregando' | 'ativado' | 'desativado' | 'negado'
  | 'sem-https' | 'fora-da-tela-de-inicio' | 'nao-suportado';

export const TEXTO_ESTADO: Record<EstadoNotificacoes, string> = {
  carregando: '…',
  ativado: 'ativadas neste aparelho',
  desativado: 'desligadas neste aparelho',
  negado: 'bloqueadas: libere em Ajustes → Notificações → Jarvis',
  'sem-https': 'precisa de HTTPS (abra pelo endereço do Tailscale)',
  'fora-da-tela-de-inicio': 'no iPhone só funciona aberto pelo ícone da Tela de Início',
  'nao-suportado': 'este navegador não suporta',
};

const ehIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

// O que impede de usar push aqui (null: dá para usar).
export function bloqueioDoAparelho(): EstadoNotificacoes | null {
  if (typeof window === 'undefined') return 'carregando';
  if (!window.isSecureContext) return 'sem-https';
  if (ehIos() && !instalado()) return 'fora-da-tela-de-inicio';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'nao-suportado';
  return null;
}

function chaveParaBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Registra o service worker (sem pedir nada ao usuário). Só no PWA/HTTPS.
export function registrarSw(): Promise<ServiceWorkerRegistration | null> {
  if (bloqueioDoAparelho()) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null);
}

export async function lerEstado(): Promise<EstadoNotificacoes> {
  const b = bloqueioDoAparelho();
  if (b) return b;
  if (Notification.permission === 'denied') return 'negado';
  if (Notification.permission !== 'granted') return 'desativado';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return 'desativado';
  const r = await api<{ inscrito: boolean }>('GET', '/api/push').catch(() => null);
  return r?.inscrito ? 'ativado' : 'desativado';
}

// Precisa vir de um toque (o iOS só mostra o pedido de permissão com gesto do usuário).
export async function ativar(): Promise<EstadoNotificacoes> {
  const b = bloqueioDoAparelho();
  if (b) return b;
  const permissao = Notification.requestPermission(); // primeiro, ainda dentro do gesto
  const reg = await registrarSw();
  if ((await permissao) !== 'granted') return Notification.permission === 'denied' ? 'negado' : 'desativado';
  if (!reg) return 'nao-suportado';
  await navigator.serviceWorker.ready;
  const { chave } = await api<{ chave: string }>('GET', '/api/push');
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // inscrição feita com outra chave (servidor recriado): refaz
    const atual = sub.options?.applicationServerKey;
    const igual = atual && btoa(String.fromCharCode(...new Uint8Array(atual))) === btoa(String.fromCharCode(...chaveParaBytes(chave)));
    if (!igual) { await sub.unsubscribe().catch(() => {}); sub = null; }
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chave) });
  await api('POST', '/api/push/inscricao', sub.toJSON());
  return 'ativado';
}

export async function desativar(): Promise<EstadoNotificacoes> {
  const reg = await navigator.serviceWorker?.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  await api('DELETE', '/api/push/inscricao', sub ? { endpoint: sub.endpoint } : {}).catch(() => {});
  await sub?.unsubscribe().catch(() => {});
  return 'desativado';
}

export const testar = () => api<{ ok: boolean; enviados: number }>('POST', '/api/push/teste');

export function useNotificacoes() {
  const [estado, setEstado] = useState<EstadoNotificacoes>('carregando');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { lerEstado().then(setEstado).catch(() => setEstado('nao-suportado')); }, []);
  const rodar = useCallback(async (fn: () => Promise<EstadoNotificacoes>) => {
    setOcupado(true);
    try { setEstado(await fn()); } finally { setOcupado(false); }
  }, []);
  return { estado, ocupado, ativar: () => rodar(ativar), desativar: () => rodar(desativar) };
}

// Avisa o servidor se a tela está visível neste aparelho (visível: não manda push, a pessoa já está vendo).
// Batida a cada 30 s enquanto visível; o servidor considera visível por 75 s.
export function useVisibilidadePush() {
  useEffect(() => {
    if (bloqueioDoAparelho() || Notification.permission !== 'granted') return;
    registrarSw();
    const avisar = (e?: Event) => {
      const visivel = e?.type !== 'pagehide' && document.visibilityState === 'visible';
      fetch('/api/push/visivel', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visivel }) }).catch(() => {});
    };
    avisar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') avisar(); }, 30_000);
    document.addEventListener('visibilitychange', avisar);
    window.addEventListener('pagehide', avisar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', avisar); window.removeEventListener('pagehide', avisar); };
  }, []);
}
