// POST /api/tarefas/:id/iniciar e /escolher (porta de rotear() em plugin/app/server.mjs)
import { nucleo } from '../../../../../server/nucleo';
import { comErros, json, lerJson } from '../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const naoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

function tratar(metodo: string) {
  return comErros(async (req, ctx) => {
    const { id, acao } = await ctx.params;
    if (!/^[a-f0-9]+$/.test(id) || !/^[a-z]+$/.test(acao)) return naoEncontrada();
    const n: any = nucleo();
    const tf = n.tarefas.pegar(id);
    if (metodo === 'POST' && acao === 'iniciar') return json({ tarefa: await n.iniciarTarefa(tf, await lerJson(req)) });
    if (metodo === 'POST' && acao === 'escolher') return json(await n.escolherVersao(tf, (await lerJson(req)).conversa));
    return naoEncontrada();
  });
}

export const GET = tratar('GET');
export const POST = tratar('POST');
export const PUT = tratar('PUT');
export const PATCH = tratar('PATCH');
export const DELETE = tratar('DELETE');
