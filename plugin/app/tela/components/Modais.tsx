'use client';
// Renderiza o modal de ui.modal (a paleta fica na Lateral, que escuta o Ctrl+K).
import type { ComponentType } from 'react';
import { useAcoes, useEstado, type NomeModal } from '../lib/estado';
import { ModalVigia } from '../modules/vigias/components/ModalVigia';
import { ModalTarefa } from '../modules/quadro/components/ModalTarefa';
import { ModalIssues } from '../modules/quadro/components/ModalIssues';
import { ModalProjetoNovo } from '../modules/nova-conversa/components/ModalProjetoNovo';
import { ModalContas } from '../modules/contas/components/ModalContas';
import { ModalLimites } from '../modules/limites/components/ModalLimites';
import { ModalCelular } from '../modules/celular/components/ModalCelular';

type Props = { args?: any; fechar(): void };
const MODAIS: Partial<Record<NomeModal, ComponentType<Props>>> = {
  vigia: ModalVigia,
  tarefa: ModalTarefa,
  issues: ModalIssues,
  projeto: ModalProjetoNovo,
  contas: ModalContas,
  limites: ModalLimites,
  celular: ModalCelular,
};

export function Modais() {
  const { ui } = useEstado();
  const { fecharModal } = useAcoes();
  const Comp = ui.modal ? MODAIS[ui.modal] : undefined;
  if (!Comp) return null;
  // key: trocar de modal remonta o componente (estado limpo)
  return <Comp key={ui.modal!} args={ui.modalArgs} fechar={fecharModal} />;
}
