// POST /api/voz/falar: sintetiza o texto e devolve audio/wav.
import { nucleo } from '../../../../server/nucleo';
import { json, lerJson } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request): Promise<Response> => {
  try {
    const wav: Buffer = await nucleo().voz.falar((await lerJson(req)).texto);
    return new Response(new Uint8Array(wav), {
      status: 200,
      headers: { 'content-type': 'audio/wav', 'content-length': String(wav.length), 'cache-control': 'no-store' },
    });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
