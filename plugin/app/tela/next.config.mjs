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
};
