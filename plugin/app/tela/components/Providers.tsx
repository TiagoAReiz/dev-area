'use client';
import type { ReactNode } from 'react';
import { ProvedorEstado } from '../lib/estado';
import { Toast } from './Toast';

// Tudo que precisa do estado global: ProvedorEstado (carga + eventos ao vivo) e os avisos (Toast).
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ProvedorEstado>
      {children}
      <Toast />
    </ProvedorEstado>
  );
}
