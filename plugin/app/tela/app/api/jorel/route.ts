// /api/jorel: o parceiro de código. GET = o Jorel ativo e os modos; POST { acao }:
//   chamar { de, pasta? }  passa o bastão da conversa "de" para o Jorel (cria se preciso, manda o resumo como 1ª mensagem)
//   voltar { de }          o Jorel escreve o relatório para a Taylor e a tela volta para ela
//   modo { de, modo }      liga um modo de trabalho (revisar, socratico, explicar, todo, normal)
import { nucleo } from '../../../server/nucleo';
import { json, lerJson, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => {
  const n: any = nucleo();
  const j = n.sessoes.jorelAtivo();
  return json({ jorel: j ? j.publica() : null, principal: n.sessoes.principal()?.meta.id || null, modos: n.MODOS_JOREL });
});

export const POST = comErros(async (req) => {
  const n: any = nucleo();
  const b = await lerJson(req);
  if (b.acao === 'chamar') {
    if (!b.de || !n.sessoes.pegar(String(b.de))) throw new n.Erro400('conversa de origem não encontrada');
    return json(await n.passarParaJorel({ sessoes: n.sessoes, de: String(b.de), pasta: b.pasta ? String(b.pasta) : undefined }));
  }
  if (b.acao === 'voltar') {
    try { return json(n.passarParaTaylor({ sessoes: n.sessoes, de: String(b.de || n.sessoes.jorelAtivo()?.meta.id || '') })); } catch (e) { throw new n.Erro400(e instanceof Error ? e.message : String(e)); }
  }
  if (b.acao === 'modo') {
    const j = n.sessoes.pegar(String(b.de || ''));
    if (!j?.meta.jorel) throw new n.Erro400('essa conversa não é a do Jorel');
    if (!Object.hasOwn(n.MODOS_JOREL, b.modo)) throw new n.Erro400('modo inválido');
    j.mudar({ jorelModo: b.modo });
    j.notaPendente = [j.notaPendente, `(Nota da tela: o usuário ligou o modo "${b.modo}" (${n.MODOS_JOREL[b.modo]}) pelo botão. Confirme em uma frase e siga nele.)`].filter(Boolean).join('\n\n');
    return json({ jorel: j.publica() });
  }
  throw new n.Erro400('acao: chamar, voltar ou modo');
});
