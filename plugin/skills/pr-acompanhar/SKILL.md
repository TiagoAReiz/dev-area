---
name: pr-acompanhar
description: Acompanha pull requests abertos - status do CI, reviews, comentários pendentes e conflitos - e ajuda a resolver (corrigir CI, responder comentários, atualizar a branch), sem nunca fazer merge. Use quando o usuário rodar /dev-area:pr-acompanhar, perguntar "como estão meus PRs", "o CI passou?", "tem review pra responder?", ou pedir para cuidar de um PR até o merge.
---

# Acompanhar PR

Leia `$DEV_AREA_DADOS/perfil/pr.md` (seção "Acompanhamento").

## 1. Panorama
Sem PR específico: `gh search prs --author @me --state open --json repository,number,title,url,updatedAt`
(e `gh pr status` no repo atual). Para cada PR: `gh pr view <n> --json statusCheckRollup,reviewDecision,mergeable,reviews,comments`.
Mostre uma tabela curta: PR · CI (✅/❌/⏳) · review (aprovado / mudanças pedidas / pendente) · conflito · o que fazer.

## 2. Agir (um PR por vez, com o usuário)
- **CI vermelho:** `gh run view <id> --log-failed`, ache a causa, proponha a correção (commit na branch do PR). Flaky: diga e ofereça `gh run rerun --failed`.
- **Comentários de review:** liste os não resolvidos (`gh api repos/{owner}/{repo}/pulls/<n>/comments`); para cada um,
  corrija ou proponha resposta. Responda no PR citando o commit da correção, com "ok" do usuário.
- **Conflito / branch desatualizada:** proponha rebase ou merge da base conforme o perfil; resolva e mostre o resultado antes do push.
- **Aprovado e verde:** avise que está pronto para merge. **Nunca faça merge.**

## 3. Ficar de olho (opcional)
Prefira um **vigia** (skill `vigiar`): `pr/aprovado`, `pr/ci-terminou` ou `pr/comentario` com o próximo passo no "então".
Ele continua de olho com a conversa fechada e não gasta tokens enquanto espera.
Se o usuário quiser acompanhar sozinho até o merge, sugira `/loop 10m /dev-area:pr-acompanhar <PR>`
(ou o `/steward` do Claude Code, se disponível) e não faça polling manual.

No fim, atualize `estado-atual.md` do projeto e ofereça avisar alguém (`responder`).
