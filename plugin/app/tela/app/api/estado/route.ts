import os from 'node:os';
import { comErros, ehLocal, json } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const n = nucleo();
  return json({ local: ehLocal(req), versao: n.VERSAO, atualizacao: n.atualizador.estado(), sessoes: n.sessoes.lista(), terminal: n.sessoesTerminal(), vigias: n.vigias.todas(), tiposVigia: n.TIPOS_VIGIA, tarefas: n.tarefas.todas(), contas: n.contas.publico(), config: n.sessoes.config(), home: os.homedir() });
});
