import type { MetadataRoute } from 'next';

// PWA "Jarvis" (Adicionar à Tela de Início): abre direto no deep link do modo Jarvis.
// Servido sem cookie pelo server.mjs (PWA_PUBLICOS): só nome, cores e ícones, nenhum dado.
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/jarvis',
    name: 'Jarvis',
    short_name: 'Jarvis',
    description: 'Conversa por voz com a Taylor (dev-area)',
    lang: 'pt-BR',
    start_url: '/jarvis',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#02070d',
    theme_color: '#02070d',
    icons: [
      { src: '/jarvis-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/jarvis-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/jarvis-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
