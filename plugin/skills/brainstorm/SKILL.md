---
name: brainstorm
description: Brainstorm inicial antes de codar - entende o problema, levanta opções com trade-offs, ajuda a decidir e registra o resultado (decisão + spec curta) na memória do projeto. Use quando o usuário rodar /dev-area:brainstorm, quiser "pensar junto", "explorar uma ideia", "como você faria X", "qual a melhor abordagem", ou trouxer uma ideia ainda solta.
---

# Brainstorm

Leia `$DEV_AREA_DADOS/perfil/brainstorm.md` se existir. Se houver projeto, leia `README.md` e `decisoes.md` da memória
(para não repropor algo descartado) e o código que o assunto toca.

## 1. Entender (curto)
Reformule o problema em 2–3 linhas e pergunte só o que muda a resposta: objetivo, quem usa, restrições
(prazo, stack, custo), o que é "pronto". Agrupe as perguntas numa mensagem.

## 2. Divergir
Traga **2 a 4 opções realmente diferentes** (não variações da mesma). Para cada uma: como funciona em 2 linhas,
prós, contras, custo/esforço (P/M/G) e risco principal. Inclua a opção "não fazer / fazer o mínimo" quando fizer sentido.

## 3. Convergir
Recomende uma, com o porquê. Questione a escolha do usuário se ela parecer frágil. Feche com a decisão explícita.

## 4. Registrar
Com o "ok" do usuário:
- `decisoes.md` do projeto: decisão, motivo, alternativas descartadas.
- Se virar trabalho: `specs/AAAA-MM-DD-<slug>.md` com objetivo, escopo, fora de escopo, riscos e primeiros passos.
- Sem projeto/memória: entregue o resumo na conversa e ofereça `/dev-area:memoria`.

Próximo passo natural: `implementar` (ou `arquitetura` se faltar entender o sistema).
