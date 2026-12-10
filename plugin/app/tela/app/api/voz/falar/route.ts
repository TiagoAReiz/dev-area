// POST /api/voz/falar: sintetiza o texto. Com Gemini devolve PCM (audio/pcm;rate=24000) em fluxo, conforme chega;
// senão (ou se o Gemini falhar) audio/wav inteiro.
import { nucleo } from '../../../../server/nucleo';
import { json, lerJson } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request): Promise<Response> => {
  try {
    const { texto } = await lerJson(req);
    const voz = nucleo().voz;
    const fluxo: ReadableStream<Uint8Array> | null = await voz.falarFluxo(texto);
    if (fluxo) return new Response(fluxo, { status: 200, headers: { 'content-type': 'audio/pcm;rate=24000', 'cache-control': 'no-store' } });
    const wav: Buffer = await voz.falar(texto);
    return new Response(new Uint8Array(wav), {
      status: 200,
      headers: { 'content-type': 'audio/wav', 'content-length': String(wav.length), 'cache-control': 'no-store' },
    });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
