---
name: vigiar
description: Vigias do dev-area - ficar de olho em algo (PR ser aprovado, CI terminar, comando/health check, resposta numa conversa do Slack/Teams, uma página) e, quando acontecer, executar uma tarefa (rodar testes, fazer deploy, responder, avisar). Use quando o usuário disser "fica de olho", "me avisa quando", "quando aprovarem faz X", "espera o CI e roda Y", "monitora", "acompanha" - e OFEREÇA por conta própria logo depois de abrir PR, dar push com CI, abrir GMUD, mandar mensagem esperando resposta, ou disparar deploy/job demorado.
---

# Vigiar

Um vigia = **condição** + **o que fazer**. Ele roda no servidor da tela do dev-area (continua mesmo com a conversa
fechada) e, quando dispara, manda a instrução de volta para a conversa de origem, que executa com todo o contexto.

## Quando oferecer (sem o usuário pedir)

Logo depois de criar algo que vai demorar para ter resposta, pergunte **uma vez**, com a ferramenta AskUserQuestion
(vira botões na tela), oferecendo o vigia já montado com o próximo passo óbvio:

| Acabou de... | Oferta |
|---|---|
| abrir PR | "Fico de olho? Quando o CI passar e aprovarem, eu ___ (ex.: rodo os testes e2e / te aviso / abro a GMUD)" |
| dar push / disparar CI | "Espero o CI terminar e, se falhar, investigo e proponho a correção?" |
| abrir GMUD | "Te aviso quando a GMUD for aprovada?" |
| mandar mensagem esperando resposta | "Fico de olho na resposta do fulano no #canal e te trago um resumo?" |
| subir deploy / job longo | "Vigio o health check e rodo os testes de fumaça quando subir?" |

Opções típicas: **"Sim, e depois ___"** (com a ação), **"Só me avisa"**, **"Não precisa"**. Se o usuário já pediu, não pergunte: crie.
Não ofereça para coisa que termina em segundos, nem mais de uma vez pela mesma coisa.

## Escolher o tipo (do mais barato para o mais caro)

1. **pr**: `aprovado`, `ci-verde`, `ci-falhou`, `ci-terminou`, `comentario`, `mergeado`, `fechado`, `mudou`, `pronto-merge`. Checa com `gh`, sem tokens.
   **Auto merge** = `pronto-merge` + `acao: merge` (+ `metodo` merge|squash|rebase): o servidor faz o `gh pr merge` sozinho
   quando o PR estiver aprovado, com CI verde e sem conflito; se o CI falhar, der conflito ou pedirem mudanças, avisa a
   conversa uma vez e continua esperando. Só com pedido/"sim" explícito do usuário. Na tela também há o botão ⇢ Auto merge.
2. **ci**: `terminou`, `sucesso`, `falhou`, por `run` (id/URL) ou `branch` (vigia o próximo run). Se falhar, o final do log já vem junto.
3. **comando**: `sucesso`, `falha`, `contem` (+ `texto`), `mudou`. Ex.: health check, status de deploy, fila, `kubectl rollout status`.
4. **script** (contínuo): `linha` (cada linha do stdout que bate o `filtro` dispara; continua vigiando) ou `saiu` (dispara
   quando o script termina, com o exit code e as últimas linhas). É o **Monitor do Claude Code, só que durável**: roda no
   servidor da tela, sem limite de 30 min, e segue com a conversa fechada. Use para fluxo contínuo: log com
   `Get-Content arquivo.log -Wait -Tail 0` / `tail -n0 -f arquivo.log`, um loop que imprime uma linha por evento novo, um
   job longo (`npm run build` com `saiu`). Regras do Monitor valem aqui:
   - o `filtro` (regex) cobre **sucesso e falha** (`Build succeeded|ERROR|FAILED|Traceback`): silêncio não é sucesso;
   - nada de despejar log cru sem filtro (mais de 30 eventos/h pausa o vigia);
   - comece logs do fim (`-Tail 0` / `-n0`): se o servidor reiniciar, o script reinicia e não repete linhas antigas;
   - se o script terminar sozinho (quando=`linha`), o vigia encerra e avisa a conversa.
5. **claude**: só para o que não tem API (Slack, Teams, WhatsApp, Jira, uma página logada). Uma checagem curta com Haiku
   pelo Chrome, **só leitura**, a cada 10 min (mínimo 5). Escreva `verificar` com o lugar exato (workspace, canal, thread, URL)
   e `condicao` objetiva ("Fulano respondeu na thread do deploy", "a GMUD 1234 mudou para Aprovada").

Sempre que der, prefira `pr`/`ci`/`comando`/`script` a `claude`. "Aprovado e CI verde" = um vigia `pr/aprovado` com `entao` que
começa conferindo o CI (o resumo do disparo já traz o estado do CI).

## Escrever o "então"

É a instrução que você vai receber de volta, horas depois: escreva **concreta e autossuficiente**, como um pedido.
Bom: "Rode `npm run test:e2e` na branch feat/login; se passar, comente no PR #12 'e2e ok'; se falhar, investigue e me mostre a causa."
Ruim: "continuar". Ações externas (merge, deploy em produção, mandar mensagem) continuam precisando de confirmação do
usuário no momento do disparo, a não ser que ele tenha autorizado explicitamente ao criar o vigia.
Vazio = só avisar.

## Como criar

- **Na tela** (o contexto diz que você está na tela do dev-area): use as ferramentas `vigia_criar`, `vigia_listar`, `vigia_cancelar`.
- **No terminal:** o mesmo motor, pelo script (sobe o servidor da tela se precisar; ao disparar, abre uma conversa na tela na pasta):
  ```bash
  node "$DEV_AREA_PLUGIN/app/ferramentas/vigia.mjs" criar --tipo pr --pr 12 --quando aprovado --entao "roda os testes e2e"
  node "$DEV_AREA_PLUGIN/app/ferramentas/vigia.mjs" listar
  ```
- Para algo que só importa **nesta sessão do terminal e nos próximos minutos**, os monitores nativos do Claude Code servem
  (ferramenta Monitor, ou `/loop`). Para qualquer coisa que pode levar horas, use o vigia: ele sobrevive à sessão fechada.
  O mesmo script que você passaria ao Monitor serve como vigia `script` (sem o limite de 30 min do Monitor).

Depois de criar, diga em uma linha: o que está vigiando, o que vai fazer, e que dá pra ver/cancelar na tela em "Vigiando".

## Quando um vigia dispara

Chega uma mensagem começando com "🔔 Vigia". Execute o "então" (respeitando as confirmações acima), e termine com um
resumo curto do que fez. Se o vigia era de algo que agora gera outra espera (ex.: testes passaram, agora esperar merge),
ofereça o próximo vigia.
