import type { MetadataRoute } from 'next';

// PWA "Taylor" (Adicionar à Tela de Início): abre direto no deep link /taylor.
// Servido sem cookie pelo server.mjs (PWA_PUBLICOS): só nome, cores e ícones, nenhum dado.
// O id continua '/jarvis' para o iPhone reconhecer o app já instalado como o mesmo (o /jarvis redireciona).
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/jarvis',
    name: 'Taylor',
    short_name: 'Taylor',
    description: 'Conversa por voz com a Taylor (dev-area)',
    lang: 'pt-BR',
    start_url: '/taylor',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#140f17',
    theme_color: '#140f17',
    icons: [
      { src: '/taylor-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/taylor-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/taylor-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/taylor.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
