'use client';
import { useCallback, useEffect, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Botao } from '../../../components/Botao';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { ha, paraMs, emQuanto, horaLocal } from '../../../lib/formatacao';

const SEV_IC: Record<string, string> = { aviso: '▲', critico: '!' };
type Nivel = 'normal' | 'aviso' | 'critico';

function nivelJanela(j: any): Nivel {
  const sev = String(j.severidade || '').toLowerCase();
  if (/crit|exceed|reject|error|danger|block|high/.test(sev)) return 'critico';
  if (/warn|aviso|medium|approach/.test(sev)) return 'aviso';
  if (j.pct >= 90) return 'critico';
  if (j.pct >= 70) return 'aviso';
  return 'normal';
}
const nivelLimite = (j: any): Nivel => (j.pct == null ? 'normal' : nivelJanela(j));
const milhar = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : n >= 1e3 ? `${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(n || 0));

function textoVolta(t: unknown): string {
  const ms = paraMs(t);
  if (!ms) return '';
  const d = new Date(ms);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = d.toDateString() === new Date().toDateString() ? '' : ` de ${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}`;
  return `volta às ${hora}${dia} · ${emQuanto(ms)}`;
}

function textoLimite(l: any): string {
  const u = l.utilization != null ? Math.round(l.utilization <= 1 ? l.utilization * 100 : l.utilization) : null;
  const tipo = ({ five_hour: 'sessão de 5 h', seven_day: 'semana', seven_day_opus: 'semana (Opus)', seven_day_sonnet: 'semana (Sonnet)' } as Record<string, string>)[l.rateLimitType] || (l.rateLimitType || '').replace(/_/g, ' ');
  const reset = l.resetsAt ? ` · reseta ${emQuanto(l.resetsAt)} (${horaLocal(l.resetsAt)})` : '';
  return l.status === 'rejected'
    ? `■ Limite da assinatura atingido${tipo ? ` (${tipo})` : ''}${reset}`
    : `▲ Perto do limite da assinatura${tipo ? ` (${tipo}${u != null ? ` · ${u}%` : ''})` : ''}${reset}`;
}

function LinhaLimite({ j }: { j: any }) {
  const nv = nivelLimite(j);
  const temPct = j.pct != null;
  const valor = temPct ? `${Math.round(j.pct)}%` : j.usado != null ? `${j.usado}${j.limite ? ` / ${j.limite}` : ''}` : '—';
  return (
    <div className={`janela nivel-${nv}`}>
      <span className="rot">{SEV_IC[nv] ? <span className="sev-ic">{SEV_IC[nv]}</span> : null}{j.rotulo}</span>
      <span className="pct">{valor}</span>
      {temPct ? (
        <span className="barra" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(j.pct)} aria-label={j.rotulo}>
          <i style={{ width: `${Math.min(100, Math.max(0, j.pct))}%` }} />
        </span>
      ) : null}
      {j.reseta || j.nota ? <span className="reset">{[j.nota, j.reseta ? textoVolta(j.reseta) : ''].filter(Boolean).join(' · ')}</span> : null}
    </div>
  );
}

function CartaoLimite({ it, limiteAtivo }: { it: any; limiteAtivo: any }) {
  const pior = it.janelas.map(nivelLimite).reduce((a: Nivel, n: Nivel): Nivel => (n === 'critico' || a === 'critico' ? 'critico' : n === 'aviso' || a === 'aviso' ? 'aviso' : 'normal'), 'normal');
  const bloq = !!it.bloqueado || (it.id === 'claude' && limiteAtivo?.status === 'rejected');
  const semDados = !it.janelas.length && !it.hoje?.execucoes;
  const estadoTxt = !it.instalado ? 'não instalado' : it.conectado ? (it.como || 'conectado') : 'não conectado';
  const e = it.ultimoErro;
  const reset = it.janelas.find((j: any) => j.reseta)?.reseta;
  return (
    <section className={`lim-card nivel-${bloq ? 'critico' : pior}${bloq ? ' bloqueado' : ''}${it.conectado ? '' : ' off'}`} aria-label={it.nome}>
      <header>
        <b>{it.nome}</b>
        {it.plano ? <span className="chip-padrao">{it.plano}</span> : null}
        <span className="lim-estado">{estadoTxt}</span>
      </header>
      {bloq ? <div className="lim-alerta">{`■ Limite atingido${reset ? ` · ${textoVolta(reset)}` : ''}`}</div> : null}
      {it.id === 'claude' && limiteAtivo?.status === 'allowed_warning' ? <div className="lim-alerta aviso">{textoLimite(limiteAtivo)}</div> : null}
      {it.modelo ? <div className="lim-meta">{`Modelo: ${it.modelo}`}</div> : null}
      {it.janelas.map((j: any, i: number) => <LinhaLimite key={i} j={j} />)}
      {semDados ? <div className="lim-vazio">{it.conectado ? 'sem dados ainda — use uma vez' : 'conecte em 🔑 Contas para ver os limites'}</div> : null}
      {it.id === 'claude' && (it.divisao || []).length ? (
        <details className="lim-det">
          <summary>Divisão por produto (semana)</summary>
          {it.divisao.map((d: any, i: number) => (
            <div className="lim-linha" key={i}>
              <span>{d.nome}</span>
              <span className="mono">{`${Math.round(d.pct ?? 0)}%${d.pctDoLimite != null ? ` · ${Math.round(d.pctDoLimite)}% lim.` : ''}`}</span>
            </div>
          ))}
        </details>
      ) : null}
      {it.extra ? <div className="lim-meta">{`Uso extra: ${it.extra.ativo ? `ligado${it.extra.usado != null ? ` · usado ${it.extra.usado}` : ''}${it.extra.limite != null ? ` de ${it.extra.limite}` : ''}` : 'desligado'}`}</div> : null}
      {it.creditos && (it.creditos.tem || it.creditos.ilimitado) ? <div className="lim-meta">{`Créditos: ${it.creditos.ilimitado ? 'ilimitados' : it.creditos.saldo ?? 'sim'}`}</div> : null}
      {it.hoje && it.hoje.execucoes ? (
        <div className="lim-meta">{`Hoje pela tela: ${it.hoje.execucoes} ${it.hoje.execucoes === 1 ? 'execução' : 'execuções'}${it.hoje.erros ? ` (${it.hoje.erros} com erro)` : ''} · ${milhar(it.hoje.tokens.entrada)} tokens de entrada · ${milhar(it.hoje.tokens.saida)} de saída`}</div>
      ) : null}
      {e ? (
        <div className={`lim-erro${e.tipo === 'limite' ? ' limite' : ''}`} title={e.texto}>
          {`Último ${e.codigo === 429 ? 'limite (429)' : 'erro (503)'} ${horaLocal(e.quando)}${e.modelo ? ` · ${e.modelo}` : ''}${e.limite ? ` · cota ${e.limite}` : ''}${e.tentarEm ? ` · pediu ${e.tentarEm} s` : ''}`}
        </div>
      ) : null}
      <div className="lim-fonte">
        {`Fonte: ${it.fonte}${it.atualizado ? ` · ${ha(it.atualizado)}` : ''}`}
        {it.link ? <a href={it.link} target="_blank" rel="noopener noreferrer">cota real no AI Studio ↗</a> : null}
      </div>
    </section>
  );
}

// GET /api/limites: um cartão por IA com janelas (pct ou usado/limite), reset, uso de hoje pela tela e último erro.
export function ModalLimites({ fechar }: { args?: any; fechar(): void }) {
  const e = useEstado();
  const { toast } = useAcoes();
  const [dados, setDados] = useState<any>(e.limites);
  const [atualizando, setAtualizando] = useState(false);

  // limites que chegam pelo estado (eventos) entram aqui também
  useEffect(() => { if (e.limites) setDados(e.limites); }, [e.limites]);

  const carregar = useCallback(async (forcar = false) => {
    if (forcar) setAtualizando(true);
    try { setDados(await api('GET', `/api/limites${forcar ? '?forcar' : ''}`)); }
    catch (x: any) { if (forcar) toast(x.message); }
    finally { setAtualizando(false); }
  }, [toast]);

  useEffect(() => {
    if (!e.limites || Date.now() - e.limites.atualizado > 60_000) carregar();
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lim = (() => {
    const l = e.limite;
    if (!l || !['allowed_warning', 'rejected'].includes(l.status)) return null;
    const fim = paraMs(l.resetsAt);
    return fim && fim < Date.now() ? null : l;
  })();

  // o Claude usa o uso mais novo que chegou pelo SSE (o servidor só relê a cada minuto)
  const u = e.uso;
  const ias = dados ? dados.ias.map((it: any) => (it.id === 'claude' && u && u.atualizado > (it.atualizado || 0)
    ? { ...it, plano: u.plano || it.plano, janelas: u.janelas || [], divisao: u.divisao || [], extra: u.extra, atualizado: u.atualizado } : it)) : null;

  return (
    <Modal fechar={fechar} className="modal-limites" rotulo="Limites das IAs" titulo={<><span aria-hidden="true">◔</span> Limites das IAs</>}>
      <p className="sub">Uso e limite de cada conta conectada. Os horários estão no seu fuso.</p>
      <div className="lim-lista">
        {ias ? ias.map((it: any) => <CartaoLimite key={it.id} it={it} limiteAtivo={lim} />) : <div className="lim-vazio">carregando…</div>}
      </div>
      <div className="botoes">
        <Botao disabled={atualizando} onClick={() => carregar(true)}>{atualizando ? 'atualizando…' : '↻ Atualizar'}</Botao>
        <Botao variante="primario" onClick={fechar}>Fechar</Botao>
      </div>
    </Modal>
  );
}
