import { comErros, json, lerJson, soLocal } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const params = new URL(req.url).searchParams;
  return json({ atualizacao: await nucleo().atualizador.verificar({ forcar: params.has('verificar') }) });
});

// ErroAtualizacao leva o status e a lista de conversas ocupadas no corpo.
function comErroAtualizacao(fn: (req: Request) => Promise<Response>) {
  return comErros(async (req) => {
    const negado = soLocal(req);
    if (negado) return negado;
    try {
      return await fn(req);
    } catch (e: any) {
      if (e instanceof nucleo().ErroAtualizacao) return json({ erro: e.message, ocupadas: e.ocupadas }, e.status);
      throw e;
    }
  });
}

export const POST = comErroAtualizacao(async (req) => {
  const n = nucleo();
  const b = await lerJson(req);
  return json({ atualizacao: n.atualizador.iniciar({ quandoLivre: !!b.quandoLivre, conversa: b.conversa && n.sessoes.pegar(b.conversa) ? b.conversa : null, forcar: !!b.forcar }) });
});

export const DELETE = comErroAtualizacao(async () => json({ atualizacao: nucleo().atualizador.cancelar() }));
