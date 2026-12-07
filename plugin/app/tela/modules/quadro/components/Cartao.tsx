'use client';
// Cartão do quadro (porta cardTarefa/linhaVersao/acoesDoCard/iniciarTarefa de web/app.js).
import { useEffect, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { nomePasta } from '../../../lib/formatacao';
import { STATUS } from '../../../lib/tipos';
import { Botao } from '../../../components/Botao';

export const VERSOES: [string, string][] = [
  ['1', '1 versão'],
  ['2', '2 versões · Opus × Sonnet'],
  ['3', '3 versões · Opus × Sonnet × Haiku'],
  ['2ia', '2 versões · Claude × Codex'],
  ['3ia', '3 versões · Claude × Codex × Gemini'],
  ['2m', '2 versões · mesmo modelo'],
];

type Toast = (texto: string, ms?: number) => void;

export async function iniciarTarefa(t: { id: string }, escolha: string, toast: Toast, recarregar: () => Promise<void>) {
  const versoes = escolha === '2m' ? 2 : escolha === '2ia' ? 2 : escolha === '3ia' ? 3 : Number(escolha) || 1;
  const modelos = escolha === '2' ? ['opus', 'sonnet'] : escolha === '3' ? ['opus', 'sonnet', 'haiku'] : [];
  const ias = escolha === '2ia' ? ['claude', 'codex'] : escolha === '3ia' ? ['claude', 'codex', 'gemini'] : [];
  toast(versoes > 1 ? `Iniciando ${versoes} versões (uma worktree cada)…` : 'Iniciando…');
  try {
    await api('POST', `/api/tarefas/${t.id}/iniciar`, { versoes, modelos, ias, modo: localStorage.getItem('ultimoModo') || 'acceptEdits' });
    await recarregar();
  } catch (x: any) { toast(x.message, 6000); }
}

// botão com confirmação em 2 cliques (sem diálogo do navegador)
function BotaoConfirmar({ rotulo, pergunta, acao, primario = false }: { rotulo: string; pergunta: string; acao(): Promise<unknown>; primario?: boolean }) {
  const { toast } = useAcoes();
  const [armado, setArmado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!armado) return;
    const id = setTimeout(() => setArmado(false), 4000);
    return () => clearTimeout(id);
  }, [armado]);
  const clique = async () => {
    if (armado) {
      setArmado(false); setOcupado(true);
      try { await acao(); } catch (x: any) { toast(x.message, 5000); } finally { setOcupado(false); }
      return;
    }
    setArmado(true);
  };
  return <Botao variante={primario ? ['primario', 'pequeno'] : ['perigo', 'pequeno']} title={pergunta} disabled={ocupado} onClick={(e) => { e.stopPropagation(); clique(); }}>{armado ? 'Confirmar?' : rotulo}</Botao>;
}

type Props = { tarefa: any; diffs: Record<string, any>; pedirDiff(id: string): void };

export function Cartao({ tarefa: t, diffs, pedirDiff }: Props) {
  const e = useEstado();
  const { toast, recarregar } = useAcoes();
  const router = useRouter();
  const [escolha, setEscolha] = useState('1');
  const [arrastando, setArrastando] = useState(false);
  useEffect(() => { setEscolha(localStorage.getItem('versoesQuadro') || '1'); }, []);

  const versoes = (t.conversas || []).map((c: any) => ({ ...c, s: e.sessoes[c.id] }));
  const abrirSessao = (id: string) => router.push(`/conversa/${id}`);
  const pede = versoes.some((v: any) => v.s?.status === 'esperando');

  useEffect(() => {
    if (t.coluna !== 'revisao' && t.coluna !== 'rodando') return;
    for (const v of versoes) if (v.s?.temGit && !diffs[v.id]) pedirDiff(v.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.coluna, versoes.map((v: any) => `${v.id}:${v.s?.temGit}`).join(',')]);

  const mover = (coluna: string) => api('PATCH', `/api/tarefas/${t.id}`, { coluna });
  const varias = versoes.length > 1;

  return (
    <article className={`qd-card${pede ? ' pede' : ''}${arrastando ? ' arrastando' : ''}`} draggable tabIndex={0}
      onDragStart={(ev: DragEvent) => { ev.dataTransfer.setData('text/tarefa', t.id); setArrastando(true); }}
      onDragEnd={() => setArrastando(false)}
      onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.target === ev.currentTarget && versoes[0]) abrirSessao(versoes[0].id); }}>
      <div className="qd-topo">
        <b>{t.titulo}</b>
        {t.origem?.url ? <a href={t.origem.url} target="_blank" rel="noreferrer" className="qd-issue" onClick={(ev) => ev.stopPropagation()}>#{t.origem.numero}</a> : null}
      </div>
      <div className="qd-meta sub"><span className="mono" title={t.pasta}>{nomePasta(t.pasta)}</span>{t.modelo ? ` · ${t.modelo}` : ''}</div>
      {t.descricao ? <p className="qd-desc">{t.descricao.slice(0, 180) + (t.descricao.length > 180 ? '…' : '')}</p> : null}
      {versoes.length ? (
        <div className="qd-versoes">
          {versoes.map((v: any) => {
            const s = v.s;
            const d = diffs[v.id];
            const st = s?.status || v.status || 'nova';
            return (
              <div key={v.id} className={`qd-versao${t.escolhida === v.id && varias ? ' escolhida' : ''}`}>
                <span className={`ponto ${st}`} aria-hidden="true" />
                <span className="qd-v-nome">{varias ? `v${v.versao}` : 'conversa'}{v.modelo ? <small className="sub">{` ${v.modelo}`}</small> : null}</span>
                <span className="qd-v-st sub">{`${STATUS[st] || st}${s?.agentesAtivos ? ` · ${s.agentesAtivos} agente(s)` : ''}`}</span>
                {d?.totais
                  ? <span className="qd-v-diff">{`${d.totais.arquivos} arq `}<span className="add">{`+${d.totais.add}`}</span>{' '}<span className="del">{`−${d.totais.del}`}</span></span>
                  : <span />}
                <span className="qd-v-acoes">
                  <Botao variante="pequeno" onClick={(ev) => { ev.stopPropagation(); abrirSessao(v.id); }}>Abrir</Botao>
                  {varias && t.coluna === 'revisao' ? (
                    <BotaoConfirmar primario rotulo="Escolher" pergunta={`Ficar com a v${v.versao}? As outras versões perdem a worktree e são arquivadas.`}
                      acao={async () => {
                        const r = await api('POST', `/api/tarefas/${t.id}/escolher`, { conversa: v.id });
                        toast(r.avisos?.length ? `Escolhida. Avisos: ${r.avisos.join('; ')}` : `Ficou a v${v.versao}; as outras foram descartadas.`, 6000);
                      }} />
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="qd-acoes">
        {t.coluna === 'fazer' ? (
          <>
            <select className="qd-sel" aria-label="Quantas versões" value={escolha} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => setEscolha(ev.target.value)}>
              {VERSOES.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
            </select>
            <Botao variante={['primario', 'pequeno']} onClick={(ev) => { ev.stopPropagation(); localStorage.setItem('versoesQuadro', escolha); iniciarTarefa(t, escolha, toast, recarregar); }}>▶ Iniciar</Botao>
          </>
        ) : null}
        {t.coluna === 'revisao' && (t.conversas || []).length === 1
          ? <Botao variante="pequeno" onClick={(ev) => { ev.stopPropagation(); abrirSessao(t.conversas[0].id); }}>± Revisar</Botao> : null}
        {t.coluna === 'revisao' || t.coluna === 'rodando'
          ? <Botao variante="pequeno" onClick={(ev) => { ev.stopPropagation(); mover('feito').catch((x) => toast(x.message)); }}>✓ Feito</Botao> : null}
        <Botao variante="pequeno" title="Abrir a pasta da tarefa (ou da versão escolhida) no VS Code"
          onClick={async (ev) => {
            ev.stopPropagation();
            try { await api('POST', '/api/vscode', { tarefa: t.id }); toast('Abrindo no VS Code…'); } catch (x: any) { toast(x.message, 6000); }
          }}>↗ VS Code</Botao>
        {t.coluna === 'feito' ? <Botao variante="pequeno" onClick={(ev) => { ev.stopPropagation(); mover('fazer').catch((x) => toast(x.message)); }}>↺ Reabrir</Botao> : null}
        <BotaoConfirmar rotulo="✕" pergunta="Apagar o card? (as conversas continuam)" acao={() => api('DELETE', `/api/tarefas/${t.id}`)} />
      </div>
    </article>
  );
}
