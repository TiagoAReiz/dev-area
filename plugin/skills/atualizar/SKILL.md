---
name: atualizar
description: Atualiza o dev-area para a versão mais nova em um passo (marketplace + plugin) e, se a tela estiver aberta, reinicia a tela na versão nova e volta na mesma conversa em segundos. Use quando o usuário rodar /dev-area:atualizar, pedir para "atualizar o dev-area", "pegar a versão nova", "atualizar o plugin", ou perguntar se tem versão nova.
---

# Atualizar

Só verificar se há versão nova (não muda nada):

```bash
node "$DEV_AREA_PLUGIN/app/ferramentas/atualizar.mjs" --verificar
```

Atualizar:

```bash
node "$DEV_AREA_PLUGIN/app/ferramentas/atualizar.mjs"
```

O script decide sozinho e imprime o que aconteceu. Repasse em 1-2 linhas, sem inventar:

- **Dentro da tela** (`DEV_AREA_TELA=1`): ele baixa a versão nova e a tela reinicia nela assim que esta resposta
  terminar (e as outras conversas estiverem livres). Diga ao usuário que a tela vai reiniciar e esta conversa volta
  sozinha em segundos, já na versão nova, e **encerre a resposta sem rodar mais nada** (a troca espera você terminar).
  Ao voltar, chega uma nota da tela: confirme em uma linha a versão nova e continue o que estava em andamento.
- **No terminal:** o plugin fica atualizado. Diga ao usuário para digitar `/reload-plugins` (carrega na hora, nesta
  sessão) ou sair e rodar `claude --continue` (volta nesta mesma conversa). Se a tela estiver aberta, ela também
  reinicia na versão nova quando ficar livre.
- "Já está na versão mais nova": só diga isso.
- Erro: mostre a mensagem; se citar log, mostre o fim de `~/.dev-area/app/servidor.log`.

Nunca edite arquivos em `~/.claude/plugins/` nem mate processos do Node para forçar a troca.
