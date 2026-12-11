'use client';
// Linha do tempo da conversa (seção 'linha do tempo' de web/app.js): agrupa as ferramentas em 'atividade' recolhida,
// agentes com filhos, texto ao vivo (delta), rolagem para o fim e aviso de 'novas mensagens' quando o usuário subiu.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { md } from '../../../lib/markdown';
import { AcaoLinha, Agente, Evento, rodandoAg, type Armado } from './Evento';

type Entrada = { ev: any; filhos: any[] };
type Bloco = { tipo: 'ev'; ev: any; i: number } | { tipo: 'grupo'; entradas: Entrada[]; i: number };

function montarBlocos(eventos: any[]): Bloco[] {
  const blocos: Bloco[] = [];
  let grupo: Entrada[] | null = null;
  const agentes = new Map<string, Entrada>();
  eventos.forEach((ev, i) => {
    switch (ev.k) {
      case 'ferramenta': {
        if (ev.tipo === 'plano' || ev.tipo === 'oculta') return;
        if (ev.pai && agentes.has(ev.pai)) { agentes.get(ev.pai)!.filhos.push(ev); return; }
        if (ev.tipo === 'padrao') { grupo = null; blocos.push({ tipo: 'ev', ev, i }); return; }
        if (!grupo) { grupo = []; blocos.push({ tipo: 'grupo', entradas: grupo, i }); }
        const entrada: Entrada = { ev, filhos: [] };
        grupo.push(entrada);
        if (ev.tipo === 'agente') agentes.set(ev.id, entrada);
        return;
      }
      case 'subtexto':
        agentes.get(ev.pai)?.filhos.push(ev);
        return;
      case 'ia': case 'compactou': case 'vigia': case 'user': case 'texto': case 'permissao': case 'pergunta': case 'fim':
        grupo = null; blocos.push({ tipo: 'ev', ev, i }); return;
      case 'aviso':
        blocos.push({ tipo: 'ev', ev, i }); return;
      default: return;
    }
  });
  return blocos;
}

function Atividade({ entradas, ultima, ativa, trabalhandoAqui, resultados, sessao }: {
  entradas: Entrada[]; ultima: boolean; ativa: boolean; trabalhandoAqui: boolean; resultados: Map<string, any>; sessao: any;
}) {
  const n = entradas.length;
  const ag = entradas.filter((e) => e.ev.tipo === 'agente').length;
  const ids = entradas.flatMap((e) => [e.ev.id, ...e.filhos.map((f) => f.id)]);
  const agVivo = (sessao?.agentes || []).some((a: any) => ids.includes(a.ferramenta) && rodandoAg(a));
  const forcado = trabalhandoAqui || (ag > 0 && ultima && ativa) || agVivo;
  const [aberto, setAberto] = useState(forcado);
  useEffect(() => { if (forcado) setAberto(true); }, [forcado]);

  const acao = (ev: any, filhos: any[]): ReactNode => {
    const res = resultados.get(ev.id);
    if (ev.tipo === 'agente') {
      return (
        <Agente key={ev.id} ev={ev} res={res} ativa={ativa} sessao={sessao} filhos={filhos.map((f, i) => (f.k === 'subtexto'
          ? <div className="subtexto" key={`s${i}`}>{f.texto}</div>
          : <AcaoLinha key={f.id} ev={f} res={resultados.get(f.id)} ativa={ativa} sessao={sessao} />))}
        />
      );
    }
    return <AcaoLinha key={ev.id} ev={ev} res={res} ativa={ativa} sessao={sessao} />;
  };

  return (
    <details className={`atividade${trabalhandoAqui ? ' viva' : ''}`} open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>
        {trabalhandoAqui ? <span className="girando">◐</span> : <span className="ok-ic">✓</span>}
        {`${n} ${n === 1 ? 'ação' : 'ações'}${ag ? ` · ${ag} agente${ag > 1 ? 's' : ''}` : ''}`}
        {agVivo ? <span style={{ color: 'var(--ciano)', fontWeight: 600 }}>· agente rodando</span> : null}
      </summary>
      <div className="acoes">{entradas.map((e) => acao(e.ev, e.filhos))}</div>
    </details>
  );
}

export function LinhaDoTempo({ sid, eventos, pendentes, delta, sessao }: { sid: string; eventos: any[]; pendentes: string[]; delta: string; sessao: any }) {
  const { toast } = useAcoes();
  const linha = useRef<HTMLDivElement>(null);
  const perto = useRef(true);
  const primeira = useRef(true);
  const [novas, setNovas] = useState(false);
  const [armado, setArmado] = useState<(Armado & { expira: number }) | null>(null);
  const armadoRef = useRef(armado);
  armadoRef.current = armado;

  const ativa = ['trabalhando', 'esperando'].includes(sessao?.status);
  const blocos = useMemo(() => montarBlocos(eventos), [eventos]);
  const respostas = useMemo(() => new Map(eventos.filter((e) => e.k === 'resposta').map((e) => [e.id, e])), [eventos]);
  const resultados = useMemo(() => new Map<string, any>(eventos.filter((e) => e.k === 'resultado').map((e) => [e.id, e])), [eventos]);
  const grupos = blocos.filter((b) => b.tipo === 'grupo');
  const ultimoFim = eventos[eventos.length - 1]?.k === 'fim';

  const rolarFim = useCallback(() => {
    const l = linha.current;
    if (l) l.scrollTop = l.scrollHeight;
    perto.current = true; setNovas(false);
  }, []);

  // outra conversa: recomeça no fim
  useEffect(() => { primeira.current = true; setNovas(false); setArmado(null); }, [sid]);

  // novos eventos: acompanha se o usuário está perto do fim; senão avisa
  useLayoutEffect(() => {
    if (!eventos.length) return;
    if (primeira.current || perto.current) { primeira.current = false; rolarFim(); }
    else setNovas(true);
  }, [eventos.length, rolarFim]);

  // texto ao vivo: acompanha só quando está perto do fim
  useLayoutEffect(() => {
    const l = linha.current;
    if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 200) l.scrollTop = l.scrollHeight;
  }, [delta]);

  const aoRolar = () => {
    const l = linha.current;
    if (!l) return;
    perto.current = l.scrollHeight - l.scrollTop - l.clientHeight < 160;
    if (perto.current) setNovas(false);
  };

  const aoClicar = (e: React.MouseEvent) => {
    const alvo = e.target as HTMLElement;
    if (alvo.classList?.contains('copiar')) {
      const cod = alvo.nextElementSibling?.textContent || '';
      navigator.clipboard.writeText(cod).then(() => toast('Copiado'));
    }
  };

  const voltar = async (ev: any) => {
    const rota = `/api/sessoes/${sid}/voltar/${encodeURIComponent(ev.uuid)}`;
    const a = armadoRef.current;
    try {
      if (a && a.uuid === ev.uuid && a.expira > Date.now()) {
        setArmado(null);
        await api('POST', rota, {});
        toast('Arquivos voltaram para antes dessa mensagem');
        return;
      }
      const { resultado } = await api('POST', rota, { simular: true });
      const arquivos = ((resultado.filesChanged || []) as string[]).map((f) => f.split(/[\\/]/).pop() as string);
      if (!arquivos.length) { toast('Nada para voltar a partir dessa mensagem'); return; }
      setArmado({ uuid: ev.uuid, n: arquivos.length, arquivos, expira: Date.now() + 8000 });
      setTimeout(() => setArmado((x) => (x?.uuid === ev.uuid ? null : x)), 8000);
    } catch (x: any) { toast(x.message, 6000); }
  };

  // ⤺ voltar para aqui: o servidor corta os eventos (o evento 'cortou' atualiza a tela) e devolve o texto para o compositor
  const cortar = async (ev: any) => {
    try {
      const r = await api('POST', `/api/sessoes/${sid}/voltar`, { ate: ev.uuid });
      window.dispatchEvent(new CustomEvent('devarea:preencher', { detail: { sessao: sid, texto: r.texto || '' } }));
      const ags = (r.agentes || []) as any[];
      const anexos = (r.anexos || []).length;
      toast([
        `Voltei para antes dessa mensagem (${r.removidos} ${r.removidos === 1 ? 'evento apagado' : 'eventos apagados'}); o texto está no compositor.`,
        anexos ? `${anexos} anexo${anexos > 1 ? 's' : ''} não volta${anexos > 1 ? 'm' : ''}: anexe de novo se precisar.` : '',
        ags.length ? `${ags.length} agente${ags.length > 1 ? 's' : ''} criado${ags.length > 1 ? 's' : ''} depois continua${ags.length > 1 ? 'm' : ''} existindo: ${ags.map((a) => a.titulo).join(', ')}.` : '',
      ].filter(Boolean).join(' '), 7000);
    } catch (x: any) { toast(x.message, 6000); }
  };

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div id="linha" ref={linha} aria-live="off" onScroll={aoRolar} onClick={aoClicar}>
        {blocos.map((b) => (
          <div className="bloco" key={b.i}>
            {b.tipo === 'grupo'
              ? <Atividade
                  entradas={b.entradas} ultima={grupos[grupos.length - 1] === b} ativa={ativa} sessao={sessao} resultados={resultados}
                  trabalhandoAqui={grupos[grupos.length - 1] === b && ativa && !ultimoFim} />
              : <Evento
                  ev={b.ev} sid={sid} sessao={sessao} resposta={respostas.get(b.ev.id)}
                  pendente={!respostas.has(b.ev.id) && pendentes.includes(b.ev.id)}
                  armado={armado && armado.expira > Date.now() ? armado : null} aoVoltar={voltar} aoCortar={cortar} />}
          </div>
        ))}
        <div className="bloco" id="vivo" aria-live="polite">
          {delta
            ? <div className="md digitando" dangerouslySetInnerHTML={{ __html: md(delta) }} />
            : sessao?.status === 'trabalhando' && eventos[eventos.length - 1]?.k !== 'ferramenta'
              ? <div className="aviso"><span className="girando">◐</span> pensando…</div> : null}
        </div>
      </div>
      {novas ? (
        <button type="button" className="ir-pendente" style={{ bottom: 8 }} onClick={rolarFim}>Novas mensagens ↧</button>
      ) : null}
    </div>
  );
}
