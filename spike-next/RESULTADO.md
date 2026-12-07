# Spike: tela em Next.js (2026-12-07)

Next 16.5.1 + React 19.3.1, App Router, `output: 'standalone'`, custom server (`servidor.mjs`).

| Teste | Resultado |
|---|---|
| Custom server só em 127.0.0.1 + cookie (401 sem cookie, `/entrar` 302) | ok |
| Rota SSE (`ReadableStream`) + singleton em `globalThis` | ok |
| Sessão do Agent SDK dentro de route handler, eventos indo pelo SSE | ok (haiku, US$ 0,004) |
| Página client + estáticos `/_next/static` | ok |
| Custom server rodando **só do standalone** (pasta isolada) | ok, passando a config embutida (`required-server-files.json` + `__NEXT_PRIVATE_STANDALONE_CONFIG`) em vez de `next.config` |
| SDK dentro do standalone | **falha**: o binário nativo por plataforma (`claude-agent-sdk-win32-x64`, dependência opcional) não entra no trace |

## Tamanhos
- standalone: 20 MB (+1 MB estáticos). `next` completo no node_modules: ~306 MB (`next` 189 + `@next` 117).
- Tela atual: `node_modules` 440 MB, quase tudo do SDK (421 MB).

## Conclusão para a distribuição
- CI builda e commita o standalone (~20 MB): quem instala **não** precisa do Next completo nem roda `next build`.
- O SDK continua instalado na máquina com `npm install` (como hoje), fora do trace (`outputFileTracingExcludes`), para vir com o binário da plataforma certa.
- Tirar dependências nativas do standalone (`sharp`/`@img`: `images.unoptimized`), porque o CI builda em Linux e o usuário roda em Windows/Mac.
- Custom server fica: o portão por IP (127.0.0.1, rede, Tailscale) precisa do socket, que middleware não vê.
