'use client';
// Modal de nova tarefa (porta abrirNovaTarefa/criarTarefa de web/app.js).
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { MODELOS } from '../../../lib/tipos';
import { Botao } from '../../../components/Botao';
import { Modal } from '../../../components/Modal';
import { SeletorProjeto } from '../../../components/SeletorProjeto';
import { iniciarTarefa } from './Cartao';

export function ModalTarefa({ fechar }: { args?: any; fechar(): void }) {
  const { toast, recarregar } = useAcoes();
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [pasta, setPasta] = useState('');
  const [modelo, setModelo] = useState('');
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    setPasta(localStorage.getItem('projetoQuadro') || localStorage.getItem('ultimaPasta') || '');
    setModelo(localStorage.getItem('ultimoModelo') || '');
    setPronto(true);
  }, []);

  const criar = async (iniciar: boolean) => {
    const corpo = { titulo: titulo.trim(), descricao: descricao.trim(), pasta: pasta.trim(), modelo };
    try {
      const { tarefa } = await api<{ tarefa: any }>('POST', '/api/tarefas', corpo);
      localStorage.setItem('ultimaPasta', corpo.pasta);
      fechar();
      if (iniciar) await iniciarTarefa(tarefa, localStorage.getItem('versoesQuadro') || '1', toast, recarregar);
      else toast('Tarefa criada');
    } catch (x: any) { toast(x.message, 5000); }
  };
  const enviar = (ev: FormEvent) => { ev.preventDefault(); criar(false); };

  return (
    <Modal fechar={fechar} rotulo="Nova tarefa">
      <form className="modal-form" autoComplete="off" onSubmit={enviar} style={{ display: 'contents' }}>
        <h3><span aria-hidden="true">▦</span> Nova tarefa</h3>
        <label className="largo"><span>Título</span>
          <input required placeholder="Login com Google" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
        <label className="largo"><span>Descrição (o que precisa, critérios, links)</span>
          <textarea rows={5} placeholder="Usuário entra com a conta Google; criar usuário no primeiro login; testes de integração."
            value={descricao} onChange={(e) => setDescricao(e.target.value)} /></label>
        <div className="vg-campos">
          <div className="campo-projeto"><span>Projeto</span>
            {pronto ? <SeletorProjeto valor={pasta} aoEscolher={(p) => setPasta(p.pasta)} /> : null}
          </div>
          <label><span>Modelo</span>
            <select value={modelo} onChange={(e) => setModelo(e.target.value)}>
              {MODELOS.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
            </select></label>
        </div>
        <div className="botoes">
          <Botao onClick={fechar}>Cancelar</Botao>
          <Botao onClick={() => criar(true)}>Criar e iniciar</Botao>
          <Botao type="submit" variante="primario">Criar</Botao>
        </div>
      </form>
    </Modal>
  );
}
