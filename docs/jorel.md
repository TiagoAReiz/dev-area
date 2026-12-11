# Jorel: parceiro de código

Segundo assistente da tela, ao lado da Taylor. A Taylor continua a engenheira principal (agentes, releases, quadro); o Jorel olha e comenta código com o usuário, com **contexto separado** para não poluir o dela.

## Como funciona (fase 1)
- **Sessão:** conversa com `meta.jorel = true`, no máximo uma ativa, sempre Sonnet (`plugin/app/jorel.mjs`, `Sessoes.criarJorel`). Pasta = a da conversa em foco; "Projeto" no topo troca (arquiva o Jorel atual e cria outro; o caderno continua).
- **Persona:** `instrucoesDoJorel` (mentor, não escreve a parte central, modos revisar/socrático/explicar/TODO(human)). Modos por frase (ferramenta `jorel_modo`) ou botão.
- **Caderno:** `$DEV_AREA_DADOS/jorel/caderno.md`, criado na primeira anotação. Ferramentas `jorel_caderno_ler/anotar/reescrever` só tocam esse arquivo.
- **Painel de trechos:** ferramenta `jorel_mostrar` (evento `trecho`) e blocos markdown ```` ```ts src/a.ts:12 ````; `antes`/`depois` viram diff. Botões copiar e abrir no VS Code (`POST /api/vscode {sessao, arquivo, linha}`, só arquivos dentro da pasta). Telas estreitas: gaveta.
- **Voz:** Gemini Live com voz `Algenib` + estilo caipira na instrução (o texto segue literal e em português normal). Env: `DEV_AREA_JOREL_VOZ`, `DEV_AREA_JOREL_ESTILO`, ou `config.json` `{ "jorel": { "voz", "estilo" } }`. Reserva: Piper/voz do sistema (mais grave); a voz clonada é só da Taylor.
- **Passagem de bastão:** `lib/passagem.ts` reconhece "passa pro Jorel", "chama o Jorel", "Jorel", "Jorel, passa pra Taylor", "volta pra Taylor" (com erros de transcrição). `POST /api/jorel {acao: chamar|voltar|modo}`. Ida: resumo de 3 a 6 linhas vira a 1ª mensagem do Jorel. Volta: o Jorel escreve um relatório curto e ele chega à Taylor como mensagem "🧑‍🌾 Jorel devolveu o bastão".

## Fase 2: extensão do VS Code (implementada em `vscode-jorel/`, ver o README de lá)
> A abordagem abaixo (webview embutindo `/jorel/painel`) foi trocada: a extensão fala direto com a API pelo token local, sem iframe. O painel sai da tela por padrão. Notas originais:
**Sidebar webview** que embute `/jorel/painel` (já existe: só o painel de trechos, sem lateral).
- **Segurança já pronta:** `/jorel/painel` responde `Content-Security-Policy: frame-ancestors 'self' vscode-webview: http://127.0.0.1:* http://localhost:*` (+ o host `*.ts.net` do próprio acesso). Continua atrás do cookie e do portão de IP.
- **Autenticação (a resolver na fase 2):** o cookie é `SameSite=Strict`, então dentro do iframe do webview (origem `vscode-webview:`) ele não vai. Opção recomendada: a extensão pega o token local (`~/.dev-area/app/token`), abre `/entrar?t=…` num `fetch` da extensão e **faz proxy** do painel por um servidor local da própria extensão (mesma origem, cookie próprio), sem afrouxar nada no servidor. Alternativa: pareamento por QR como o celular (`/api/rede/parear`).
- **Contexto do editor → Jorel:** a extensão envia `POST /api/jorel/contexto { arquivo, linhaInicial, linhaFinal, selecao, linguagem }` (rota a criar) quando o usuário seleciona código ou pede "Perguntar ao Jorel"; o servidor transforma em mensagem na conversa do Jorel (`Sessao.enviar`, origem `editor`) com o trecho e o caminho. Eventos de troca de arquivo podem virar só uma nota leve (`notaPendente`), sem gastar turno.
- **Do painel para o editor:** botão "Abrir no VS Code" vira `postMessage` para a extensão (`vscode.window.showTextDocument` na linha), em vez de `/api/vscode`.

## Overlay no PC (`overlay-jorel/`, ver o README de lá)
- App Electron local e opcional: janela transparente por cima das outras, sem roubar o foco, que mostra `/jorel/overlay`
  (trechos, diff lado a lado, a parte "só na tela" da resposta) e some sozinha; click-through fora do cartão.
- A voz do Jorel mora na overlay (Ctrl+Alt+J liga/desliga a escuta; bandeja mostra quando o microfone está ligado). No
  Electron o reconhecimento é `lib/reconhecedor-overlay.ts` (VAD + `/api/voz/transcrever`).
- Na overlay (`lib/modo-overlay.ts`): o ouvinte "Taylor" do PC é ignorado e a passagem de bastão por voz não navega a janela.
- A extensão do VS Code (`vscode-jorel/`) fica como está; o caminho seguido é a overlay.
