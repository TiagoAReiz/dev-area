---
name: tela
description: Abre a tela do dev-area, um app local onde o usuário conversa com o Claude (várias conversas em paralelo, cada uma num projeto), manda prints, vídeos, PDFs e links, responde permissões e perguntas com botões e acompanha todas as sessões e agentes, inclusive as do terminal. Use quando o usuário rodar /dev-area:tela, pedir para "abrir a tela", "abrir o dev-area", "ver o painel", "ver o que está rodando", ou quiser trabalhar por interface em vez do terminal.
---

# Tela

Rode (sobe o servidor local se precisar e abre a janela):

```bash
node "$DEV_AREA_PLUGIN/app/abrir.mjs"
```

Na primeira vez ele instala as dependências (alguns segundos). Para criar também o atalho **dev-area**
na área de trabalho e no menu, use `--atalho`.

Responda em uma linha: a tela está aberta, e dá pra fixar o atalho na barra de tarefas.
Se der erro, mostre a última parte de `~/.dev-area/app/servidor.log`.

Para desligar o servidor: feche pelo Gerenciador de Tarefas o processo `node ... server.mjs`, ou rode
`curl -X POST http://127.0.0.1:4848/api/desligar` com o cookie (normalmente não precisa: ele fica leve em segundo plano).
