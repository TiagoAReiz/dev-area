---
name: adaptar
description: Ensina o jeito do usuário a um padrão do dev-area, gravando no perfil dele ($DEV_AREA_DADOS/perfil/). Use quando o usuário rodar /dev-area:adaptar, disser "da próxima vez faz assim", "minha GMUD tem o campo X", "meus PRs são em inglês", "mais curto nas mensagens", ou corrigir o mesmo detalhe de estilo duas vezes num padrão.
---

# Adaptar

O plugin traz a **base**; o perfil em `$DEV_AREA_DADOS/perfil/` é o **jeito do usuário** e sempre vence a base.

1. Identifique o padrão e o arquivo:
   `geral.md` (vale em tudo) · `pr.md` (pr, pr-acompanhar) · `gmud.md` · `mensagens.md` (responder) ·
   `<padrão>.md` para qualquer outro (crie se não existir, com título `# Perfil: <padrão>`).
2. Se o arquivo não existir no perfil, copie de `$DEV_AREA_PLUGIN/perfil-base/` antes.
3. Escreva a preferência como regra curta e concreta, na seção certa, **substituindo** a regra antiga que ela contradiz
   (não acumule versões). Exemplo bom: "Título de PR em inglês, verbo no imperativo". Ruim: "usuário prefere inglês às vezes".
4. Mostre o diff e grave com "ok".
5. Se `$DEV_AREA_DADOS` for repo git: `git -C "$DEV_AREA_DADOS" add perfil && git -C "$DEV_AREA_DADOS" commit -m "perfil(<padrão>): <resumo>"` e ofereça push.

Não grave no perfil: segredos, dados de cliente, nada que só valha para esta tarefa.
Se a mudança for algo que deveria valer para **todo mundo** que usa o dev-area (não só este usuário),
sugira também abrir uma issue/PR no repo do dev-area para melhorar a base.
