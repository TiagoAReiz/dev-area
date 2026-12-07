// GET/POST /api/vigias (porta de rotear() em plugin/app/server.mjs)
import os from 'node:os';
import path from 'node:path';
import { nucleo } from '../../../server/nucleo';
import { comErros, json, lerJson } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => {
  const n = nucleo();
  return json({ vigias: n.vigias.todas(), tipos: n.TIPOS_VIGIA });
});

export const POST = comErros(async (req) => {
  const n: any = nucleo();
  const b = await lerJson(req);
  if (b.conversa && !b.pasta) b.pasta = n.sessoes.pegar(b.conversa)?.meta.pasta;
  if (b.pasta) b.pasta = path.resolve(b.pasta.replace(/^~/, os.homedir()));
  const v = await n.vigias.criar(b);
  n.anotarVigia(v, 'criado');
  return json({ vigia: v });
});

const naoEncontrada = async () => json({ erro: 'rota não encontrada' }, 404);
export const PUT = naoEncontrada;
export const PATCH = naoEncontrada;
export const DELETE = naoEncontrada;
