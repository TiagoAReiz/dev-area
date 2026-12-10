// Aparelho dono do cookie da requisição ('pc' no próprio computador). O server.mjs já barrou quem não tem acesso.
import { ehLocal, json } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export function aparelhoDe(req: Request): { aparelho: string } | { erro: Response } {
  const aparelho = nucleo().aparelhoDoCookie(req.headers.get('cookie'), ehLocal(req));
  return aparelho ? { aparelho } : { erro: json({ erro: 'aparelho não reconhecido: pareie de novo' }, 401) };
}
