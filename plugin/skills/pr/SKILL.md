---
name: pr
description: Cria um pull request no formato do usuário - confere a branch e as mudanças, organiza commits, escreve título e descrição pelo modelo do perfil e abre com gh. Use quando o usuário rodar /dev-area:pr, pedir para "abrir PR", "subir isso", "criar pull request", ou no fim de uma implementação quando ele quiser entregar.
---

# Criar PR

Leia `$DEV_AREA_DADOS/perfil/pr.md` (se não existir, use `$DEV_AREA_PLUGIN/perfil-base/pr.md`). O perfil manda.

## 1. Conferir
- `gh auth status` ok; `git status`, `git branch --show-current`, branch padrão do repo.
- Está na branch padrão? Crie a branch no padrão do perfil antes de commitar.
- Mudanças não commitadas: proponha os commits (mensagens no padrão do perfil) e mostre antes.
- Já existe PR para a branch (`gh pr view`)? Então é atualização: ofereça `pr-acompanhar` em vez de abrir outro.
- Rode os testes/lint do projeto (seção "Específico deste projeto" do `CLAUDE.md`, ou o óbvio do stack). Falhou: avise antes de seguir.

## 2. Escrever
- Leia o diff contra a base (`git diff <base>...HEAD`) e, se houver, a spec/ticket da memória.
- Título e descrição pelo **modelo do perfil**, preenchidos com fatos do diff (nada genérico).
  Link de ticket/GMUD se existir. Sem atribuição de IA.
- Mostre título + descrição + reviewers/labels/draft e espere o "ok".

## 3. Abrir
`git push -u origin <branch>` e `gh pr create --base <base> --title ... --body-file <arquivo temporário> [--draft] [--reviewer ...] [--label ...]`.
Responda com o link do PR.

## 4. Depois
- **Ofereça um vigia** (skill `vigiar`), com AskUserQuestion: quando o CI passar / aprovarem, faço ___ (testes, GMUD, aviso).
  Inclua a opção **"Auto merge"**: mergeia sozinho quando ficar pronto (vigia `pr`, quando `pronto-merge`, acao `merge`,
  método do perfil ou `merge`). Só ligue o auto merge com o "sim" do usuário (ou se ele pediu "abre e mergeia").
- Ofereça: acompanhar (`pr-acompanhar`), abrir GMUD (`gmud`) ou avisar alguém (`responder`).
- Se o usuário corrigiu o texto/formato, ofereça gravar como preferência (`adaptar`).
- Atualize `estado-atual.md` da memória do projeto com o PR aberto, se houver memória.
