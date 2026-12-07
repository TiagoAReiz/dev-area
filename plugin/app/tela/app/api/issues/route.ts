// /api/issues (porta de rotear() em plugin/app/server.mjs; qualquer método)
import { nucleo } from '../../../server/nucleo';
import { comErros, json } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const tratar = comErros(async (req) => json(await nucleo().issues(new URL(req.url).searchParams)));

export const GET = tratar;
export const POST = tratar;
export const PUT = tratar;
export const PATCH = tratar;
export const DELETE = tratar;
