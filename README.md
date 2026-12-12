# dev-area

A área de desenvolvimento no Claude Code: uma **tela** para conversar com o Claude em várias sessões ao mesmo tempo
(cada uma num projeto), mandar print, vídeo, PDF ou link, responder permissões com um clique e acompanhar tudo,
mais **padrões de trabalho prontos** (PR, GMUD, mensagens, brainstorm, arquitetura, time de agentes) que se
adaptam ao seu jeito.

É um plugin do Claude Code. A tela é um servidor Node local (só em `127.0.0.1`) que usa o seu próprio Claude Code: mesmo login, mesmo perfil, mesmas skills.
Roda em Windows, macOS, Linux e WSL.

## Instalar (qualquer PC com Claude Code)

Dentro do Claude Code:

```
/plugin install dev-area --marketplace TiagoAReiz/dev-area
```

Ou pelo terminal:

```powershell
irm https://raw.githubusercontent.com/TiagoAReiz/dev-area/main/install.ps1 | iex      # Windows
```
```bash
curl -fsSL https://raw.githubusercontent.com/TiagoAReiz/dev-area/main/install.sh | bash   # Linux / macOS / WSL
```

Depois, uma vez só: abra o Claude Code e rode **`/dev-area:setup`**. Ele cria sua pasta de dados, monta seu perfil
numa conversa curta, confere `gh`, `git`, Node e a extensão Claude in Chrome, e cria o atalho **dev-area**
na área de trabalho.

Atualizar: veja [Atualizar em segundos](#atualizar-em-segundos).

## Atualizar em segundos

- **Na tela:** quando sai versão nova, aparece **⬆ Versão nova X · atualizar** na lateral (também em Ctrl+K → *Atualizar o dev-area*).
  Um clique baixa a versão (`claude plugin marketplace update dev-area` + `claude plugin update dev-area@dev-area`),
  reinicia a tela na versão nova na mesma porta e a página volta sozinha **na mesma conversa** (uns 2 s de troca).
  Conversas, vigias, tarefas e config ficam no disco e continuam; cada conversa do Claude retoma a própria sessão.
- **Com conversa em andamento** (trabalhando, esperando você ou com agentes em segundo plano) ela não reinicia na hora:
  mostra quais são e oferece **Atualizar quando ficar livre** (baixa já e troca assim que todas ficarem livres; dá pra cancelar).
- **Pedindo ao Claude:** `/dev-area:atualizar` (ou "atualiza o dev-area"). Dentro da tela, a troca acontece quando a resposta
  termina e a conversa volta sozinha, já na versão nova, com uma nota "⟳ dev-area atualizado". No terminal, ele atualiza o plugin
  e você digita `/reload-plugins` (ou sai e roda `claude --continue`, que volta na mesma conversa).
- Por baixo: `node <plugin>/app/ferramentas/atualizar.mjs [--verificar] [--agora]` e `POST /api/atualizar` (só do próprio PC).
  A versão nova é conferida no GitHub (`plugin.json` do marketplace) e no clone local do marketplace, a cada 6 h.
- Se a versão nova não subir em 40 s, a tela volta sozinha para a anterior e avisa. O atalho **dev-area** sempre abre a versão instalada.
- Variáveis (testes): `DEV_AREA_ATUALIZADOR` troca o comando de atualização; `DEV_AREA_VERSAO_URL` troca a URL da versão (`off` desliga).
- Primeira vez saindo de uma versão sem esse recurso (até 0.16.x): atualize uma vez como antes (feche a tela e abra pelo atalho).

## Usar: a tela

Abra pelo atalho **dev-area** (ou peça ao Claude "abre a tela", ou `/dev-area:tela`). Ela abre como um app:

- **Nova conversa:** escolha a pasta do projeto, o modelo e o nível de permissão, e escreva o que quer.
  Atalhos de pedido (Implementar, Abrir PR, Meus PRs, GMUD, Revisar...) só preenchem o texto: é conversa, não comando.
- **Anexos:** cole print (Ctrl+V), arraste arquivos, PDF ou vídeo, ou mande link. Vídeo e link do YouTube viram quadros
  e transcrição para o Claude entender o passo a passo (precisa de `ffmpeg` e `yt-dlp`; o Claude oferece instalar).
- **Tema:** o botão ◐ troca entre o **Clássico** (claro/escuro do sistema, o padrão) e o **Taylor**, o visual próprio da orquestradora: a conversa principal vira a "presença" que respira e reage à voz, com painéis discretos de agentes, vigias, pendências e relatórios. No celular, o endereço do PC abre direto em `/taylor`. Respeita "reduzir movimento" do sistema.
- **Acompanhar:** as ações do Claude aparecem resumidas, os subagentes aninhados com o que cada um faz, o plano como
  checklist. Permissões e perguntas viram botões. Notificação quando alguma conversa precisa de você.
- **Várias ao mesmo tempo:** a lateral mostra todas as conversas com status (trabalhando, precisa de você, pronta) e também
  as sessões abertas no terminal, que dá pra trazer pra tela.
- Trocar modelo/permissões no meio da conversa, parar (botão ou Esc), arquivar, retomar depois (o histórico fica salvo).
- **Trilha de auditoria (`/trilha`):** tudo o que a Taylor, as conversas, os agentes e os vigias fizeram, com quando, o quê,
  o que disparou (você, vigia, agente, "Olá Taylor", retomada) e como terminou. Abre em **Sem te perguntar** (o que rodou
  sem uma mensagem sua ou sem pedir permissão), com filtros por tipo, resultado, origem, período e busca, e exporta em JSON.
  Comandos que saem do computador, apagam ou reescrevem, merges e cliques em páginas/no PC ficam marcados como sensíveis;
  senhas e tokens viram `[segredo]` antes de gravar. Na Taylor, o painel "Sem te perguntar" mostra as últimas. Guarda 90 dias
  (`DEV_AREA_AUDITORIA_DIAS`), um arquivo por dia em `~/.dev-area/app/auditoria/`.

Dados da tela: `~/.dev-area/app/` (conversas, anexos, vigias, trilha, log do servidor). Porta: `4848` (`DEV_AREA_PORTA`).

## Worktree, mudanças, voltar atrás e auto merge

- **Isolar em branch própria:** ao criar uma conversa num repo git, marque a opção e ela trabalha numa **worktree** só dela
  (`~/.dev-area/worktrees/<repo>/`, branch `dev-area/<nome>`). Dá pra ter várias conversas no mesmo projeto sem uma pisar
  na outra. Se o projeto tiver `.dev-area/setup.ps1` (ou `setup.sh`), ele roda ao criar (instalar dependências, copiar config local).
- **± Mudanças:** painel com os arquivos que a conversa mudou e o diff. **Clique numa linha para comentar**; os comentários
  vão juntos pro Claude. Dá pra descartar um arquivo, abrir PR e remover a worktree.
- **↶ Voltar:** em cada mensagem sua, volta os arquivos para como estavam antes dela (checkpoint do Claude Code; 1º clique
  mostra o que muda, 2º confirma). Vale para o que o Claude editou; commits feitos depois continuam no histórico.
- **⇢ Auto merge:** mergeia o PR na hora se estiver pronto (aprovado, CI verde, sem conflito); senão cria um vigia que
  **mergeia sozinho** quando ficar pronto. Se o CI falhar ou der conflito, avisa a conversa e continua esperando. Sem PR
  ainda, pede pro Claude abrir (no formato do seu perfil) e ligar o auto merge.

## Memória e compactação (sem perder o fio)

- **Ponto de retomada:** antes de qualquer compactação (automática ou manual, na tela ou no terminal), o hook `PreCompact`
  monta um resumo determinístico do trecho atual da conversa e grava em `~/.dev-area/retomada/<sessão>.md`: o que você
  pediu, o plano/checklist, arquivos mexidos, últimos comandos, agentes/tarefas em segundo plano ainda rodando, git e a
  última resposta. Logo depois de compactar, o hook de início reinjeta esse ponto e o Claude **continua de onde estava**.
- **Na tela, compacta em 75%** (ajustável no medidor de contexto: 60–90% ou desligado): sempre **entre uma resposta e outra**,
  nunca no meio de um trabalho, nunca com permissão/pergunta pendente, e **espera agentes em segundo plano terminarem**.
  O `/compact` vai com instruções do que preservar; aparece na conversa como "Conversa compactada · 760k → 42k".
  A tela também calibra a janela de autocompact do Claude Code por modelo (rede de segurança para turnos longos).
  Botão **🗜 Compactar agora** no medidor.
- **No terminal:** `autoCompactWindow` no `~/.claude/settings.json`. O Claude Code compacta 33 mil tokens antes do fim
  da janela configurada; para 75% num modelo de 1M use `783000` (o `/dev-area:setup` oferece). Obs.: a variável
  `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` não teve efeito nos testes; use a janela.

## Várias contas (assinaturas) por IA

- Em **🔑 Contas**, "Contas do Claude" e "Contas do Codex": **+ Adicionar conta** cria uma pasta de configuração própria (`CLAUDE_CONFIG_DIR` / `CODEX_HOME` em `~/.dev-area/contas/`) e abre o login dela num terminal. O login fica separado; plugins, skills, agentes e o **histórico das conversas** são compartilhados com a conta principal (junção de pasta), e o `settings.json` é copiado.
- **Usar como padrão** define a conta das conversas novas. No cabeçalho da conversa, o seletor 👤 troca a conta na hora: o Claude reabre na mesma sessão (mesmo histórico) usando a outra assinatura.
- Quando a conversa para no **limite da assinatura**, o aviso ganha "Continuar com <conta>": troca e continua na hora.
- Use para contas realmente separadas (ex.: pessoal e trabalho); rodar várias assinaturas só para driblar limites pode ir contra os termos do provedor.
- O painel de uso/limites mostra a conta principal do Claude.

## Projeto novo

- Em *Nova conversa*, **+ Projeto novo** (ou Ctrl+K → "Criar projeto novo"), como o antigo `project create`: cria `Documentos/Projetos/<nome>` (ou o `workfolder` da config / `WORKFOLDER`) com git e commit inicial, a memória do projeto nos dados do dev-area (modelos da skill `memoria`, com linha no índice; commita e manda os dados se forem um repo git) e o `CLAUDE.md` apontando para ela, e o repositório no GitHub com `gh repo create` (privado, público ou só local). Depois abre a conversa na pasta já fazendo o **kickoff**.

## Outras IAs (Codex e Gemini)

- **🔑 Contas** (pé da lateral): mostra se o Claude, o Codex e o Gemini estão instalados e logados; **Instalar** (npm, global) e **Fazer login** (abre um terminal com o login do próprio CLI: conta ou chave de API). O dev-area nunca guarda chave.
- **Conversa com outra IA:** em *Nova conversa*, campo **IA**. Cada mensagem roda o CLI (`codex exec` / `gemini -p`) na pasta da conversa e continua a sessão dele; ações e arquivos aparecem na linha do tempo como no Claude. Permissões: "Só planeja" = só leitura; "Pede permissão" e "Aceita edições" = editar só na pasta da conversa (sandbox do Codex); "Liberado" = sem sandbox, pode mexer fora da pasta (como o Claude nesse modo). Worktree, diff, preview, quadro e voz funcionam igual. Só no Claude: voltar no tempo, medidor de contexto, subagentes e effort.
- **Trocar de IA na mesma conversa:** seletor de IA no cabeçalho. A IA nova recebe, na próxima mensagem, o resumo do que aconteceu desde a última vez que ela participou (mensagens, respostas e ações). Não troca no meio de uma resposta.
- **Subagentes de outras IAs:** na tela, o Claude tem as ferramentas `ia_agente_iniciar`, `ia_agente_status` e `ia_agente_parar`: dispara tarefas para o Codex ou o Gemini em segundo plano (várias em paralelo), elas aparecem no painel de agentes e o resultado volta para a conversa como "🤖 Agente … terminou". Dá para continuar a sessão de um subagente para pedir ajuste.
- **Gemini:** o Google recusa a conta pessoal no Gemini CLI ("no longer supported… migrate to Antigravity"), e o Antigravity não tem modo sem janela para a tela usar como motor. O caminho é uma chave do Google AI Studio em `GEMINI_API_KEY` (variável de ambiente do usuário); Contas mostra o aviso até ela existir. Se o Gemini CLI ainda estiver fixado no login da conta Google (`security.auth.selectedType` em `~/.gemini/settings.json`), Contas mostra **Usar a chave**, que troca para `gemini-api-key` (com backup). Com chave, o modelo padrão é o `gemini-2.5-flash` (o padrão do CLI vive dando 503 na cota gratuita); mude com `DEV_AREA_GEMINI_MODELO`. Se der 503/429, a tela tenta de novo com o Flash.
- **↗ Abrir no VS Code** (menu ⋯ da conversa e card do quadro): abre a pasta da conversa (ou a worktree da versão) no VS Code.
- **Trocar para uma IA que não está pronta** é bloqueado com o motivo (ex.: Gemini sem chave). O modelo do Claude (opus/sonnet/haiku) não é passado para Codex/Gemini.
- **Codex no Windows:** a tela já passa `windows.sandbox="unelevated"` (sem isso a sandbox do Codex bloqueia todo comando).
- **Quadro:** "2 versões · Claude × Codex" e "3 versões · Claude × Codex × Gemini" no melhor de N.
- **Delegar:** o Claude manda tarefas para o Codex ou o Gemini com a skill `delegar` (`plugin/scripts/agente.mjs`).
- Próximas fases: MCP do dev-area e instruções (perfil, memória, padrões) nos outros CLIs; chat com streaming e permissões via ACP.

## Celular de qualquer lugar (Tailscale)

- No **📱 Celular**, a seção **🌐 De qualquer lugar** usa o [Tailscale](https://tailscale.com): rede privada só entre os seus aparelhos, nada exposto na internet. Ligue o acesso pelo celular e clique **Ativar HTTPS do Tailscale**: se faltar, instala o Tailscale (winget no Windows, brew no Mac), abre o login no navegador e espera você entrar, e liga o `tailscale serve`. No celular, instale o app e entre com a mesma conta. a tela ganha um endereço `https://<pc>.<sua-rede>.ts.net`, com HTTPS de verdade (o microfone funciona). Gere o QR "pelo Tailscale" e pareie como na rede local.
- Segurança: o repasse do `tailscale serve` chega de 127.0.0.1, mas a tela reconhece os cabeçalhos do proxy e trata como **aparelho remoto**: o token do dono não vale por ali, precisa da chave do pareamento, e ações só-do-computador (rede, atualizar, logins, desligar) continuam bloqueadas.
- Não use ngrok/túnel público: a tela executa comandos no seu PC.

## Chrome fechado

- Se a extensão Claude in Chrome não responder porque o Chrome está fechado, o Claude da tela roda `plugin/app/ferramentas/chrome.mjs`: abre o Chrome com o seu perfil, espera a extensão conectar e tenta de novo.

## Controle do PC (Windows)

- O Claude da tela pode operar qualquer app do desktop que não tenha CLI, API ou web: vê as janelas e a árvore de controles
  (clica e digita por elemento), tira print quando precisa ver e usa mouse e teclado por coordenada. Ferramentas `pc_*`.
- **Interruptor por conversa:** ligado por padrão, pela tela e pelo celular. Para desligar numa conversa, ⋯ → **🖱 Controle do PC**.
  Desligado, o Claude recusa todas as ferramentas `pc_*` daquela conversa.
- **Botão de parar:** no cabeçalho, enquanto ele controla o PC aparece **🖱 controlando o PC** com **⏹ parar controle**.
  Parado, o Claude não tenta de novo até você mandar outra mensagem. Esc também para a resposta.
- **Log:** cada ação fica em `~/.dev-area/app/pc/<conversa>/acoes.jsonl`, com o print que foi tirado depois dela (PNG na mesma pasta).
- **PC acordado:** enquanto a ponte roda (durante o uso), o Windows não entra em suspensão nem apaga a tela. Ela fecha sozinha
  depois de uns 5 min sem comando e o PC volta ao normal.
- **Premissa:** o PC precisa estar desbloqueado. Se estiver bloqueado, a ferramenta responde `PC bloqueado`.
- **Só Windows.** Fora da v1: janelas elevadas (UAC) e sessão separada do Windows (o Claude opera a sua sessão, na sua tela).

## Voz

- **🎙 Ditado** (ou Alt+V): o texto aparece no compositor enquanto você fala; Enter manda. Usa o reconhecimento de voz do Chrome/Edge (o áudio vai para o serviço de fala do navegador).
- **🗣 Conversa por voz:** escuta, manda sozinho depois de ~1,7 s de pausa e **responde falando enquanto a resposta chega** (frase a frase). O Claude recebe a instrução de responder curto e falado; código, listas e detalhes vão depois de uma linha `---` e ficam só na tela. O microfone fecha enquanto ela fala (senão pega a própria voz) e reabre logo depois; para cortar a fala, Esc ou ⏹. Com fone, **Alt+I** liga "interromper falando" (fale por cima e ela para). Avisa em voz quando há pergunta ou permissão na tela.
- **Reação na hora (com `GEMINI_API_KEY`):** na conversa por voz, assim que o pedido sai, a Taylor já fala uma frase curta ("Beleza, vou olhar o login e já te falo") escrita por um modelo rápido do Gemini (`gemini-3.5-flash-lite`, reserva `gemini-3.1-flash-lite`; troque com `DEV_AREA_GEMINI_REACAO`), enquanto o Claude trabalha em paralelo. Se o trabalho segue calado, ela dá avisos curtos do que está acontecendo (o primeiro depois de ~20 s sem falar, depois a cada ~40 s, no máximo 4 por pedido), a partir das ações do agente. Só fala no silêncio: não fala por cima, nem esperando pergunta/permissão, nem depois que a resposta chegou. Cada reação gasta uma requisição de texto e uma de voz na cota do Gemini; sem chave ou sem cota, a reação inicial vira uma frase pronta e os avisos não acontecem. Para desligar: `localStorage.vozAvisos = '0'` no navegador.
- **🔊 Ler respostas:** lê as respostas mesmo fora do modo conversa. Esc para de falar.
- **Voz natural (Piper, local e offline):** `node <plugin>/app/ferramentas/voz-instalar.mjs` baixa o Piper (GitHub, ~22 MB) e a voz `pt_BR-faber-medium` (Hugging Face, ~63 MB) para `~/.dev-area/voz`. Com ele instalado a tela usa essa voz; sem ele, a voz do sistema (no Windows, Microsoft Maria/Daniel).
- No celular pela rede local o microfone não funciona (o navegador exige HTTPS fora do localhost).

## Taylor (voz própria e "Olá Taylor")

A conversa por voz vira a Taylor: fala com uma voz clonada a partir de um áudio seu (XTTS-v2 local, na GPU) e atende de qualquer lugar do PC. Só Windows.

- **Instalar:** `node <plugin>/app/ferramentas/voz-instalar.mjs --taylor meu-audio.m4a` (precisa do [uv](https://docs.astral.sh/uv/)). Cria um venv Python 3.11 em `~/.dev-area/voz/taylor`, instala torch (CUDA 12.4), `coqui-tts` e Vosk com as versões fixadas, baixa o modelo de voz do Vosk, converte o áudio para `referencia.wav` e testa o motor. O primeiro uso baixa o XTTS-v2 (~2 GB). Sem `--taylor`, o instalador continua instalando só o Piper.
- **"Olá Taylor"** (ou "oi Taylor"), de qualquer lugar do PC: abre uma conversa nova já em modo voz e começa a ouvir. Reconhecimento offline (Vosk), com o microfone padrão. Desligue com `taylorOuvir: false` na config.
- **"Taylor"** enquanto ela fala: ela se cala e ouve (mesmo com o Claude trabalhando; a fala vai como mensagem no meio do trabalho). **"Taylor, para"** interrompe o turno.
- **"Trava"** (só essa palavra): a tela não envia nada e para de reabrir o microfone; "Taylor" ou o botão 🗣 destravam.
- **Piper de reserva:** se o XTTS falhar ou não estiver instalado, a voz cai para o Piper e, por último, para a voz do sistema.
- **Subir com o Windows:** `node <plugin>/app/ferramentas/voz-instalar.mjs --inicializacao` cria o atalho "dev-area" na pasta Inicializar, para a tela (e o ouvinte) subirem ao entrar. Fora do Windows não se aplica.
- **Licença:** o XTTS-v2 (Coqui CPML) é só para uso pessoal e não comercial. Use apenas áudio de uma voz que você tem direito de clonar.

## Limites das IAs (painel)

Clique na caixa de uso no pé da lateral (ou **Ctrl+K → Limites das IAs**) para ver, lado a lado, o uso de cada conta conectada,
com barra por janela, horário em que volta (no seu fuso) e o último erro de limite. A caixa da lateral mostra também `Codex 22%` / `Gemini 7 hoje`.

- **Claude:** as janelas da assinatura (5 h, semana, por modelo, uso extra) da API de uso do Agent SDK (a mesma da barra).
- **Codex (conta ChatGPT):** `codex app-server` → `account/rateLimits/read`, que não roda modelo nem gasta cota (plano, % usado
  por janela, reset, créditos). Sem ele, vale o último `rate_limits` gravado em `~/.codex/sessions/**` (ou `CODEX_HOME`).
- **Gemini (chave do AI Studio):** o Google não informa a cota restante da chave. A tela conta as execuções e os tokens do dia
  (do `result.stats` do `gemini -o stream-json`), guarda o último 429/503 (com a cota e o "tente em N s" que o Google manda) e
  mostra o reset da cota diária (meia-noite do Pacífico). Para ver % do dia, defina `DEV_AREA_GEMINI_LIMITE_DIA` (execuções/dia);
  a cota real fica em [AI Studio → Rate limit](https://aistudio.google.com/rate-limit).
- Execuções do Codex/Gemini (conversas, subagentes e a skill `delegar`) ficam em `~/.dev-area/app/limites.json` (14 dias).
  Quando uma delas bate no limite, a conversa mostra o aviso com o botão **Abrir Limites**.

## Effort e limite da assinatura

- **Effort por conversa:** seletor no cabeçalho (e na criação da conversa): padrão, low, medium, high, xhigh ou max.
  Troca ao vivo, vale a partir da próxima resposta.
- **Acabou o limite? Continua sozinha.** Quando o limite da assinatura (5 h ou semanal) corta uma conversa no meio,
  ela fica **⏳ esperando o limite** com o horário em que volta; ~1,5 min depois do reset a tela manda "continue de onde
  parou" e o Claude retoma (inclusive o que agentes em segundo plano deixaram pela metade). Sobrevive a reinício do
  servidor. No cabeçalho: **Retomar agora** ou **Cancelar**; mandar qualquer mensagem também cancela a espera.
  Sem horário de reset conhecido, tenta de novo a cada 15 min.

## Preview, paleta e busca

- **▶ Preview** (cabeçalho da conversa): sobe o servidor de dev na pasta da conversa (inclusive na worktree) numa
  **porta só dela** (a partir de 5100), então várias versões do mesmo projeto rodam lado a lado. O comando vem do
  `package.json` (`dev`/`start`; Vite/Next/Astro recebem `--port`) e fica salvo por projeto; `{porta}` no comando vira a
  porta e `PORT` vai no ambiente. Mostra link, log e "Pedir pro Claude testar"; o Claude recebe a URL do preview.
  Para sozinho ao remover a worktree, apagar a conversa ou desligar o servidor.
- **Ctrl+K (paleta):** conversas, tarefas e ações num lugar só, e **busca no histórico** de todas as conversas
  (ignora acentos e maiúsculas). ↑↓ e Enter.

## Quadro de tarefas e melhor de N

**▦ Quadro de tarefas** (lateral, ou Alt+Q): colunas *A fazer → Rodando → Revisão → Feito*, com arrastar e soltar.

**Seletor de projeto** (em *Nova conversa*, no topo do quadro e nos modais de tarefa e de issues): lista os repos do GitHub via `gh repo list` (seus e das suas orgs) junto com os que já estão no computador. Escolher um repo que ainda não está clonado roda `gh repo clone` em `Documentos/Projetos` (a pasta Documentos real, mesmo movida para o OneDrive; ou o `workfolder` da config / `WORKFOLDER`). O projeto escolhido filtra o quadro e já vale para **+ Tarefa** e **Importar issues** (que busca as issues sozinho). Dá para colar um caminho também.

- **+ Tarefa** (título, descrição, projeto, modelo) ou **⇣ Importar issues** abertas do GitHub do projeto.
- **▶ Iniciar** abre uma conversa em worktree própria com o pedido da tarefa. O card vai sozinho para *Revisão* quando a
  conversa termina; se ela precisar de você (permissão/pergunta), o card fica destacado.
- **Melhor de N:** inicie com *2 versões (Opus × Sonnet)*, *3 versões (Opus × Sonnet × Haiku)* ou *2 do mesmo modelo*.
  Cada versão roda na sua branch, em paralelo. Na revisão você vê o tamanho do diff de cada uma, abre e compara
  (**± Mudanças** de cada conversa) e clica **Escolher**: as outras perdem a worktree e são arquivadas.

## Celular na rede local

No rodapé da lateral, **📱 Celular**: ligue "Permitir acesso pela rede local" e aponte a câmera do celular pro QR.
O celular (no mesmo Wi-Fi) abre a tela completa: conversas, agentes, permissões, vigias.

- Desligado por padrão; só o próprio PC liga, gera QR, lista e revoga aparelhos.
- QR de uso único (5 min); cada aparelho ganha uma chave própria, revogável a qualquer momento.
- Só aceita IPs de rede privada (192.168.x, 10.x, 172.16-31.x); o resto é recusado. O celular não desliga o servidor nem mexe na config.
- Não use em Wi-Fi público (HTTP na rede local não é criptografado). No Windows, permita o Node no firewall em **redes privadas** quando pedir.
- No celular as notificações do navegador não funcionam (exigem HTTPS); o título e o contador continuam avisando.

## Vigias: fica de olho e age quando acontecer

Um vigia é **condição + o que fazer**. Quando a condição acontece, a instrução volta para a conversa de origem,
o Claude executa com todo o contexto e você é notificado. Roda no servidor da tela, então continua vigiando
com a conversa fechada.

| Tipo | Condições | Custo enquanto espera |
|---|---|---|
| PR | aprovado, CI verde/falhou/terminou, comentário novo, mergeado, fechado, mudou | zero (`gh`) |
| CI | run ou próximo run da branch: terminou, sucesso, falhou (traz o log da falha) | zero (`gh`) |
| Comando | sucesso, falha, saída contém X, saída mudou (health check, deploy, fila...) | zero |
| Script contínuo | cada linha que o script imprime (com filtro regex) ou quando ele termina: `tail -n0 -f` de log, loop que emite eventos, build longo. É o Monitor do Claude Code, mas sem limite de 30 min e com a conversa fechada | zero |
| Claude verifica | qualquer coisa sem API: thread do Slack/Teams, GMUD no Jira, uma página | ~US$ 0,02 por checagem (Haiku, a cada 10 min, só leitura) |

Três jeitos de criar:
- **Pedindo:** "fica de olho no PR e quando aprovarem roda os e2e", "me avisa quando o João responder no #deploys".
- **O Claude oferece:** depois de abrir PR, dar push, abrir GMUD ou mandar mensagem esperando resposta, ele pergunta
  (com botões) se quer que fique de olho e o que fazer depois.
- **Botão 👁 Vigiar** na conversa (já vem com o PR e a branch do projeto).

Na lateral, **Vigiando** mostra cada vigia com o estado e a próxima checagem: ↻ checar agora, ⏸ pausar, ✕ cancelar.
No terminal: `node "$DEV_AREA_PLUGIN/app/ferramentas/vigia.mjs" criar|listar|cancelar ...` (ao disparar, abre uma conversa na tela).
Validade padrão: 72 h.

## Padrões

Você não precisa decorar: peça normalmente e o Claude escolhe o padrão. Para referência (também funcionam como comando no terminal):

| Padrão | Para quê |
|---|---|
| `/dev-area:inicio` | menu: mostra o que dá pra fazer e encaminha |
| `/dev-area:brainstorm` | explorar uma ideia: opções, trade-offs, decisão, spec |
| `/dev-area:arquitetura` | entender um sistema: módulos, fluxos, integrações, diagrama |
| `/dev-area:implementar` | feature/correção com time de agentes (spec → ondas → revisão → QA) |
| `/dev-area:pr` | abrir PR no seu formato |
| `/dev-area:pr-acompanhar` | CI, reviews, comentários e conflitos (nunca faz merge) |
| `/dev-area:gmud` | montar a GMUD e preencher no Jira pelo Chrome (para antes de enviar) |
| `/dev-area:responder` | Slack, Teams, WhatsApp Web, Google Chat pelo Chrome, no seu tom |
| `/dev-area:memoria` / `kickoff` | memória do projeto (arquitetura, decisões, estado atual, roadmap) |
| `/dev-area:delegar` | mandar tarefa independente para o Codex ou o Gemini (outras contas) |
| `/dev-area:vigiar` | ficar de olho em PR, CI, comando ou conversa e agir quando acontecer |
| `/dev-area:mcp` | instalar/configurar um MCP oficial a pedido (registro em `~/.dev-area/mcp.json`, painel `/mcp`) |
| `/dev-area:tela` | abrir a tela |
| `/dev-area:atualizar` | pegar a versão nova e voltar na mesma sessão em segundos |
| `/dev-area:adaptar` | ensinar seu jeito a um padrão |
| `/dev-area:setup` | configuração inicial |

Padrões encadeiam: *"implementa X, abre o PR e a GMUD e avisa no #deploys"*.
Tudo que sai do computador (PR, GMUD, mensagem) é mostrado antes e só vai com o seu "ok".

## Seu perfil: a base que vira o seu jeito

O plugin traz uma **base** para cada padrão (`plugin/perfil-base/`). O `setup` copia para
`~/.dev-area/dados/perfil/`, e daí em diante **o seu perfil manda**:

- `geral.md`: vale em toda sessão (idioma, tom, regras de git, segredos); é injetado no início de cada conversa;
- `pr.md`: branch, commits, modelo de descrição, draft, reviewers;
- `gmud.md`: sistema, URL, campos do formulário. Na primeira GMUD o Claude lê o formulário real e ajusta com você;
- `mensagens.md`: apps, URLs e tom em cada um.

Corrigiu um rascunho? O padrão oferece gravar a preferência (`/dev-area:adaptar`). Com o tempo, cada skill fica com a sua cara.

## Seus dados

`~/.dev-area/dados/` (ou `DEV_AREA_DADOS`) guarda o perfil e a memória dos projetos:

```
dados/
  README.md            índice dos projetos
  perfil/              seu jeito (geral, pr, gmud, mensagens, ...)
  <projeto>/           README, arquitetura, decisoes, estado-atual, roadmap, specs/
```

O `setup` oferece transformar essa pasta num **repo git privado** seu: num PC novo, instalar o plugin e
clonar os dados já deixa tudo do seu jeito. Nada disso vai para o repo do dev-area.

## Estrutura do repo

```
.claude-plugin/marketplace.json   marketplace (aponta para plugin/)
plugin/                            o que é instalado
  skills/<padrão>/SKILL.md         os padrões
  agents/                          subagentes do time (dev-rapido, dev, gate, revisor, qa-browser)
  workflows/time.js                workflow do time de agentes (skill implementar)
  app/                             a tela: server.mjs, sessoes.mjs, vigias.mjs, atualizar.mjs + trocar.mjs (atualização rápida), ferramentas-mcp.mjs, limites.mjs (painel de limites), pc.mjs + pc/ponte.ps1 (controle do PC), abrir.mjs, web/, ferramentas/ (video, vigia)
  hooks/                           início de sessão (contexto + perfil) e registro das sessões do terminal
  perfil-base/                     base dos perfis
  referencia/chrome.md             como os padrões usam o navegador
  scripts/                         spec-check, codex-agente
  templates/                       modelos de memória e CLAUDE.md de projeto
tests/                             node --test tests/*.test.cjs && bash tests/hooks.test.sh
extras/                            legado do dev-brain (Habblaud, extensão VS Code, brain/project, setup de máquina)
install.ps1 / install.sh           instaladores de uma linha
```

Desenvolvendo: `claude --plugin-dir ./plugin` carrega a versão local; a tela local sobe com
`cd plugin/app && npm install && DEV_AREA_PORTA=4899 node abrir.mjs`.

## Segredos

Nenhum segredo entra no repo nem nos dados. Os padrões nunca leem `.env`, chaves ou tokens e documentam só **onde** ficam.
Login em Jira, Slack etc. é o seu, no seu Chrome: o Claude usa a sessão aberta e nunca digita senha.
