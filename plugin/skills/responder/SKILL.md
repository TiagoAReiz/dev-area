---
name: responder
description: Lê e responde mensagens no Slack, Microsoft Teams, WhatsApp Web ou Google Chat pelo Claude in Chrome, no tom do usuário (perfil de mensagens), sempre mostrando o rascunho antes de enviar. Também faz triagem do que está pendente. Use quando o usuário rodar /dev-area:responder, pedir "responde fulano", "avisa no Slack que o PR subiu", "o que tem de mensagem pra mim", "manda no grupo".
---

# Responder mensagens

Leia `$DEV_AREA_DADOS/perfil/mensagens.md` (se não existir, use `$DEV_AREA_PLUGIN/perfil-base/mensagens.md`)
e `$DEV_AREA_PLUGIN/referencia/chrome.md`.

## Modos
- **Responder alguém / uma conversa:** vá direto à conversa citada.
- **Avisar algo** (ex.: "avisa no #deploys que a GMUD foi aberta"): monte a mensagem com os links do trabalho atual (PR, GMUD, ticket).
- **Triagem** ("o que tem pra mim?"): liste não lidas/menções do app (ou de todos os do perfil), com 1 linha cada e
  sugestão (responder agora / depois / só ler). Não abra conversas privadas além do necessário para resumir.

## Fluxo
1. Abra o app numa aba nova (URL do perfil). Não logado: peça para o usuário logar e espere.
2. Ache a conversa (busca do app) e leia a thread **inteira** e o contexto recente antes de escrever.
3. Escreva no tom do perfil para aquele app. Fatos técnicos: só o que for verdade no trabalho atual; links reais.
   Nunca prometa prazo, valor ou decisão que o usuário não deu: deixe `[?]` e pergunte.
4. Mostre: app · conversa · texto final. Espere o "ok" (ou ajustes).
5. Digite no campo da conversa e envie. Confirme que apareceu enviada (screenshot ou `find`).

## Depois
Se a mensagem espera resposta (pergunta, pedido de aprovação), ofereça um **vigia** (skill `vigiar`, tipo `claude`) para trazer a resposta quando chegar.
Se o usuário mudou o tom/tamanho/formato do rascunho, ofereça gravar no perfil (`adaptar`), por app quando fizer sentido.
Nunca: enviar sem "ok", reagir/apagar/editar mensagens de outros, entrar em canais que o usuário não citou.
