'use client';
// Um evento da linha do tempo (seção 'linha do tempo' de web/app.js): mensagens, texto em markdown (escapado),
// ações de ferramenta, agentes, avisos e fim de turno.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAcoes } from '../../../lib/estado';
import { iconeTipo, paraMs, relogio, segundos, tokens } from '../../../lib/formatacao';
import { md } from '../../../lib/markdown';
import { NOME_IA, STATUS_AG } from '../../../lib/tipos';
import { CartaoPergunta, CartaoPermissao } from './Pendentes';

export type Armado = { uuid: string; n: number; arquivos: string[] };

export const rodandoAg = (a: any) => a.status === 'rodando' || a.status === 'pausado';
function duracaoAg(a: any): number {
  if (rodandoAg(a)) return Date.now() - (a.inicio || Date.now());
  if (a.duracao) return a.duracao;
  if (a.fim && a.inicio) return (paraMs(a.fim) || 0) - a.inicio;
  return 0;
}

export function iconeStatus(res: any, ativa: boolean): ReactNode {
  if (!res) return <span className="ic">{ativa ? <span className="girando">◐</span> : '·'}</span>;
  return <span className="ic" title={res.erro ? 'falhou' : 'ok'}>{res.erro ? '✗' : '✓'}</span>;
}

// selo vivo no cartão do agente (liga o evento 'ferramenta' com sessao.agentes[].ferramenta)
export function SeloAgente({ ferramenta, sessao }: { ferramenta: string; sessao: any }) {
  const a = (sessao?.agentes || []).find((x: any) => x.ferramenta === ferramenta);
  const vivo = !!a && rodandoAg(a);
  const [, tic] = useState(0);
  useEffect(() => {
    if (!vivo) return;
    const t = setInterval(() => tic((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [vivo]);
  if (!a) return null;
  const ir = () => {
    const c = document.getElementById(`painel-ag-${a.id}`);
    if (!c) return;
    c.scrollIntoView({ block: 'nearest' });
    c.focus({ preventScroll: true });
  };
  return (
    <button type="button" className={`ag-vivo${vivo ? '' : ' fim'}`} title="Ver no painel de agentes" onClick={ir}>
      {vivo ? <span>{relogio(duracaoAg(a))}</span> : null}
      {vivo ? ` · ${a.segundoPlano ? '2º plano' : 'rodando'}` : `${STATUS_AG[a.status] || a.status} · ${relogio(duracaoAg(a))}`}
    </button>
  );
}

export function AcaoLinha({ ev, res, ativa, sessao }: { ev: any; res?: any; ativa: boolean; sessao: any }) {
  const [aberto, setAberto] = useState(false);
  const txt = [ev.detalhe, res?.resumo && `→ ${res.resumo}`].filter(Boolean).join('\n\n') || '(sem detalhes)';
  return (
    <div className={`acao${res ? (res.erro ? ' falhou' : ' ok') : ''}`} data-ferramenta={ev.id}>
      {iconeStatus(res, ativa)}
      <span className="rot">{ev.rotulo}</span>
      <button type="button" className="res mono" title="Ver detalhes" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{ev.resumo || ''}</button>
      <SeloAgente ferramenta={ev.id} sessao={sessao} />
      {aberto ? <div className="det mono">{txt}</div> : null}
    </div>
  );
}

export function Agente({ ev, res, ativa, sessao, filhos }: { ev: any; res?: any; ativa: boolean; sessao: any; filhos: ReactNode }) {
  const ag = (sessao?.agentes || []).find((x: any) => x.ferramenta === ev.id);
  return (
    <div className="agente" data-ferramenta={ev.id}>
      <div className="ag-cab">
        {iconeStatus(res, ativa || (ag && rodandoAg(ag)))}
        <span className="rot">Agente</span>
        <span>{ev.resumo}</span>
        <SeloAgente ferramenta={ev.id} sessao={sessao} />
      </div>
      <div className="filhos">{filhos}</div>
    </div>
  );
}

// ↶ voltar os arquivos para antes de uma mensagem (1º clique simula e mostra o que muda; 2º executa)
function BotaoVoltar({ ev, armado, aoVoltar }: { ev: any; armado: Armado | null; aoVoltar(ev: any): void }) {
  const a = armado?.uuid === ev.uuid ? armado : null;
  return (
    <button
      type="button" className="btn-voltar fantasma pequeno" aria-label="Voltar os arquivos para antes desta mensagem"
      data-armado={a ? '1' : undefined} title={a ? a.arquivos.join('\n') : 'Voltar os arquivos para antes desta mensagem'}
      onClick={(e) => { e.stopPropagation(); aoVoltar(ev); }}
    >
      {a ? `↶ voltar ${a.n} arquivo${a.n === 1 ? '' : 's'}? clique de novo` : '↶'}
    </button>
  );
}

// ⤺ "Voltar para aqui": apaga a conversa desta mensagem para baixo (1º clique arma por 5 s; 2º executa)
function BotaoCortar({ ev, aoCortar, ativa }: { ev: any; aoCortar(ev: any): Promise<void>; ativa: boolean }) {
  const [armado, setArmado] = useState(false);
  const [indo, setIndo] = useState(false);
  useEffect(() => {
    if (!armado) return;
    const t = setTimeout(() => setArmado(false), 5000);
    return () => clearTimeout(t);
  }, [armado]);
  const titulo = ativa ? 'Pare o turno antes de voltar' : 'Voltar para aqui: apaga esta mensagem e tudo depois dela (o Claude esquece) e devolve o texto ao compositor';
  return (
    <button
      type="button" className="btn-cortar fantasma pequeno" aria-label="Voltar para aqui (apaga desta mensagem para baixo)"
      data-armado={armado ? '1' : undefined} disabled={indo || ativa} title={titulo}
      onClick={async (e) => {
        e.stopPropagation();
        if (!armado) { setArmado(true); return; }
        setArmado(false); setIndo(true);
        try { await aoCortar(ev); } finally { setIndo(false); }
      }}
    >
      {indo ? '…' : armado ? '⤺ apagar daqui para baixo? clique de novo' : '⤺'}
    </button>
  );
}

// Mensagem do usuário: as ações aparecem ao passar o mouse; no celular, com toque longo no balão.
function MsgUser({ ev, podeVoltar, armado, aoVoltar, aoCortar, ativa }: {
  ev: any; podeVoltar: boolean; armado: Armado | null; aoVoltar(ev: any): void; aoCortar?(ev: any): Promise<void>; ativa: boolean;
}) {
  const [aberta, setAberta] = useState(false);
  const toque = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soltar = () => { if (toque.current) clearTimeout(toque.current); toque.current = null; };
  useEffect(() => soltar, []);
  return (
    <div
      className={`msg-user${aberta ? ' acoes-abertas' : ''}`}
      onTouchStart={() => { soltar(); toque.current = setTimeout(() => setAberta((x) => !x), 500); }}
      onTouchEnd={soltar} onTouchMove={soltar} onTouchCancel={soltar}
    >
      {podeVoltar && aoCortar ? <BotaoCortar ev={ev} aoCortar={aoCortar} ativa={ativa} /> : null}
      {podeVoltar ? <BotaoVoltar ev={ev} armado={armado} aoVoltar={aoVoltar} /> : null}
      <div className="balao">{ev.texto}</div>
    </div>
  );
}

type Props = {
  ev: any; sid: string; sessao: any; resposta?: any; pendente: boolean;
  armado: Armado | null; aoVoltar(ev: any): void; aoCortar?(ev: any): Promise<void>;
};

// eventos de nível superior (os de ferramenta ficam nos grupos 'atividade' da linha do tempo)
export function Evento({ ev, sid, sessao, resposta, pendente, armado, aoVoltar, aoCortar }: Props) {
  const { abrirModal } = useAcoes();
  switch (ev.k) {
    case 'ia':
      return <div className="evento-ia">↔ Trocou de <b>{NOME_IA[ev.de] || ev.de}</b> para <b>{NOME_IA[ev.para] || ev.para}</b></div>;
    case 'compactou':
      return (
        <div className="evento-compactou">
          <span aria-hidden="true">🗜 </span><b>Conversa compactada</b>
          {ev.antes ? ` · ${tokens(ev.antes)} → ${tokens(ev.depois || 0)} tokens` : ''}
          {ev.trigger === 'auto' ? ' · automática do Claude Code' : ''}
          <span className="sub"> · o ponto de retomada foi reinjetado; o Claude continua de onde parou</span>
        </div>
      );
    case 'vigia':
      return (
        <div className="evento-vigia">
          {ev.acao === 'criado' ? '◎ Vigiando: ' : ev.acao === 'cancelado' ? '✕ Vigia cancelado: ' : '🔔 '}
          <b>{ev.titulo}</b>{ev.acao === 'criado' && ev.entao ? ` → então: ${ev.entao}` : ''}
        </div>
      );
    case 'user': {
      const selo = ev.origem === 'limite' ? ['⏳ Retomada automática', 'O limite da assinatura voltou: continuando de onde parou.']
        : ev.origem === 'agente' ? ['🤖 Agente', ev.texto]
        : ev.origem === 'atualizacao' ? ['⟳ dev-area atualizado', ev.texto]
        : ev.origem === 'vigia' ? ['◎ Mensagem do vigia', ev.texto] : null;
      if (selo) return <div className="msg-vigia"><span className="selo">{selo[0]}</span>{selo[1]}</div>;
      const anexos: any[] = ev.anexos || [];
      const podeVoltar = ev.uuid && (!sessao?.ia || sessao.ia === 'claude');
      return (
        <>
          {ev.texto ? (
            <MsgUser ev={ev} podeVoltar={!!podeVoltar} armado={armado} aoVoltar={aoVoltar} aoCortar={aoCortar}
              ativa={['trabalhando', 'esperando'].includes(sessao?.status)} />
          ) : null}
          {anexos.length ? (
            <div className="miniaturas">
              {anexos.map((a, i) => (a.tipo.startsWith('image/')
                ? <a key={i} href={a.url} target="_blank" rel="noopener"><img src={a.url} alt={a.nome} /></a>
                : <a key={i} className="arquivo-chip" href={a.url} target="_blank" rel="noopener">{`${iconeTipo(a.tipo)} ${a.nome}`}</a>))}
            </div>
          ) : null}
        </>
      );
    }
    case 'texto':
      return <div className="md" dangerouslySetInnerHTML={{ __html: md(ev.texto) }} />;
    case 'permissao':
      return <CartaoPermissao sid={sid} ev={ev} resp={resposta} pendente={pendente} />;
    case 'pergunta':
      return <CartaoPergunta sid={sid} ev={ev} resp={resposta} pendente={pendente} />;
    case 'fim':
      return (
        <div className={`fim-turno${ev.ok ? '' : ' erro'}`}>
          {ev.ok ? `✓ pronto em ${segundos(ev.duracao)}` : `✗ ${ev.erro || 'erro'}`}
          {!ev.ok && ev.erro === 'limite da assinatura' ? <button type="button" className="mini" onClick={() => abrirModal('limites')}>Ver limites</button> : null}
        </div>
      );
    case 'aviso':
      return (
        <div className={`aviso${ev.nivel === 'erro' ? ' erro' : ''}`}>
          {ev.texto}
          {ev.acao === 'limites' ? <button type="button" className="mini" onClick={() => abrirModal('limites')}>Abrir Limites</button> : null}
        </div>
      );
    case 'ferramenta':
      return <span className="chip-padrao">{`Padrão: ${ev.resumo}`}</span>;
    default:
      return null;
  }
}
