// POST /api/vscode: abre a pasta da sessão/tarefa (ou uma pasta) no VS Code.
import { nucleo } from '../../../server/nucleo';
import { json, ehLocal, lerJson, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req) => {
  if (!ehLocal(req)) return json({ erro: 'só no computador' }, 403);
  const n = nucleo() as any;
  const b = await lerJson(req);
  const s = b.sessao ? n.sessoes.pegar(b.sessao) : null;
  const t = b.tarefa ? n.tarefas.pegar(b.tarefa) : null;
  const pasta = s
    ? s.meta.pasta
    : t
      ? n.sessoes.pegar(t.escolhida || t.conversas?.[0]?.id)?.meta.pasta || t.pasta
      : b.pasta;
  try {
    if (b.arquivo) { // trecho do Jorel: abre o arquivo na linha (precisa estar dentro da pasta da conversa)
      n.abrirArquivoNoVscode(pasta, b.arquivo, b.linha);
      return json({ ok: true, pasta, arquivo: b.arquivo });
    }
    n.abrirNoVscode(pasta);
    return json({ ok: true, pasta });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
});
