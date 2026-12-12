---
name: inicio
description: Menu do dev-area. Mostra o que dá pra fazer (padrões disponíveis), entende o que o usuário precisa e encaminha para o padrão certo. Use quando o usuário digitar /dev-area:inicio, perguntar "o que dá pra fazer", "por onde começo", "me ajuda com o dia", ou chegar com um pedido vago de trabalho de desenvolvimento.
---

# Início

1. Se `$DEV_AREA_DADOS/perfil/` não existir, diga em uma linha que vale rodar `/dev-area:setup` (2 minutos) e siga.
2. Se o usuário já disse o que quer, pule o menu: escolha o padrão pela tabela e comece direto, avisando qual é.
3. Senão, mostre o menu curto abaixo e pergunte o que ele quer fazer agora.

| Quero... | Padrão |
|---|---|
| explorar uma ideia / decidir como fazer | `brainstorm` |
| entender um sistema ou repo | `arquitetura` |
| implementar feature, correção, refactor | `implementar` |
| abrir um PR | `pr` |
| acompanhar PRs abertos (CI, reviews) | `pr-acompanhar` |
| abrir uma GMUD / mudança | `gmud` |
| responder mensagens (Slack, Teams, WhatsApp, Google Chat) | `responder` |
| criar ou atualizar a memória do projeto | `memoria` (projeto novo: `kickoff`) |
| ficar de olho em algo e agir quando acontecer (PR, CI, Slack, deploy) | `vigiar` |
| instalar/configurar um MCP (integração) oficial de algum serviço | `mcp` |
| ver o que está rodando / trabalhar pela interface | `tela` |
| ensinar meu jeito a um padrão | `adaptar` |

Pedidos que encadeiam padrões são normais: "implementa X, abre o PR e a GMUD e avisa no Slack"
vira `implementar` → `pr` → `gmud` → `responder`, com confirmação nas etapas que saem do computador.

Ao encaminhar, chame a skill correspondente (`dev-area:<padrão>`) com a ferramenta Skill.
