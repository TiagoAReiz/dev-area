// GET /api/projetos/novo (workfolder e problema no nome) e POST (cria o projeto, só no computador).
import path from 'node:path';
import { nucleo } from '../../../../server/nucleo';
import { json, soLocal, lerJson, comErros } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const n = nucleo() as any;
  const wf = n.sessoes.config().workfolder || n.workfolderPadrao();
  const nome = new URL(req.url).searchParams.get('nome') || '';
  return json({ workfolder: wf, problema: nome ? n.problemaNoNome(nome, { workfolder: wf, dados: n.DADOS() }) : null });
});

export const POST = async (req: Request): Promise<Response> => {
  const negado = soLocal(req);
  if (negado) return negado;
  const n = nucleo() as any;
  const b = await lerJson(req);
  try {
    const r = await n.criarProjeto({
      nome: b.nome,
      descricao: String(b.descricao || '').slice(0, 300),
      visibilidade: b.visibilidade || 'privado',
      workfolder: n.sessoes.config().workfolder || n.workfolderPadrao(),
      dados: n.DADOS(),
      modelos: path.join(n.PLUGIN, 'templates'),
      progresso: (texto: string) => n.emitir(null, { k: 'projeto-novo', texto }),
    });
    return json(r);
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, e instanceof n.ErroProjeto ? 400 : 500);
  }
};
