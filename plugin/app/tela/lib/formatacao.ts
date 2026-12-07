// Formatação (portada da seção 'formatação' de web/app.js).
export function quando(t: number): string {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  const d = new Date(t);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}
export const ha = (t: number): string => (quando(t) === 'agora' ? 'agora' : `há ${quando(t)}`);
export function quandoFuturo(t: number): string {
  const s = Math.round((t - Date.now()) / 1000);
  if (s <= 5) return 'agora';
  if (s < 90) return `em ${s}s`;
  return `em ${Math.round(s / 60)} min`;
}
export const nomePasta = (p?: string | null): string => (p || '').split(/[\\/]/).filter(Boolean).pop() || p || '';
export const segundos = (ms?: number | null): string => (!ms ? '' : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}min ${Math.round((ms % 60000) / 1000)}s`);
export const iconeTipo = (t: string): string => (t.startsWith('video/') ? '🎬' : t === 'application/pdf' ? '📄' : t.startsWith('image/') ? '🖼' : '📎');
export function tokens(n?: number | null): string {
  if (n == null) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace('.', ',')}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}
export function relogio(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
export function paraMs(t: unknown): number | null {
  if (t == null || t === '') return null;
  if (typeof t === 'number') return t < 1e12 ? t * 1000 : t;
  const n = Number(t);
  if (!Number.isNaN(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(String(t));
  return Number.isNaN(d) ? null : d;
}
export function emQuanto(t: unknown): string {
  const ms = paraMs(t);
  if (ms == null) return '';
  const min = Math.round((ms - Date.now()) / 60000);
  if (min <= 0) return 'em instantes';
  if (min < 60) return `em ${min} min`;
  if (min < 1440) return `em ${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
  return `em ${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
}
export function horaLocal(t: unknown): string {
  const ms = paraMs(t);
  if (ms == null) return '';
  const d = new Date(ms);
  const hoje = new Date();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoje.toDateString() ? `hoje ${hora}` : `${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${hora}`;
}
export const nivelCtx = (pct: number): string => (pct >= 90 ? 'n90' : pct >= 70 ? 'n70' : '');
export const horaCurta = (ms?: number | null): string => (ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '?');
