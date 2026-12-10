// Standalone isolado: o Agent SDK fica fora do trace e é resolvido de plugin/app/node_modules
// (binário nativo por plataforma). Sem sharp (imagens sem otimização).
export default {
  output: 'standalone',
  serverExternalPackages: ['@anthropic-ai/claude-agent-sdk'],
  outputFileTracingExcludes: {
    '/*': [
      '**/node_modules/@anthropic-ai/claude-agent-sdk/**',
      '**/node_modules/@anthropic-ai/claude-agent-sdk-*/**',
      '**/node_modules/sharp/**',
      '**/node_modules/@img/**',
    ],
  },
  images: { unoptimized: true },
  // O modo "Jarvis" virou a Taylor: atalhos do iPhone, Siri e o PWA já instalado ainda abrem /jarvis (a query vai junto).
  async redirects() {
    return [
      { source: '/jarvis', destination: '/taylor', permanent: false },
      { source: '/jarvis/ajuda', destination: '/taylor/ajuda', permanent: false },
    ];
  },
};
