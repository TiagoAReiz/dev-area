---
name: painel
description: Abre o painel do dev-area no navegador - uma página simples com as sessões do Claude Code abertas agora (projeto, pedido, padrão, agentes, se está esperando você) e o catálogo do que dá pra fazer. Use quando o usuário rodar /dev-area:painel ou pedir para ver o painel, o que está rodando, ou os agentes.
---

# Painel

Rode:

```bash
bash "$DEV_AREA_PLUGIN/scripts/painel.sh" --abrir
```

Responda só com o caminho do arquivo aberto e uma linha: o painel se atualiza sozinho a cada 3 s
enquanto houver sessões do Claude Code abertas; pode deixar a aba fixada.

Se o navegador não abrir (ex.: servidor sem interface), diga para abrir o arquivo impresso pelo script.
Os dados vêm dos hooks do plugin (`~/.dev-area/sessoes/`); se o painel estiver vazio com sessões abertas,
essas sessões começaram antes da instalação: basta reabrir.
