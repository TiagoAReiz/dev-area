'use client';
// Modal "Ficar de olho" (porta de abrirModalVigia/escolherTipoVigia/criarVigiaDoModal e #modal-vigia).
// args: { conversa: string } (id da conversa que recebe a instrução).
import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from '../../../components/Modal';
import { Botao } from '../../../components/Botao';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { QUANDO } from '../../../lib/tipos';

const TIPOS: [string, string][] = [['pr', 'PR'], ['ci', 'CI / pipeline'], ['comando', 'Comando'], ['claude', 'Slack, Jira, página…'], ['script', 'Script contínuo']];

export function ModalVigia({ args, fechar }: { args?: any; fechar(): void }) {
  const e = useEstado();
  const { toast } = useAcoes();
  const conversa: string | undefined = args?.conversa;
  const s = conversa ? e.sessoes[conversa] : undefined;
  const [tipo, setTipo] = useState('pr');
  const [quando, setQuando] = useState('');
  const [pr, setPr] = useState('');
  const [branch, setBranch] = useState('');
  const [run, setRun] = useState('');
  const [comando, setComando] = useState('');
  const [texto, setTexto] = useState('');
  const [verificar, setVerificar] = useState('');
  const [condicao, setCondicao] = useState('');
  const [script, setScript] = useState('');
  const [filtro, setFiltro] = useState('');
  const [entao, setEntao] = useState('');
  const [repetir, setRepetir] = useState(false);
  const [criando, setCriando] = useState(false);

  const quandos: string[] = e.tiposVigia?.[tipo]?.quando || [];
  const escolher = (t: string) => {
    setTipo(t);
    setQuando((e.tiposVigia?.[t]?.quando || [])[0] ?? '');
    // script contínuo: um evento por ocorrência, como o Monitor (desmarque para parar no primeiro)
    setRepetir(t === 'script');
  };

  useEffect(() => {
    if (!s?.pasta) return;
    let vivo = true;
    api('GET', `/api/contexto?pasta=${encodeURIComponent(s.pasta)}`).then((ctx: any) => {
      if (!vivo) return;
      if (ctx.pr) setPr(String(ctx.pr.number));
      if (ctx.branch && ctx.branch !== 'HEAD') setBranch(ctx.branch);
      if (!ctx.pr && ctx.branch) escolher('ci');
    }).catch(() => { /* sem git/gh */ });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.pasta]);

  // Quando os tipos chegam depois (estado ainda carregando), define o "quando" padrão.
  useEffect(() => { if (!quando && quandos.length) setQuando(quandos[0]); }, [quando, quandos]);

  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    setCriando(true);
    try {
      await api('POST', '/api/vigias', {
        tipo, quando: tipo === 'claude' ? 'condicao' : quando, entao: entao.trim(), repetir, conversa,
        alvo: {
          pr: pr.trim() || undefined, branch: run.trim() ? undefined : branch.trim() || undefined,
          run: run.trim() || undefined, comando: comando.trim() || undefined, texto: texto || undefined,
          verificar: verificar.trim() || undefined, condicao: condicao.trim() || undefined,
          script: script.trim() || undefined, filtro: filtro.trim() || undefined,
        },
      });
      fechar();
      toast('Vigia criado');
    } catch (x: any) {
      toast(x.message, 5000);
    } finally {
      setCriando(false);
    }
  };

  if (!s) return null;
  return (
    <Modal fechar={fechar} rotulo="Ficar de olho">
      <form id="form-vigia" autoComplete="off" onSubmit={criar}>
        <h3><span aria-hidden="true">◎</span> Ficar de olho</h3>
        <p className="sub">Quando acontecer, o Claude recebe a instrução nesta conversa e executa. Você é avisado.</p>
        <div className="segmentos" role="group" aria-label="Tipo de vigia">
          {TIPOS.map(([t, nome]) => (
            <button key={t} type="button" className={tipo === t ? 'sel' : undefined} aria-pressed={tipo === t} onClick={() => escolher(t)}>{nome}</button>
          ))}
        </div>
        {tipo === 'pr' ? <div className="vg-campos">
          <label><span>PR (número ou URL)</span><input value={pr} onChange={(x) => setPr(x.target.value)} /></label>
        </div> : null}
        {tipo === 'ci' ? <div className="vg-campos">
          <label><span>Branch</span><input className="mono" value={branch} onChange={(x) => setBranch(x.target.value)} /></label>
          <label><span>ou run (id/URL)</span><input value={run} onChange={(x) => setRun(x.target.value)} /></label>
        </div> : null}
        {tipo === 'comando' ? <div className="vg-campos">
          <label className="largo"><span>Comando (roda na pasta do projeto)</span>
            <input className="mono" value={comando} onChange={(x) => setComando(x.target.value)} placeholder="curl -sf http://localhost:3000/health" /></label>
          {quando === 'contem' ? <label className="largo"><span>Texto esperado na saída</span><input value={texto} onChange={(x) => setTexto(x.target.value)} /></label> : null}
        </div> : null}
        {tipo === 'claude' ? <div className="vg-campos">
          <label className="largo"><span>O que olhar (onde)</span>
            <input value={verificar} onChange={(x) => setVerificar(x.target.value)} placeholder="thread do deploy no canal #plataforma do Slack" /></label>
          <label className="largo"><span>Quando disparar</span>
            <input value={condicao} onChange={(x) => setCondicao(x.target.value)} placeholder="o João responder / aprovarem a GMUD 1234" /></label>
          <small className="sub">Checagem curta com Haiku pelo Chrome, só leitura, a cada 10 min.</small>
        </div> : null}
        {tipo === 'script' ? <div className="vg-campos">
          <label className="largo"><span>Script (roda direto na pasta do projeto; cada linha impressa é um evento)</span>
            <textarea className="mono" rows={4} spellCheck={false} value={script} onChange={(x) => setScript(x.target.value)} placeholder="Get-Content build.log -Wait -Tail 0" /></label>
          <label className="largo"><span>Filtro (regex, opcional): só linhas que batem disparam</span>
            <input className="mono" value={filtro} onChange={(x) => setFiltro(x.target.value)} placeholder="ERROR|FAILED|Build succeeded" /></label>
          <small className="sub">Como o Monitor do Claude Code, mas sem limite de tempo e continua com a conversa fechada. Inclua no filtro o sucesso e a falha: silêncio não quer dizer que deu certo. Use &quot;tail -n0 -f&quot; / &quot;-Tail 0&quot; para não repetir linhas antigas quando o servidor reiniciar.</small>
        </div> : null}
        {tipo !== 'claude' ? <label className="largo"><span>Quando</span>
          <select value={quando} onChange={(x) => setQuando(x.target.value)}>
            {quandos.length ? quandos.map((q) => <option key={q} value={q}>{QUANDO[q] || q}</option>) : <option value="">—</option>}
          </select></label> : null}
        <label className="largo"><span>Então (o que o Claude faz). Vazio = só avisar</span>
          <textarea rows={3} value={entao} onChange={(x) => setEntao(x.target.value)}
            placeholder="Rode os testes e2e; se passarem, comente no PR que está ok; se falharem, investigue e me mostre a causa." /></label>
        <label className="check"><input type="checkbox" checked={repetir} onChange={(x) => setRepetir(x.target.checked)} /> Continuar vigiando depois de disparar</label>
        <div className="botoes">
          <Botao onClick={fechar}>Cancelar</Botao>
          <Botao type="submit" variante="primario" disabled={criando}>Criar vigia</Botao>
        </div>
      </form>
    </Modal>
  );
}
