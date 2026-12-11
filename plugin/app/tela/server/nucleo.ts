// Acesso tipado ao núcleo do servidor (plugin/app/nucleo.mjs), publicado em globalThis.__devarea pelo server.mjs.
// Os route handlers não importam os módulos de back: leem tudo daqui.

type Ouvinte = (...args: any[]) => void;

export type Nucleo = {
  VERSAO: string;
  PORTA: number;
  COOKIE: string;
  TOKEN: string;
  AREA: string;
  APP: string;
  PLUGIN: string;
  DADOS: () => string;
  AQUI: string;
  sessoes: any;
  vigias: any;
  tarefas: any;
  previews: any;
  contas: any;
  rede: any;
  projetos: any;
  voz: any;
  taylor: any;
  atualizador: any;
  registroUso: any;
  push: any;
  auditoria: {
    listar(filtros: Record<string, unknown>): { itens: any[]; mais: boolean; cursor: string | null };
    resumo(op: { horas?: number }): any;
    registrar(dados: Record<string, unknown>): any;
  };
  CATEGORIAS_AUDITORIA: Record<string, string>;
  GATILHOS_AUDITORIA: Record<string, string>;
  aparelhoDoCookie(cabecalho: string | null, local: boolean): string | null;
  TIPOS_VIGIA: any;
  eventos: { on(ev: string, fn: Ouvinte): void; off(ev: string, fn: Ouvinte): void };
  emitir(sid: string | null, ev: any): void;
  ligarRede(): Promise<void>;
  desligarRede(): void;
  servidoresRede: Map<string, any>;
  registrarServidor(srv: unknown): void;
  encerrar(): void;
  autoMerge(sessao: any, metodo: string): Promise<any>;
  contexto(pasta: string | null): Promise<any>;
  montarLimites(forcar: boolean): Promise<any>;
  montarGasto(): any;
  sugerirPastas(q: string): any;
  sessoesTerminal(): any[];
  reposConhecidos(): any;
  salvarAnexo(sessao: any, anexo: { nome: string; tipo: string; dados: Buffer }): Promise<any>;
  montarConteudo(sessao: any, texto: string, idsAnexos: string[]): any;
  issues(params: URLSearchParams): Promise<any>;
  statusDoErro(e: unknown): number;
  ehLocal(ip: string): boolean;
  ehPrivado(ip: string): boolean;
  origemReq(req: any): string;
  ehLocalReq(req: any): boolean;
  autorizado(req: any): boolean;
  nomeDoAparelho(userAgent: string | undefined): string;
  estadoTailscale(porta: number): Promise<any>;
  ligarServeTailscale(porta: number, ligar: boolean): Promise<any>;
  instalarTailscale(): void;
  loginTailscale(): Promise<{ url?: string }>;
  abrirNoNavegador(url: string): void;
  Erro400: new (mensagem: string) => Error;
  ErroAtualizacao: new (...args: any[]) => Error & { status: number; ocupadas?: any };
};

export function nucleo(): Nucleo {
  const n = (globalThis as any).__devarea as Nucleo | undefined;
  if (!n) throw new Error('núcleo do dev-area não iniciado');
  return n;
}
