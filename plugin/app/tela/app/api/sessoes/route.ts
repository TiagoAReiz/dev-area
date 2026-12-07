// POST /api/sessoes: cria uma conversa.
import os from 'node:os';
import { comErros, json, lerJson } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const rotaNaoEncontrada = async () => json({ erro: 'rota não encontrada' }, 404);

export const POST = comErros(async (req) => {
  const b = await lerJson(req);
  const s = await nucleo().sessoes.criar({
    pasta: b.pasta?.replace(/^~/, os.homedir()),
    modelo: b.modelo,
    modo: b.modo,
    retomar: b.retomar,
    titulo: b.titulo,
    worktree: !!b.worktree,
    effort: b.effort,
    ia: b.ia || undefined,
  });
  return json({ sessao: s.publica() });
});
export const GET = rotaNaoEncontrada;
export const PUT = rotaNaoEncontrada;
export const PATCH = rotaNaoEncontrada;
export const DELETE = rotaNaoEncontrada;
