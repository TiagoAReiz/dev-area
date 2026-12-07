'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Botao } from '../../../components/Botao';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';

const NOMES_EXTRAS: Record<string, string> = { claude: 'Claude', codex: 'Codex' };

// Botão com confirmação em 2 cliques (sem diálogo do navegador).
function BotaoConfirmar({ rotulo, pergunta, acao, aoErro }: { rotulo: string; pergunta: string; acao(): Promise<void>; aoErro(m: string): void }) {
  const [armado, setArmado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!armado) return;
    const t = setTimeout(() => setArmado(false), 4000);
    return () => clearTimeout(t);
  }, [armado]);
  return (
    <Botao variante={['perigo', 'pequeno']} title={pergunta} disabled={ocupado} onClick={async (e) => {
      e.stopPropagation();
      if (!armado) { setArmado(true); return; }
      setArmado(false); setOcupado(true);
      try { await acao(); } catch (x: any) { aoErro(x.message); } finally { setOcupado(false); }
    }}>{armado ? 'Confirmar?' : rotulo}</Botao>
  );
}

// Várias contas (assinaturas) por IA: cada uma com login próprio; plugins, skills e histórico compartilhados.
function ContasExtras({ ia, lista, recarregar }: { ia: string; lista: any[]; recarregar(): Promise<void> }) {
  const { toast } = useAcoes();
  const [nome, setNome] = useState('');
  const rotulo = NOMES_EXTRAS[ia];
  const adicionar = async () => {
    try {
      await api('POST', `/api/contas/${ia}/extra`, { nome });
      toast('Conta criada. Abri um terminal com o login dela; depois clique em Atualizar.', 7000);
      setNome('');
      await recarregar();
    } catch (x: any) { toast(x.message, 6000); }
  };
  return (
    <div className="ct-extras">
      <h4>Contas do {rotulo}</h4>
      {lista.map((c) => (
        <div className="ct-conta" key={c.id || '0'}>
          <span className={`ponto ${c.logado ? 'pronta' : 'esperando'}`} aria-hidden="true" />
          <div className="ct-txt">
            <b>{`${c.nome}${c.padrao ? ' · padrão' : ''}`}</b>
            <small>{c.logado ? [c.email, c.plano || c.como].filter(Boolean).join(' · ') || 'logada' : 'falta login'}</small>
          </div>
          <div className="ct-acoes">
            <Botao variante={c.logado ? 'pequeno' : ['primario', 'pequeno']} onClick={async () => {
              try { await api('POST', `/api/contas/${ia}/extra/${c.id || '0'}/login`); toast('Abri um terminal com o login. Depois clique em Atualizar.', 6000); } catch (x: any) { toast(x.message, 5000); }
            }}>{c.logado ? 'Relogar' : 'Fazer login'}</Botao>
            {c.padrao ? null : (
              <Botao variante="pequeno" title="Conversas novas (e as que não escolheram conta) usam esta" onClick={async () => {
                try { await api('POST', `/api/contas/${ia}/extra/${c.id || '0'}/padrao`); await recarregar(); } catch (x: any) { toast(x.message, 5000); }
              }}>Usar como padrão</Botao>
            )}
            {c.principal ? null : (
              <BotaoConfirmar rotulo="Remover" pergunta={`Remover a conta ${c.nome}? (só tira o login dela daqui; não mexe na assinatura)`}
                aoErro={(m) => toast(m, 5000)}
                acao={async () => { await api('DELETE', `/api/contas/${ia}/extra/${c.id}`); await recarregar(); }} />
            )}
          </div>
        </div>
      ))}
      <div className="ct-nova">
        <input value={nome} placeholder="Nome (ex.: Trabalho)" aria-label={`Nome da nova conta do ${rotulo}`} maxLength={40}
          onChange={(e) => setNome(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }} />
        <Botao variante="pequeno" onClick={adicionar}>+ Adicionar conta</Botao>
      </div>
    </div>
  );
}

export function ModalContas({ fechar }: { args?: any; fechar(): void }) {
  const { toast } = useAcoes();
  const [dados, setDados] = useState<{ contas: any; extras: any } | null>(null);
  const [erro, setErro] = useState('');
  const [instalando, setInstalando] = useState<string | null>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const carregar = useCallback(async () => {
    setErro('');
    try {
      const j = await api('GET', '/api/contas?forcar=1');
      if (vivo.current) setDados({ contas: j.contas || {}, extras: j.extras || {} });
    } catch (x: any) { if (vivo.current) setErro(x.message); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const instalar = async (id: string, nome: string) => {
    setInstalando(id);
    try { await api('POST', `/api/contas/${id}/instalar`); toast(`${nome} instalado`); } catch (x: any) { toast(x.message, 6000); }
    setInstalando(null);
    await carregar();
  };

  return (
    <Modal fechar={fechar} rotulo="Contas das IAs" titulo={<><span aria-hidden="true">🔑</span> Contas das IAs</>}>
      <p className="sub">Cada IA usa o login do próprio CLI (conta ou chave de API no ambiente dele). O dev-area nunca guarda chave.</p>
      <div className="ct-lista">
        {erro ? <p className="sub">{erro}</p>
          : !dados ? <p className="sub">Verificando os CLIs…</p>
            : <>
              {['claude', 'codex', 'gemini'].filter((id) => dados.contas[id]).map((id) => {
                const c = dados.contas[id];
                const st = !c.instalado ? ['parada', 'não instalado'] : c.logado ? ['pronta', `conectado${c.como ? ` · ${c.como}` : ''}`] : ['esperando', 'instalado, falta login'];
                return (
                  <div className="ct-item" key={id}>
                    <span className={`ponto ${st[0]}`} aria-hidden="true" />
                    <div className="ct-txt">
                      <b>{c.nome}</b>
                      <small>{`${st[1]}${c.versao ? ` · v${c.versao}` : ''}`}</small>
                      {c.aviso ? <small className="ct-aviso">{c.aviso}</small> : null}
                    </div>
                    <div className="ct-acoes">
                      {id !== 'claude' && !c.instalado ? (
                        <Botao variante="pequeno" disabled={instalando === id} onClick={() => instalar(id, c.nome)}>
                          {instalando === id ? 'Instalando (npm)…' : 'Instalar'}
                        </Botao>
                      ) : null}
                      {c.ajustarAuth ? (
                        <Botao variante={['primario', 'pequeno']} onClick={async () => {
                          try { await api('POST', '/api/contas/gemini/usar-chave'); toast('Gemini configurado para usar a chave de API'); } catch (x: any) { toast(x.message, 6000); }
                          await carregar();
                        }}>Usar a chave</Botao>
                      ) : null}
                      {id !== 'claude' && c.instalado && !c.ajustarAuth ? (
                        <Botao variante={c.logado ? 'pequeno' : ['primario', 'pequeno']} onClick={async () => {
                          try { await api('POST', `/api/contas/${id}/login`); toast('Abri um terminal com o login. Depois clique em Atualizar.', 6000); } catch (x: any) { toast(x.message, 5000); }
                        }}>{c.logado ? 'Trocar conta' : 'Fazer login'}</Botao>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {['claude', 'codex'].map((ia) => <ContasExtras key={ia} ia={ia} lista={dados.extras?.[ia] || []} recarregar={carregar} />)}
            </>}
      </div>
      <div className="botoes">
        <Botao onClick={() => carregar()}>↻ Atualizar</Botao>
        <Botao variante="primario" onClick={fechar}>Fechar</Botao>
      </div>
    </Modal>
  );
}
