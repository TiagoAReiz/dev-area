// Utilitários HTTP dos route handlers. Espelham os de plugin/app/server.mjs (json, soLocal, lerJson).
import { nucleo } from './nucleo';

const LIMITE_JSON = 5 * 1024 * 1024;

export function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

// O custom server remove x-devarea-* do cliente e define estes cabeçalhos (ver server.mjs).
export function ehLocal(req: Request): boolean {
  return req.headers.get('x-devarea-local') === '1';
}

export function origem(req: Request): string {
  return req.headers.get('x-devarea-origem') || '';
}

export function soLocal(req: Request): Response | null {
  if (ehLocal(req)) return null;
  return json({ erro: 'isso só pode ser feito no próprio computador' }, 403);
}

// Lê o corpo até o limite (estourar -> 400). Sem corpo -> null.
async function lerCorpo(req: Request, limite: number): Promise<Uint8Array> {
  const leitor = req.body?.getReader();
  if (!leitor) return new Uint8Array(0);
  const partes: Uint8Array[] = [];
  let tam = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    tam += value.length;
    if (tam > limite) {
      await leitor.cancel();
      throw new (nucleo().Erro400)('arquivo grande demais (máx. 300 MB)');
    }
    partes.push(value);
  }
  const todo = new Uint8Array(tam);
  let posicao = 0;
  for (const parte of partes) {
    todo.set(parte, posicao);
    posicao += parte.length;
  }
  return todo;
}

export async function lerJson(req: Request): Promise<any> {
  const bruto = await lerCorpo(req, LIMITE_JSON);
  return bruto.length ? JSON.parse(new TextDecoder('utf-8').decode(bruto)) : {};
}

// try/catch padrão das rotas: erro conhecido vira 400, o resto 500 (com log).
export function comErros(
  fn: (req: Request, ctx: any) => Promise<Response>,
): (req: Request, ctx: any) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      const status = nucleo().statusDoErro(e);
      if (status === 500) console.error(e);
      const mensagem = e instanceof Error ? e.message : String(e);
      return json({ erro: mensagem }, status);
    }
  };
}
