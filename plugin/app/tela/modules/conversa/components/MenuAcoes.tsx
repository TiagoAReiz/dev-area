'use client';
// Menu "⋯" do cabeçalho: renomear, IA/conta/modelo/effort/permissões ao vivo, copiar pasta, VS Code, compactar,
// auto merge, remover worktree, arquivar e apagar (confirmação em duas etapas, sem diálogo do navegador).
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Popover } from '../../../components/Popover';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { EFFORTS, IAS_OPCOES, MODELOS, MODOS, NOME_IA } from '../../../lib/tipos';
import { useBastao } from '../../../lib/bastao';

type Props = { sessao: any; renomear(): void; autoMerge(): Promise<void>; removerWorktree(): Promise<void> };

export function MenuAcoes({ sessao: s, renomear, autoMerge, removerWorktree }: Props) {
  const estado = useEstado();
  const { toast } = useAcoes();
  const router = useRouter();
  const { paraJorel } = useBastao();
  const [aberto, setAberto] = useState(false);
  const [armado, setArmado] = useState<'apagar' | 'worktree' | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!armado) return undefined; const t = setTimeout(() => setArmado(null), 4000); return () => clearTimeout(t); }, [armado]);
  useEffect(() => {
    if (!aberto) setArmado(null);
    else caixa.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
  }, [aberto]);

  const ocupado = ['trabalhando', 'esperando'].includes(s.status);
  const outra = s.ia && s.ia !== 'claude';
  const contas: any[] = (estado.contas || {})[s.ia || 'claude'] || [];
  const wt = s.worktree && !s.worktree.removida ? s.worktree : null;
  const patch = (corpo: any, ok: string) => api('PATCH', `/api/sessoes/${s.id}`, corpo).then(() => toast(ok)).catch((x) => toast(x.message, 5000));
  const fechar = () => { setAberto(false); botao.current?.focus(); };
  const executar = (fn: () => Promise<unknown> | void) => async () => { setAberto(false); try { await fn(); } catch (x: any) { toast(x.message, 6000); } };

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const bs = [...(caixa.current?.querySelectorAll<HTMLElement>('button, select') || [])];
    const i = bs.indexOf(document.activeElement as HTMLElement);
    bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus();
  };
  const rotulo = { display: 'grid', gap: 2, padding: '4px 10px', fontSize: 11.5 } as const;

  return (
    <div className="cab-fixos" ref={caixa}>
      <button ref={botao} type="button" className="fantasma pequeno" title="Mais" aria-label="Mais opções" aria-haspopup="menu" aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}>⋯</button>
      {aberto ? (
        <Popover className="menu" aoFechar={fechar} ignorar={caixa}>
          <div role="menu" style={{ display: 'contents' }} onKeyDown={teclas}>
            <button type="button" role="menuitem" onClick={() => { setAberto(false); renomear(); }}>Renomear</button>
            <label style={rotulo}>IA
              <select disabled={ocupado} aria-label="IA" title="IA desta conversa (troca na hora; a nova recebe o resumo do que rolou)" value={s.ia || 'claude'}
                onChange={(e) => { const ia = e.target.value; patch({ ia }, `Agora com ${NOME_IA[ia]}: a próxima mensagem leva o resumo da conversa`); }}>
                {IAS_OPCOES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            {contas.length > 1 ? (
              <label style={rotulo}>Conta
                <select disabled={ocupado} aria-label="Conta" title="Conta (assinatura) usada nesta conversa: troca na hora e continua a mesma sessão" value={s.conta || '0'}
                  onChange={(e) => { const c = contas.find((x) => (x.id || '0') === e.target.value); patch({ conta: e.target.value }, `Conta trocada: a próxima mensagem já usa ${c?.nome || ''}`); }}>
                  {contas.map((c) => <option key={c.id || '0'} value={c.id || '0'}>{`👤 ${c.nome}`}</option>)}
                </select>
              </label>
            ) : null}
            {!outra ? (
              <>
                <label style={rotulo}>Modelo
                  <select aria-label="Modelo" title="Modelo" value={s.modelo || ''} onChange={(e) => patch({ modelo: e.target.value }, 'Modelo trocado')}>
                    {MODELOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
                <label style={rotulo}>Effort
                  <select aria-label="Effort" title="Effort: quanto o modelo pensa (vale a partir da próxima resposta)" value={s.effort || ''}
                    onChange={(e) => { const v = e.target.value; patch({ effort: v }, v ? `Effort ${v} a partir da próxima resposta` : 'Effort padrão do modelo'); }}>
                    {EFFORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              </>
            ) : null}
            <label style={rotulo}>Permissões
              <select aria-label="Permissões" title="Permissões" value={s.modo || 'default'} onChange={(e) => patch({ modo: e.target.value }, 'Permissões trocadas')}>
                {MODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            {s.pc ? (
              <label style={{ ...rotulo, display: 'flex', alignItems: 'center', gap: 6 }} title="Deixa o Claude operar apps do desktop do Windows nesta conversa">
                <input type="checkbox" checked={!!s.pc.ligado}
                  onChange={(e) => { const marcado = e.target.checked; patch({ pc: marcado }, marcado ? 'Controle do PC ligado' : 'Controle do PC desligado'); }} />
                🖱 Controle do PC
              </label>
            ) : null}
            <button type="button" role="menuitem" onClick={executar(() => navigator.clipboard.writeText(s.pasta).then(() => toast('Caminho copiado')))}>Copiar caminho da pasta</button>
            <button type="button" role="menuitem" title="Abre a pasta desta conversa (ou a worktree) no VS Code"
              onClick={executar(async () => { await api('POST', '/api/vscode', { sessao: s.id }); toast('Abrindo no VS Code…'); })}>↗ Abrir no VS Code</button>
            <button type="button" role="menuitem" disabled={ocupado} title={ocupado ? 'Espere a resposta terminar' : 'Resume a conversa agora e segue de onde parou'}
              onClick={executar(() => api('POST', `/api/sessoes/${s.id}/compactar`))}>🗜 Compactar conversa</button>
            {s.temGit && !s.worktree?.removida ? (
              <button type="button" role="menuitem" title="Mergeia o PR agora se estiver pronto; senão mergeia sozinho quando aprovarem e o CI passar"
                onClick={executar(autoMerge)}>⇢ Auto merge</button>
            ) : null}
            {!s.pai && !s.jorel ? (
              <button type="button" role="menuitem" title="Passa o bastão para o Jorel, o parceiro de código (contexto separado; leva um resumo desta conversa)"
                onClick={executar(() => paraJorel(s.id, { ouvir: false }))}>🤠 Chamar Jorel</button>
            ) : null}
            {!s.pai && !s.jorel ? (
              <button type="button" role="menuitem" title="A conversa principal (a Taylor) é a que o celular e o /taylor abrem"
                onClick={executar(() => patch({ principal: !s.principal }, s.principal ? 'Deixou de ser a conversa principal' : 'Agora é a conversa principal: o celular abre nela'))}>
                {s.principal ? '★ Deixar de ser principal' : '☆ Tornar principal'}</button>
            ) : null}
            <button type="button" role="menuitem" onClick={executar(() => api('PATCH', `/api/sessoes/${s.id}`, { arquivada: !s.arquivada }))}>{s.arquivada ? 'Desarquivar' : 'Arquivar'}</button>
            {wt ? (
              <button type="button" role="menuitem" className="texto-perigo" onClick={() => {
                if (armado !== 'worktree') { setArmado('worktree'); return; }
                setAberto(false); removerWorktree().catch((x) => toast(x.message, 6000));
              }}>{armado === 'worktree' ? 'Clique de novo para remover a worktree' : 'Remover worktree'}</button>
            ) : null}
            <button type="button" role="menuitem" className="texto-perigo" onClick={async () => {
              if (armado !== 'apagar') { setArmado('apagar'); return; }
              setAberto(false);
              try { await api('DELETE', `/api/sessoes/${s.id}`); router.push('/'); } catch (x: any) { toast(x.message); }
            }}>{armado === 'apagar' ? 'Clique de novo para apagar' : 'Apagar conversa'}</button>
          </div>
        </Popover>
      ) : null}
    </div>
  );
}
