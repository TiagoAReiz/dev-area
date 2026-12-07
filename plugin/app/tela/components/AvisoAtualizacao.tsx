'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useAcoes, useEstado } from '../lib/estado';
import { Botao } from './Botao';
import { Popover } from './Popover';

// Atualizar o dev-area pela tela (porta de web/atualizar.js): selo quando há versão nova, popover com as ações
// e a volta automática: quando o servidor reinicia na versão nova, a página recarrega na mesma conversa.
// A paleta (Ctrl+K) abre o popover disparando window.dispatchEvent(new Event(EVENTO_ABRIR_ATUALIZACAO)).
export const EVENTO_ABRIR_ATUALIZACAO = 'devarea:atualizar';
const FASES_RODANDO = ['baixando', 'preparando'];

function Lista({ itens }: { itens: any[] }) {
  return <ul className="atz-ocupadas">{itens.map((o, i) => <li key={i}><b>{o.titulo}</b>{` · ${o.motivo}`}</li>)}</ul>;
}

// Servidor reiniciando: mostra o aviso e espera o novo responder (outro pid) para recarregar.
function Reiniciando({ para, pidInicial }: { para?: string; pidInicial: number | null }) {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    const inicio = Date.now();
    const t = setInterval(async () => {
      try {
        const s = await (await fetch('/api/saude', { cache: 'no-store' })).json();
        if (pidInicial && s.pid !== pidInicial) { clearInterval(t); location.reload(); return; } // o hash é mantido
      } catch { /* trocando de servidor */ }
      if (Date.now() - inicio > 90_000) { clearInterval(t); setFalhou(true); }
    }, 500);
    return () => clearInterval(t);
  }, [pidInicial]);
  return (
    <div id="atualizando" role="status" aria-live="polite">
      <div className="atz-caixa">
        {falhou ? (
          <>
            <b>A tela não voltou sozinha.</b>
            <span className="sub">Abra pelo atalho dev-area (ou veja ~/.dev-area/app/servidor.log).</span>
          </>
        ) : (
          <>
            <div className="atz-giro" aria-hidden="true" />
            <b>{`Atualizando o dev-area${para ? ` para ${para}` : ''}…`}</b>
            <span className="sub">Volto nesta mesma conversa em segundos.</span>
          </>
        )}
      </div>
    </div>
  );
}

export function AvisoAtualizacao() {
  const e = useEstado();
  const { toast } = useAcoes();
  // resposta mais nova da API (vale até chegar outro estado/evento)
  const [resp, setResp] = useState<any>(null);
  useEffect(() => { setResp(null); }, [e.atualizacao]);
  const st = resp ?? e.atualizacao;
  const local = e.local;
  const [aberto, setAberto] = useState(false);
  const [ocupadas, setOcupadas] = useState<any[] | null>(null);
  const [pidInicial, setPidInicial] = useState<number | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const faseAntes = useRef<string | undefined>(undefined);
  const versaoInicial = useRef('');
  const verificando = useRef(false);

  useEffect(() => {
    fetch('/api/saude').then((r) => r.json()).then((s) => setPidInicial(s.pid)).catch(() => {});
  }, []);

  // /api/estado (também a cada reconexão): versão mudou desde que a página abriu? recarrega.
  useEffect(() => {
    if (!e.carregado || !e.versao) return;
    if (!versaoInicial.current) { versaoInicial.current = e.versao; return; }
    if (e.versao !== versaoInicial.current) location.reload();
  }, [e.carregado, e.versao]);

  // Transições de fase (evento "atualizacao" do servidor): avisos e fechar o popover ao reiniciar.
  useEffect(() => {
    if (!st) return;
    const antes = faseAntes.current;
    faseAntes.current = st.fase;
    if (st.fase === 'reiniciando') { setAberto(false); setOcupadas(null); }
    if (antes && antes !== st.fase && st.fase === 'ocioso' && st.mensagem) toast(st.mensagem, 6000);
    if (antes && antes !== st.fase && st.fase === 'erro') toast(st.erro, 8000);
  }, [st, toast]);

  const verificar = useCallback(async () => {
    setResp((await api('GET', '/api/atualizar?verificar')).atualizacao);
  }, []);

  const abrir = useCallback(() => {
    if (!local) { toast('Só dá para atualizar pelo próprio computador.'); return; }
    setAberto(true);
    if (!st?.verificadoEm && !verificando.current) {
      verificando.current = true;
      api('GET', '/api/atualizar?verificar').then((j) => setResp(j.atualizacao)).catch(() => {}).finally(() => { verificando.current = false; });
    }
  }, [local, st, toast]);

  useEffect(() => {
    const h = () => abrir();
    window.addEventListener(EVENTO_ABRIR_ATUALIZACAO, h);
    return () => window.removeEventListener(EVENTO_ABRIR_ATUALIZACAO, h);
  }, [abrir]);

  const fechar = () => { setAberto(false); setOcupadas(null); };

  async function pedir(corpo: unknown) {
    const r = await fetch('/api/atualizar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) { setOcupadas(j.ocupadas || []); return; }
    if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
    setOcupadas(null);
    if (j.atualizacao) setResp(j.atualizacao);
  }

  const f: string = st?.fase || 'ocioso';
  const rotulo = !st ? '' : FASES_RODANDO.includes(f) ? '⟳ atualizando…'
    : f === 'esperando-livre' ? '⏳ atualiza quando livre'
      : f === 'erro' ? '⚠ atualização'
        : st.temNova ? `⬆ Versão nova ${st.disponivel} · atualizar` : '';
  const titulo = !st ? '' : st.temNova ? `Versão nova do dev-area: ${st.disponivel} (rodando ${st.atual}). Clique para atualizar.` : (st.mensagem || st.erro || '');

  // botão que roda a ação, desabilitado enquanto espera, com o erro em toast
  const Acao = ({ txt, fn, cls }: { txt: string; fn(): Promise<unknown>; cls: any }) => {
    const [ocupado, setOcupado] = useState(false);
    return (
      <Botao variante={cls} disabled={ocupado} onClick={async () => {
        setOcupado(true);
        try { await fn(); } catch (x: any) { toast(x.message, 6000); } finally { setOcupado(false); }
      }}>{txt}</Botao>
    );
  };

  return (
    <>
      <button ref={botao} id="btn-atualizar" className={`fantasma pequeno btn-atualizar${f === 'erro' ? ' erro' : ''}`}
        hidden={!rotulo || !local} aria-haspopup="dialog" aria-controls="pop-atualizar" title={titulo}
        onClick={() => (aberto ? fechar() : abrir())}>{rotulo}</button>
      {aberto ? (
        <Popover aoFechar={fechar} ignorar={botao} className="pop-atualizar">
          <div id="pop-atualizar" role="dialog" aria-label="Atualizar o dev-area">
            <h4>
              Atualizar o dev-area
              <Botao variante={['fantasma', 'pequeno']} aria-label="Fechar" onClick={fechar}>✕</Botao>
            </h4>
            <div className="meta">{`Rodando ${st?.atual || '?'}${st?.disponivel && st.temNova ? ` · disponível ${st.disponivel}` : st?.disponivel ? ' · é a mais nova' : ''}`}</div>
            {st?.erro && f === 'erro' ? <p className="atz-erro">{st.erro}</p> : null}
            {st?.mensagem && f !== 'erro' ? <p>{st.mensagem}</p> : null}
            {ocupadas?.length && f !== 'esperando-livre'
              ? <p className="sub">Tem conversa em andamento (reiniciar agora cortaria):<Lista itens={ocupadas} /></p> : null}
            {f === 'esperando-livre' && st?.ocupadas?.length ? <Lista itens={st.ocupadas} /> : null}
            <p className="sub">Baixa a versão nova, reinicia a tela e volta nesta conversa. Conversas, vigias e tarefas ficam como estão.</p>
            <div className="atz-acoes">
              {f === 'ocioso' || f === 'erro' ? (
                <>
                  {ocupadas?.length
                    ? <Acao txt="Atualizar quando ficar livre" cls={['primario', 'pequeno']} fn={() => pedir({ quandoLivre: true })} />
                    : <Acao txt={st?.temNova ? `Atualizar para ${st.disponivel}` : 'Atualizar agora'} cls={['primario', 'pequeno']} fn={() => pedir({})} />}
                  <Acao txt="Verificar de novo" cls={['fantasma', 'pequeno']} fn={verificar} />
                </>
              ) : null}
              {f === 'esperando-livre'
                ? <Acao txt="Cancelar" cls={['fantasma', 'pequeno']} fn={async () => { setResp((await api('DELETE', '/api/atualizar')).atualizacao); setOcupadas(null); }} /> : null}
            </div>
          </div>
        </Popover>
      ) : null}
      {f === 'reiniciando' ? <Reiniciando para={st?.para} pidInicial={pidInicial} /> : null}
    </>
  );
}
