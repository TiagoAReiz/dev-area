// GET/POST /api/tarefas (porta de rotear() em plugin/app/server.mjs)
import os from 'node:os';
import path from 'node:path';
import { nucleo } from '../../../server/nucleo';
import { comErros, json, lerJson } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => json({ tarefas: nucleo().tarefas.todas() }));

export const POST = comErros(async (req) => {
  const b = await lerJson(req);
  const tarefa = nucleo().tarefas.criar({ ...b, pasta: b.pasta && path.resolve(b.pasta.replace(/^~/, os.homedir())) });
  return json({ tarefa });
});

const naoEncontrada = async () => json({ erro: 'rota não encontrada' }, 404);
export const PUT = naoEncontrada;
export const PATCH = naoEncontrada;
export const DELETE = naoEncontrada;
