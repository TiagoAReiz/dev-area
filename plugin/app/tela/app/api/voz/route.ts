// GET /api/voz: estado da voz.
import { nucleo } from '../../../server/nucleo';
import { json, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => json(nucleo().voz.estado()));
