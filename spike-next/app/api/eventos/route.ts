import { estado } from '@/server/estado';
export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  const enc = new TextEncoder();
  let fn: (e: unknown) => void;
  const stream = new ReadableStream({
    start(c) {
      fn = (e) => c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      estado.eventos.on('ev', fn);
      req.signal.addEventListener('abort', () => { estado.eventos.off('ev', fn); try { c.close(); } catch {} });
    },
    cancel() { estado.eventos.off('ev', fn); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' } });
}
