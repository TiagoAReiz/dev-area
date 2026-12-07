// Cliente da API da tela (igual ao api() de web/app.js): lança Error(j.erro) quando a resposta não é ok.
export async function api<T = any>(metodo: string, url: string, corpo?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const bruto = corpo instanceof Blob;
  const r = await fetch(url, {
    method: metodo,
    headers: bruto ? headers : { 'content-type': 'application/json', ...headers },
    body: corpo == null ? undefined : bruto ? (corpo as Blob) : JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as any).erro || `erro ${r.status}`);
  return j as T;
}
