# Perfil: GMUD

<!-- Lido pela skill `gmud`. É uma BASE: cada empresa tem seu formulário.
     Na primeira GMUD, a skill olha o formulário real no navegador e ajusta este arquivo com você
     (campos, nomes, valores fixos). Depois disso, toda GMUD sai no seu formato. -->

## Onde abrir
- Sistema: Jira (via Claude in Chrome, logado na sua conta Atlassian).
- URL do projeto/fila: _preencher_ (ex.: `https://empresa.atlassian.net/jira/servicedesk/projects/GMUD`)
- Tipo de item: _preencher_ (ex.: "Change", "Requisição de Mudança")

## Campos
<!-- Um por linha: nome exato no formulário → de onde vem / valor fixo.
     A skill preenche a partir do PR, do diff e da conversa. -->
- Resumo/Título → `[<sistema>] <o que muda>` em até 80 caracteres
- Descrição → o que muda e por quê, em linguagem de negócio
- Justificativa → motivo (bug, demanda, melhoria) com link do ticket de origem
- Sistemas afetados → serviços/repos tocados
- Impacto → quem é afetado e como; indisponibilidade prevista
- Risco → baixo/médio/alto com 1 linha de motivo
- Plano de implantação → passos numerados (deploy, migração, flags)
- Plano de rollback → passos numerados para voltar
- Plano de testes / evidências → testes feitos e links (PR, CI, prints)
- Janela → data e horário de início/fim
- Responsável → você
- Aprovadores → _preencher_

## Regras
- Mostrar a GMUD completa em texto antes de abrir o navegador.
- Preencher o formulário e **parar antes de enviar**: o envio é sempre confirmação sua.
- Anexar o link da GMUD criada no PR (comentário) se houver PR.
