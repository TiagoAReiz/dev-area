// PATCH/DELETE /api/tarefas/:id (porta de rotear() em plugin/app/server.mjs)
import { nucleo } from '../../../../server/nucleo';
import { comErros, json, lerJson } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const naoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

function tratar(metodo: string) {
  return comErros(async (req, ctx) => {
    const { id } = await ctx.params;
    if (!/^[a-f0-9]+$/.test(id)) return naoEncontrada();
    const n = nucleo();
    const tf = n.tarefas.pegar(id);
    if (metodo === 'PATCH') return json({ tarefa: n.tarefas.mudar(tf.id, await lerJson(req)) });
    if (metodo === 'DELETE') {
      n.tarefas.apagar(tf.id);
      return json({ ok: true });
    }
    return naoEncontrada();
  });
}

export const GET = tratar('GET');
export const POST = tratar('POST');
export const PUT = tratar('PUT');
export const PATCH = tratar('PATCH');
export const DELETE = tratar('DELETE');
