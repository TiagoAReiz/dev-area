# dev-area

A área de desenvolvimento no Claude Code: **padrões de trabalho prontos** (brainstorm, arquitetura, implementação
com time de agentes, PR, GMUD, mensagens), um **perfil** que adapta cada padrão ao seu jeito e um **painel** simples
para ver o que está rodando.

É um plugin do Claude Code: markdown, um pouco de bash e um HTML. Sem servidor, banco ou build.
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
numa conversa curta e confere `gh`, `git` e a extensão Claude in Chrome.

Atualizar: rode o instalador de novo (ou `claude plugin update dev-area@dev-area`).

## Usar

Comece por **`/dev-area:inicio`**, ou só peça o que quer: o Claude escolhe o padrão.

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
| `/dev-area:delegar-codex` | mandar tarefa independente para um agente do Codex |
| `/dev-area:painel` | abrir o painel |
| `/dev-area:adaptar` | ensinar seu jeito a um padrão |
| `/dev-area:setup` | configuração inicial |

Padrões encadeiam: *"implementa X, abre o PR e a GMUD e avisa no #deploys"*.
Tudo que sai do computador (PR, GMUD, mensagem) é mostrado antes e só vai com o seu "ok".

## Painel

`/dev-area:painel` abre uma página local que se atualiza sozinha:

- **Rodando agora:** cada sessão do Claude Code aberta (projeto, último pedido, padrão em uso, subagentes ativos)
  e se está *trabalhando*, *esperando você* ou *precisa de você* (pedido de permissão).
- **O que dá pra fazer:** o catálogo dos padrões, com o comando para copiar.

Os hooks do plugin registram os eventos em `~/.dev-area/sessoes/` e regeneram `~/.dev-area/painel-dados.js`.
Nada sai da máquina.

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
  hooks/                           início de sessão (contexto + perfil) e eventos do painel
  painel/painel.html               o painel
  perfil-base/                     base dos perfis
  referencia/chrome.md             como os padrões usam o navegador
  scripts/                         painel.sh, spec-check, codex-agente
  templates/                       modelos de memória e CLAUDE.md de projeto
tests/                             node --test tests/*.test.cjs && bash tests/hooks.test.sh
extras/                            legado do dev-brain (Habblaud, extensão VS Code, brain/project, setup de máquina)
install.ps1 / install.sh           instaladores de uma linha
```

Desenvolvendo o plugin: `claude --plugin-dir ./plugin` carrega a versão local sem instalar.

## Segredos

Nenhum segredo entra no repo nem nos dados. Os padrões nunca leem `.env`, chaves ou tokens e documentam só **onde** ficam.
Login em Jira, Slack etc. é o seu, no seu Chrome: o Claude usa a sessão aberta e nunca digita senha.
