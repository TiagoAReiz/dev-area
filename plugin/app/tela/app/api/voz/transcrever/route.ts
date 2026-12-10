// POST /api/voz/transcrever: corpo = áudio gravado pela tela (audio/webm etc.) -> { texto } pelo Gemini.
import { nucleo } from '../../../../server/nucleo';
import { json } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const LIMITE = 15 * 1024 * 1024;

export const POST = async (req: Request): Promise<Response> => {
  try {
    const audio = Buffer.from(await req.arrayBuffer());
    if (!audio.length) return json({ erro: 'áudio vazio' }, 400);
    if (audio.length > LIMITE) return json({ erro: 'áudio grande demais' }, 400);
    const texto: string = await nucleo().voz.transcrever(audio, req.headers.get('content-type') || 'audio/webm');
    return json({ texto });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
