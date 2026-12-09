import { comErros, json, lerJson } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Erros do cliente (error.tsx / global-error.tsx) vão para o servidor.log, para dar para achar a causa depois.
const corta = (v: unknown, n: number) => String(v ?? '').slice(0, n);

export const POST = comErros(async (req) => {
  const e = await lerJson(req);
  console.error(`${new Date().toISOString()} tela: erro no cliente${e.global ? ' (layout)' : ''} em ${corta(e.rota, 200)}: `
    + `${corta(e.nome, 80)}: ${corta(e.mensagem, 1000)}${e.digest ? ` [digest ${corta(e.digest, 40)}]` : ''}\n${corta(e.pilha, 4000)}`);
  return json({ ok: true });
});
