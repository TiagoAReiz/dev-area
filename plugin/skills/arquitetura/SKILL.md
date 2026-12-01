---
name: arquitetura
description: Entende e documenta a arquitetura de um sistema/repo - stack, módulos, pontos de entrada, fluxos principais, dados, integrações, infra e riscos - com diagrama Mermaid, e grava no arquitetura.md da memória do projeto. Use quando o usuário rodar /dev-area:arquitetura, pedir para "entender esse sistema", "mapear o repo", "como isso funciona", onboarding num código novo, ou antes de uma mudança estrutural.
---

# Arquitetura

Leia `$DEV_AREA_DADOS/perfil/arquitetura.md` se existir e a memória do projeto (`README.md`, `arquitetura.md`).
Se já houver `arquitetura.md` preenchido, o trabalho é **conferir e atualizar**, não reescrever.

## 1. Mapear (lendo o código, sem perguntar o que dá pra descobrir)
- **Stack e build:** manifests (package.json, pom.xml, go.mod, requirements…), Dockerfile, compose, CI.
- **Estrutura:** pastas principais e a responsabilidade de cada uma; pontos de entrada (main, rotas, handlers, jobs).
- **Fluxos:** 2–5 fluxos importantes ponta a ponta (ex.: request → controller → service → repo → banco).
- **Dados:** bancos, schemas/migrations, filas, caches.
- **Integrações:** APIs externas e **onde** ficam as credenciais (nunca os valores).
- **Infra:** onde roda, ambientes, deploy.
Repo grande: delegue a varredura a um subagente `Explore` (com modelo explícito) por área e consolide.

## 2. Mostrar
Resumo de uma tela + um diagrama Mermaid (`flowchart` de componentes; `sequenceDiagram` para o fluxo mais crítico).
Aponte riscos e cheiros (acoplamentos, pontos únicos de falha, dívida óbvia) separados dos fatos.
Pergunte só o que o código não responde (ex.: "quem consome essa fila?").

## 3. Gravar
Com "ok": `$DEV_AREA_DADOS/<projeto>/arquitetura.md` nas seções Infra, Organização do código, Fluxos principais,
Integrações e credenciais (+ o diagrama). Sem memória do projeto: rode `memoria` antes.
Decisões arquiteturais descobertas ("usa X porque Y") vão para `decisoes.md`.
