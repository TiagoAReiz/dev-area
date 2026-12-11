'use client';
// /jorel/overlay: a telinha flutuante do Jorel, hospedada pela app de desktop overlay-jorel/ (Electron, janela transparente por
// cima das outras, sem roubar o foco). Atrás do cookie de acesso como o resto da tela. Ver overlay-jorel/README.md.
import { Overlay } from '../../../modules/jorel/components/Overlay';

export default function OverlayDoJorel() {
  return <Overlay />;
}
