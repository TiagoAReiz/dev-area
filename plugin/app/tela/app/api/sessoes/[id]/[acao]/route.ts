// Ações de /api/sessoes/:id/:acao (anexos, mensagens, parar, contexto, diff, descartar, voltar {ate}, worktree,
// preview, compactar, limite, automerge).
import { comErros, json, lerJson } from '../../../../../server/http';
import { nucleo } from '../../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const LIMITE_ANEXO = 300 * 1024 * 1024;
const rotaNaoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

const tratar = comErros(async (req, ctx) => {
  const { id, acao } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id) || !/^[a-z]+$/.test(acao)) return rotaNaoEncontrada();
  const N: any = nucleo();
  const { sessoes, previews } = N;
  const s = sessoes.pegar(id);
  if (!s) return json({ erro: 'sessão não encontrada' }, 404);
  const metodo = req.method;

  if (acao === 'anexos' && metodo === 'POST') {
    const tamanho = Number(req.headers.get('content-length') || 0);
    if (tamanho > LIMITE_ANEXO) throw new N.Erro400('arquivo grande demais (máx. 300 MB)');
    const dados = Buffer.from(await req.arrayBuffer());
    if (dados.length > LIMITE_ANEXO) throw new N.Erro400('arquivo grande demais (máx. 300 MB)');
    const nome = decodeURIComponent(String(req.headers.get('x-nome') || 'arquivo'));
    const tipo = String(req.headers.get('content-type') || 'application/octet-stream').split(';')[0];
    return json({ anexo: await N.salvarAnexo(s, { nome, tipo, dados }) });
  }
  if (acao === 'mensagens' && metodo === 'POST') {
    const b = await lerJson(req);
    const { conteudo, anexos } = N.montarConteudo(s, b.texto, b.anexos);
    if (b.voz) s.notaPendente = [s.notaPendente, s.meta.jorel ? N.NOTA_VOZ_JOREL : N.NOTA_VOZ].filter(Boolean).join('\n\n');
    s.enviar({ texto: b.texto, conteudo, anexos });
    return json({ ok: true });
  }
  if (acao === 'parar' && metodo === 'POST') {
    await s.parar();
    return json({ ok: true });
  }
  if (acao === 'pc' && metodo === 'POST') {
    const b = await lerJson(req);
    if (b.acao !== 'parar') throw new N.Erro400('ação inválida');
    await s.pararPc();
    return json({ ok: true });
  }
  if (acao === 'contexto' && metodo === 'GET') return json({ contexto: await s.atualizarContexto() });
  if (acao === 'diff' && metodo === 'GET') return json({ diff: await s.diff() });
  if (acao === 'descartar' && metodo === 'POST') {
    await s.descartar((await lerJson(req)).caminho);
    return json({ diff: await s.diff() });
  }
  if (acao === 'voltar' && metodo === 'POST') {
    const b = await lerJson(req);
    // { ate: uuid da mensagem do usuário }: apaga a conversa dali para baixo (tela + contexto do Claude)
    if (b.ate) return json({ ...(await s.voltarPara(String(b.ate))), sessao: s.publica() });
    return json({ resultado: await s.voltar('', { simular: !!b.simular }) });
  }
  if (acao === 'worktree' && metodo === 'DELETE') {
    previews.parar(s.meta.id);
    return json(await s.removerWorktree());
  }
  if (acao === 'preview' && metodo === 'GET') {
    const raiz = (await N.raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
    return json({ preview: previews.estado(s.meta.id), salvo: previews.comandoSalvo(raiz), sugerido: N.sugerirComando(s.meta.pasta) });
  }
  if (acao === 'preview' && metodo === 'POST') {
    const b = await lerJson(req);
    const raiz = (await N.raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
    const comando = String(b.comando || previews.comandoSalvo(raiz) || N.sugerirComando(s.meta.pasta) || '').trim();
    const est = await previews.iniciar(s.meta.id, { pasta: s.meta.pasta, comando });
    previews.salvarComando(raiz, comando);
    s.notaPendente = `(Nota da tela: o preview desta conversa está rodando em ${est.url} (comando: ${comando}). Use essa URL para testar no navegador.)`;
    s.registrar({ k: 'aviso', texto: `▶ Preview subindo em ${est.url} (${comando.replaceAll('{porta}', String(est.porta))})` });
    return json({ preview: est });
  }
  if (acao === 'preview' && metodo === 'DELETE') {
    previews.parar(s.meta.id);
    return json({ ok: true });
  }
  if (acao === 'compactar' && metodo === 'POST') {
    s.compactar('manual, pela tela');
    return json({ ok: true });
  }
  if (acao === 'limite' && metodo === 'POST') {
    const b = await lerJson(req);
    if (s.meta.status !== 'limite') return json({ erro: 'a conversa não está esperando o limite' }, 400);
    if (b.acao === 'agora') s.retomarAposLimite();
    else if (b.acao === 'cancelar') s.cancelarRetomada();
    else return json({ erro: 'acao: agora ou cancelar' }, 400);
    return json({ sessao: s.publica() });
  }
  if (acao === 'automerge' && metodo === 'POST') {
    const b = await lerJson(req);
    return json(await N.autoMerge(s, b.metodo || 'merge'));
  }
  return rotaNaoEncontrada();
});

export const GET = tratar;
export const POST = tratar;
export const PUT = tratar;
export const PATCH = tratar;
export const DELETE = tratar;
