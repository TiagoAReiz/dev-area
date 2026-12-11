# Overlay do Jorel

Telinha flutuante do Jorel no PC: fica **invisível** e, quando o Jorel quer mostrar algo (trecho de código, diff
"eu faria assim" lado a lado, lista), **aparece por cima das outras janelas**, meio transparente, **sem roubar o foco**
do que você está fazendo, e some sozinha. A conversa por voz com o Jorel também mora aqui: ele escuta e fala pelo PC
mesmo com o VS Code ou outro app em foco.

É uma app Electron local e opcional (não faz parte do pacote do plugin). Ela só conversa com a tela do dev-area em
`http://127.0.0.1:<porta>` e mostra a página `/jorel/overlay`.

## Instalar e iniciar

Precisa da tela do dev-area no ar (abra a tela uma vez: ela cria o token em `~/.dev-area/app/token`).

```bash
cd overlay-jorel
npm install        # baixa o Electron (o postinstall roda scripts/preparar.cjs)
npm start          # ou: iniciar.cmd (sem console preso)
npm run atalho     # opcional: atalho "Jorel (overlay)" na área de trabalho e no menu Iniciar
```

Se o `npm install` não deixar o Electron pronto (npm 11 bloqueia scripts de dependências; o extract-zip do Electron trava
no Node 26), rode `npm run preparar`: ele extrai o zip do cache do Electron com o `tar` do Windows.

Uma instância só. Para iniciar junto com o Windows: bandeja → **Iniciar com o Windows**.

## Uso

| Ação | Como |
|---|---|
| Ligar/desligar a escuta (microfone) | **Ctrl+Alt+J**, bandeja → Escuta, ou clique no pontinho do indicador |
| Mostrar/ocultar (dispensar) | **Ctrl+Alt+K** ou bandeja → Mostrar/Ocultar |
| Fixar o cartão (não some sozinho) | 📌 no cartão ou bandeja → Fixar |
| Dispensar | ✕ no cartão |
| Mudo (o Jorel não fala, só mostra) | bandeja → Mudo |
| Mover a janela | bandeja → Mover janela (arraste pela faixa coral; desmarque para fixar e lembrar a posição) |
| Trocar o projeto do Jorel | bandeja → Trocar pasta do projeto… (chama o Jorel nessa pasta) |
| Abrir a tela da Taylor | bandeja → Abrir a tela da Taylor |

No cartão: **Copiar** (ou "Copiar sugestão"), **Abrir no VS Code** (`code -g arquivo:linha`, pela própria tela),
**Aplicar…** (só em sugestão antes/depois: pede confirmação e só escreve dentro da pasta do projeto do Jorel),
**Unificado/Lado a lado**, ‹ › para os trechos anteriores. Se a última resposta do Jorel tem uma parte "só na tela"
(depois de uma linha `---`), ela aparece como lista no cartão.

Com o mouse em cima do cartão ele não some; fora do cartão a janela é **click-through** (o clique atravessa para o app
de baixo). Sem nada para mostrar, a janela inteira se esconde.

### Microfone

- Ligado = ícone da bandeja verde com anel coral e "🎙 Microfone LIGADO" no menu; o Windows também mostra o ícone de
  microfone em uso na barra de tarefas.
- **Desligar**: Ctrl+Alt+J, ou bandeja → Escuta (desmarcar), ou Sair. Desligado, o microfone é solto na hora.
- Mesmo com a janela invisível, o microfone continua ativo enquanto a escuta estiver ligada.
- "escuta" chama o Jorel (liga e passa a ouvir); "trava" fecha o microfone até você chamar de novo; "volta pra Taylor"
  manda o relatório para a Taylor (a janela continua aqui). O ouvinte "Taylor" do PC não mexe na overlay.

## Configuração

Arquivo `%APPDATA%\overlay-jorel\config.json` (bandeja → Abrir pasta de configuração). Tudo opcional:

```json
{
  "porta": 0,
  "largura": 560, "altura": 0, "margem": 12, "lado": "direita",
  "opacidade": 0.97,
  "sumirSeg": 25,
  "indicador": "ativo",
  "atalhoEscuta": "Control+Alt+J", "atalhoMostrar": "Control+Alt+K",
  "escutaAoAbrir": false
}
```

- `porta`: 0 = `DEV_AREA_PORTA` ou 4848. `altura` 0 = altura da tela menos as margens.
- `sumirSeg`: segundos sem atividade até o cartão sumir (0 = nunca).
- `indicador`: `ativo` (só com a escuta ligada ou o Jorel trabalhando), `sempre` ou `nunca`.
- `posicao` é gravada sozinha depois de "Mover janela"; "Lado" na bandeja volta ao padrão.
- Teste numa porta isolada (`DEV_AREA_PORTA=4871`) usa `config-4871.json`, perfil e log próprios.

Log: `%APPDATA%\overlay-jorel\overlay-<porta>.log` (sem token).

## Segurança

- Só `127.0.0.1:<porta>`: o token de `~/.dev-area/app/token` vira o cookie `devarea_<porta>` direto na sessão do
  Electron (como o `/entrar?t=`, sem passar por URL); qualquer requisição para fora dessa origem é cancelada.
- `contextIsolation` ligado, `nodeIntegration` desligado, `sandbox`, preload com IPC estreito (áreas clicáveis,
  visibilidade, estado, copiar, abrir no VS Code, aplicar) e validado no processo principal; só a página local fala.
- Navegação externa, popups e `<webview>` bloqueados. Permissão de mídia só de áudio e só para a origem local.
- O servidor da tela não muda: continua só em 127.0.0.1 e exigindo o cookie.

## Como funciona

- `main.cjs`: janela sem moldura, transparente, `alwaysOnTop` em nível `screen-saver`, fora da barra de tarefas,
  `focusable:false` + `showInactive()` (não rouba foco). O click-through usa `setIgnoreMouseEvents`: a página informa os
  retângulos clicáveis e o processo principal confere o cursor a cada 50 ms (o `forward` do Electron não entrega
  mousemove numa janela não focável no Windows). Servidor fora do ar: a bandeja avisa e tenta de novo a cada 3 s;
  quando volta, recarrega.
- `lib/nucleo.cjs`: lógica pura (config, conexão, posição, visibilidade, validação do IPC, aplicar sugestão, ícone).
- A página (`plugin/app/tela/app/jorel/overlay`, `modules/jorel/components/Overlay.tsx`): fundo transparente, cartão em
  vidro fosco (ameixa + coral), voz do Jorel com `lib/voz.ts` (Compositor escondido).
- Reconhecimento de voz: o `SpeechRecognition` do Chromium não funciona no Electron, então `lib/reconhecedor-overlay.ts`
  faz a mesma interface com um VAD simples + gravação + `/api/voz/transcrever` (Gemini). Precisa da chave do Gemini em
  `~/.dev-area/.env` (a mesma da voz da tela).

## Testes

- Lógica pura: `node --test tests/overlay-jorel.test.cjs` (na raiz do repo).
- Manual, contra um servidor isolado (nunca a 4848):
  ```bash
  npm run servidor-teste                       # porta 4871, DEV_AREA_HOME temporário, Jorel de mentira
  # em outro terminal (Git Bash):
  DEV_AREA_HOME="$TEMP/overlay-jorel-teste-4871" DEV_AREA_PORTA=4871 npm start
  # simula o jorel_mostrar:
  echo '{"k":"trecho","arquivo":"src/soma.ts","linha":1,"antes":"  var total = a + b;\n  return total;","depois":"  return a + b;"}' >> "$TEMP/overlay-jorel-teste-4871/comandos.jsonl"
  ```
  `OVERLAY_JOREL_CAPTURA=<pasta>` grava um PNG da janela a cada aparição; `OVERLAY_JOREL_CONFIG='{"sumirSeg":5}'`
  sobrepõe a config; `OVERLAY_JOREL_DEVTOOLS=1` abre o DevTools.

## Limitações

- Windows primeiro (testado no Windows 11). macOS/Linux devem abrir, mas o click-through e o "não roubar foco" não
  foram testados lá.
- A voz depende da transcrição do Gemini (sem a chave, a escuta liga mas não entende); o VAD é simples: em ambiente
  barulhento ajuste o volume do microfone. Interromper falando por cima só com fone (Alt+I na tela liga).
- O diálogo de "Aplicar…" é uma janela normal e pega o foco (é uma ação sua).
- Sem empacotamento (electron-builder): roda da pasta com `npm start`/`iniciar.cmd`/atalho.

## Ideia futura: avisos da Taylor no mesmo overlay

O mesmo vidro pode mostrar **avisos da Taylor** (agente terminou, pendência de permissão, vigia disparou, CI falhou) como
cartões pequenos empilhados no canto, com a cor dela (coral) e sumindo sozinhos; clicar abre a conversa na tela. Na
prática: a página escutaria os eventos `agente`/`pendencia`/`vigia` do núcleo (já chegam por `/api/eventos`) e a regra de
visibilidade ganharia uma fila de avisos separada do cartão do Jorel, com prioridade para o que precisa de você.
