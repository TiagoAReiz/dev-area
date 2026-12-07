import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  const n = nucleo();
  const enc = new TextEncoder();
  let limpar = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controle) {
      let aberto = true;
      const escrever = (texto: string) => {
        if (!aberto) return;
        try { controle.enqueue(enc.encode(texto)); } catch { limpar(); }
      };
      const aoEvento = (d: unknown) => escrever(`data: ${JSON.stringify(d)}\n\n`);
      const ping = setInterval(() => escrever(': ping\n\n'), 20000);
      limpar = () => {
        if (!aberto) return;
        aberto = false;
        clearInterval(ping);
        n.eventos.off('ev', aoEvento);
        n.eventos.off('encerrar', aoEncerrar);
        req.signal.removeEventListener('abort', limpar);
      };
      const aoEncerrar = () => {
        limpar();
        try { controle.close(); } catch { /* já fechado */ }
      };
      escrever(': ok\n\n');
      n.eventos.on('ev', aoEvento);
      n.eventos.on('encerrar', aoEncerrar);
      if (req.signal.aborted) limpar();
      else req.signal.addEventListener('abort', limpar);
    },
    cancel() { limpar(); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', connection: 'keep-alive' } });
}
