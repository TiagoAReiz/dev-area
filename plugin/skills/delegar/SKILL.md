---
name: delegar
description: Delega uma tarefa independente e bem especificada a outra IA (Codex ou Gemini, outras assinaturas) para dividir a carga entre as contas. Use quando o trabalho for longo ou volumoso (pesquisa em código, análise, revisão de diff, geração de testes, refactor mecânico) e puder rodar sem o contexto da conversa, quando a sua assinatura do Claude estiver apertada, ou quando o usuário pedir uma segunda opinião de outra IA. Não use para decisão de arquitetura, tarefa que depende da conversa, edição nos mesmos arquivos que você está mexendo ou qualquer coisa com segredo.
---

# Delegar para outra IA (Codex ou Gemini)

O comando `node "$DEV_AREA_PLUGIN/scripts/agente.mjs"` (abaixo, `agente`) roda o CLI da outra IA de forma não
interativa num repo, com um prompt, e devolve **uma linha de JSON** no stdout (diagnóstico vai no stderr).
Cada IA usa a própria conta/login. Se ela não estiver instalada ou logada, o comando diz isso: peça ao usuário para
abrir **🔑 Contas** na tela do dev-area.

## 1. Quando delegar

**Delegue** quando a tarefa é independente e bem especificada; o trabalho é volumoso (pesquisa, análise, revisão de diff,
testes, refactor mecânico); você quer seguir com outra coisa; a sua assinatura está apertada; ou o usuário quer a visão
de outra IA.

**Não delegue** decisão de arquitetura ou de produto, tarefa que depende do que foi conversado, edição em arquivos que você
está mexendo, ou nada que envolva segredo.

**Qual IA:** Codex é bom em tarefas de código longas e mecânicas; Gemini tem contexto enorme (bom para varrer muito
código de uma vez). Se o usuário preferir uma, use a dele.

## 2. Como chamar

```bash
node "$DEV_AREA_PLUGIN/scripts/agente.mjs" --ia codex --repo <pasta> [--escrever] [--modelo M] [--continuar SESSAO] <<'PROMPT'
Objetivo: ...
Arquivos: ...
Restrições: ...
Pronto quando: ...
Não faça: não commite, não dê push.
PROMPT
```

- `--ia codex|gemini` (obrigatório).
- `--repo <pasta>`: onde a IA trabalha (padrão: pasta atual).
- `--escrever`: libera edição dentro do repo (Codex: sandbox `workspace-write`; Gemini: aprova as ações sozinho).
  Sem ela, só leitura (Codex `read-only`; Gemini modo `plan`). Exige repo git.
- `--modelo <nome>`: modelo da IA, se o usuário pedir.
- `--continuar <sessao>`: continua a sessão anterior (o `sessao` do JSON da chamada anterior), para pedir ajuste sem repetir o contexto.
- Prompt sempre por heredoc com `<<'PROMPT'` (com aspas), nunca na linha de comando.
- Tarefa longa: rode com `run_in_background: true` e siga trabalhando; você é avisado quando terminar.

## 3. O prompt precisa ser autocontido

A outra IA **não viu a conversa**. Todo prompt diz: **objetivo**, **arquivos** (quais ler; quais pode alterar),
**restrições** (o que não mudar, padrão a seguir com um arquivo de referência), **critério de pronto** (comando que deve
passar ou formato da resposta) e **o que não fazer** (sempre "não commite e não dê push").
Se não consegue escrever esses cinco itens, a tarefa ainda não está pronta para delegar.

## 4. Ler o resultado

```json
{ "status": "ok", "ia": "codex", "sessao": "…", "resumo": "…", "arquivos": ["src/x.ts"], "duracao_s": 84.2 }
```

| `status` | exit | O que fazer |
|---|---|---|
| `ok` | 0 | Leia o `resumo` e confira o trabalho (abaixo). |
| `falhou` | 1 | Leia o erro no `resumo`. Corrija o prompt ou faça você mesmo; não repita igual. |
| `uso` | 2 | Chamada inválida (flag, prompt vazio, `--escrever` fora de git). Corrija e rode de novo. |
| `indisponivel` | 3 | IA não instalada ou sem login. Peça ao usuário para abrir 🔑 Contas na tela; enquanto isso, faça você. |

Com `ok` e `--escrever`: confira `arquivos` com `git diff` inteiro antes de aceitar; reverta o que fugiu do escopo e avise
o usuário; rode os gates do projeto. **Nunca repasse o `resumo` ao usuário sem checar**: é a opinião da outra IA.

## 5. Segurança

- Nunca passe segredos no prompt (senha, token, chave, `.env` ou o conteúdo deles).
- `--escrever` só com a árvore limpa nos arquivos envolvidos (`git status --porcelain` antes).
- Nunca duas IAs editando o mesmo arquivo ao mesmo tempo.
- A outra IA não commita nem dá push: quem faz isso é você, depois de revisar.
