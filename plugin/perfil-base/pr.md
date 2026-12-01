# Perfil: PR

<!-- Lido pelas skills `pr` e `pr-acompanhar`. Tudo aqui pode mudar: é o SEU jeito de abrir PR. -->

## Branch
- Nome: `<tipo>/<descricao-curta>` (tipos: feat, fix, refactor, chore, docs).
- Base padrão: a branch padrão do repo (`gh repo view --json defaultBranchRef`).

## Commits
- Conventional Commits em pt-BR: `feat: adiciona login com Google`.
- Um commit por mudança lógica; nada de "wip" no PR final.

## PR
- Idioma: pt-BR.
- Título: igual ao commit principal.
- Abrir como **draft**: não (mude para sim se preferir revisar antes).
- Reviewers padrão: nenhum (ex.: `@time-backend`).
- Labels padrão: nenhuma.

### Modelo da descrição
```markdown
## O que muda
<1–3 linhas>

## Por quê
<contexto, link do ticket>

## Como testar
- [ ] <passo>

## Riscos / rollback
<o que pode dar errado e como voltar>
```

## Acompanhamento
- CI vermelho: investigar e propor correção antes de avisar.
- Comentário de review: responder no próprio PR depois de corrigir, citando o commit.
- Nunca fazer merge sozinho.
