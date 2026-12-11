# Jorel no VS Code

Extensão local do dev-area: mostra os trechos de código do Jorel (parceiro de código) numa sidebar do VS Code, ao lado do seu código, em vez de no painel da tela da Taylor.

## Instalar
```bash
cd vscode-jorel
npm run vsix          # gera jorel.vsix (usa npx @vscode/vsce, sem dependência global)
npm run instalar      # code --install-extension jorel.vsix --force
# ou tudo junto: npm run vsix:instalar
```
Depois recarregue a janela do VS Code (Ctrl+Shift+P → "Developer: Reload Window"). Sem `code` no PATH: Extensões → ⋯ → "Instalar do VSIX…". Não vai para o marketplace.

## O que faz
- **Ícone "Jorel" na activity bar** com a lista dos trechos (mais novo no topo): `arquivo:linha`, comentário do Jorel, código grande com realce, diff antes/depois em bloco ou lado a lado.
- **Botões:** Copiar · Abrir arquivo (na linha) · Aplicar sugestão (WorkspaceEdit, com confirmação modal; só se o "antes" ainda existe no arquivo) · Descartar (lembra entre sessões).
- **Status:** conectado / Jorel ausente / sem conexão; reconecta sozinho (espera de 1 a 15 s). Chega trecho novo → o painel aparece (`jorel.revelarAoChegar`).
- **Comandos** (Ctrl+Shift+P e menu de contexto do editor): "Jorel: perguntar sobre a seleção" (manda arquivo, linhas e o texto selecionado, até `jorel.limiteSelecao` caracteres) e "Jorel: revisar arquivo aberto" (manda só o caminho). Nada é enviado sem você acionar.
- **Link da tela:** `vscode://dev-area.jorel/painel` (botão "Abrir no VS Code" na tela do Jorel) foca o painel.

## Como conecta
A extensão roda no host do VS Code (Node), lê o token local (`~/.dev-area/app/token`, ou `$DEV_AREA_HOME/app/token`) e fala com a API da tela com o cookie `devarea_<porta>=<token>`: sem iframe, sem afrouxar nada no servidor. Usa `GET /api/jorel/trechos`, o SSE `/api/eventos` e `POST /api/sessoes/:id/mensagens`. Só aceita `jorel.url` em 127.0.0.1/localhost (o token não sai do computador) e nunca o registra em log. A tela do dev-area precisa estar rodando neste PC.

Configurações: `jorel.url` (padrão `http://127.0.0.1:$DEV_AREA_PORTA|4848`), `jorel.tokenArquivo`, `jorel.tamanhoFonte`, `jorel.revelarAoChegar`, `jorel.limiteSelecao`.

## Na tela
O painel de trechos não aparece mais na conversa do Jorel; fica o indicador dele, "🧩 Abrir no VS Code" e o botão "Painel na tela" (preferência salva no navegador) para reexibir. `/jorel/painel` continua existindo.

## Testes
`node --test tests/vscode-jorel.test.cjs` (config/token, mensagens, localização do trecho, realce igual ao da tela). O webview não tem teste automatizado.

## Fase seguinte (não implementada): janela flutuante
Proposta: o mesmo painel numa janela sempre-no-topo por cima de qualquer app. Caminhos: (1) mini app Electron/Tauri `alwaysOnTop` abrindo `/jorel/painel` com o cookie local; (2) instalar `/jorel/painel` como PWA e fixar com PowerToys "Always on top" (Win+Ctrl+T), sem código novo. Começar pela opção 2 para validar o uso.
