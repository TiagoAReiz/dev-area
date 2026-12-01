---
name: gmud
description: Monta uma GMUD (gestão de mudança / change request) a partir do PR, diff e conversa, e preenche o formulário no Jira (ou outro sistema do perfil) pelo Claude in Chrome, parando antes de enviar. Aprende o formulário real do usuário e ajusta o perfil. Use quando o usuário rodar /dev-area:gmud, pedir "abre a GMUD", "change request", "requisição de mudança", "preciso de janela pro deploy".
---

# GMUD

Leia `$DEV_AREA_DADOS/perfil/gmud.md` (se não existir, copie de `$DEV_AREA_PLUGIN/perfil-base/gmud.md` para lá).
Leia `$DEV_AREA_PLUGIN/referencia/chrome.md` antes de usar o navegador.

## 1. Juntar o material
- PR(s) da mudança (`gh pr view --json title,body,url,files`), diff, spec/decisões da memória do projeto.
- Pergunte só o que não dá para deduzir: janela (data/hora), ambiente, aprovadores, se há indisponibilidade.

## 2. Redigir
Preencha **cada campo da seção "Campos" do perfil**, na ordem e com os nomes do perfil.
Linguagem de negócio na descrição e no impacto; passos numerados em implantação e rollback (rollback real, testável).
Risco coerente com o tamanho da mudança. Mostre a GMUD inteira em texto e ajuste com o usuário.

## 3. Preencher no navegador
1. Abra a URL do perfil numa aba nova. Sem URL no perfil: pergunte e grave no perfil.
2. Crie o item do tipo do perfil e preencha campo a campo com `form_input` (selects, datas e usuários com `find` + clique).
3. **Primeira vez ou formulário diferente do perfil** (campo novo, obrigatório que não estava lá, nome diferente):
   leia o formulário inteiro com `read_page`, liste as diferenças e, com "ok", atualize a seção "Campos" do perfil
   (é assim que a base vira o modelo da empresa do usuário).
4. **Pare antes de criar/enviar.** Screenshot ou resumo do que está preenchido e peça o "ok". Só então clique em criar.
5. Pegue o número/link da GMUD criada.

## 4. Depois
- Ofereça um **vigia** (skill `vigiar`, tipo `claude`, lendo a GMUD no Jira) para avisar quando ela for aprovada, e o que fazer em seguida.
- Comente o link da GMUD no PR (`gh pr comment`), com "ok".
- Registre no `estado-atual.md` do projeto.
- Ofereça avisar aprovadores/time (`responder`).
- Correções de estilo que o usuário fez no texto: ofereça gravar no perfil (`adaptar`).
