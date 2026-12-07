'use client';
// Modal de importar issues do GitHub (porta abrirIssues/buscarIssues/importarIssues de web/app.js).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { Botao } from '../../../components/Botao';
import { Modal } from '../../../components/Modal';
import { SeletorProjeto } from '../../../components/SeletorProjeto';

type Issue = { number: number; title: string; body?: string; url: string; noQuadro?: boolean; labels?: { name: string }[] };

export function ModalIssues({ fechar }: { args?: any; fechar(): void }) {
  const { toast } = useAcoes();
  const [pasta, setPasta] = useState('');
  const [pronto, setPronto] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());

  const buscar = useCallback(async (p: string) => {
    setIssues([]); setMarcadas(new Set()); setMsg('Buscando…');
    try {
      const r = await api<{ issues: Issue[] }>('GET', `/api/issues?pasta=${encodeURIComponent(p.trim())}`);
      setIssues(r.issues);
      setMsg(r.issues.length ? null : 'Nenhuma issue aberta.');
    } catch (x: any) { setMsg(x.message); }
  }, []);

  useEffect(() => {
    const p = localStorage.getItem('projetoQuadro') || localStorage.getItem('ultimaPasta') || '';
    setPasta(p); setPronto(true);
    if (p) buscar(p);
  }, [buscar]);

  const alternar = (n: number) => setMarcadas((m) => { const x = new Set(m); if (x.has(n)) x.delete(n); else x.add(n); return x; });

  const importar = async () => {
    let n = 0;
    for (const i of issues.filter((x) => marcadas.has(x.number))) {
      try {
        await api('POST', '/api/tarefas', { titulo: i.title, descricao: i.body || '', pasta: pasta.trim(), origem: { tipo: 'github', numero: i.number, url: i.url } });
        n++;
      } catch (x: any) { toast(`#${i.number}: ${x.message}`, 5000); }
    }
    localStorage.setItem('ultimaPasta', pasta.trim());
    fechar();
    toast(`${n} issue${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'}`);
  };

  return (
    <Modal fechar={fechar} rotulo="Importar issues do GitHub">
      <h3><span aria-hidden="true">⇣</span> Importar issues do GitHub</h3>
      <div className="vg-campos">
        <div className="campo-projeto largo"><span>Projeto</span>
          {pronto ? <SeletorProjeto valor={pasta} aoEscolher={(p) => { setPasta(p.pasta); localStorage.setItem('ultimaPasta', p.pasta); buscar(p.pasta); }} /> : null}
        </div>
      </div>
      <div className="is-lista">
        {msg ? <p className="sub">{msg}</p> : issues.map((i) => (
          <label key={i.number} className={`is-item${i.noQuadro ? ' ja' : ''}`}>
            <input type="checkbox" disabled={i.noQuadro} checked={marcadas.has(i.number)} onChange={() => alternar(i.number)} />
            <span><b>{`#${i.number} ${i.title}`}</b>
              <small className="sub">{i.noQuadro ? ' · já está no quadro' : (i.labels || []).map((l) => ` · ${l.name}`).join('')}</small></span>
          </label>
        ))}
      </div>
      <div className="botoes">
        <Botao onClick={fechar}>Cancelar</Botao>
        <Botao variante="primario" disabled={!marcadas.size} onClick={importar}>Importar</Botao>
      </div>
    </Modal>
  );
}
