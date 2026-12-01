// Resumos curtos de ferramentas para a tela (uma linha legível por ação).
import path from 'node:path';

const base = (p) => (p ? path.basename(String(p)) : '');
const corta = (s, n = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const ROTULOS = {
  Read: 'Leu', Write: 'Criou', Edit: 'Editou', MultiEdit: 'Editou', NotebookEdit: 'Editou notebook',
  Bash: 'Rodou', PowerShell: 'Rodou', Grep: 'Buscou', Glob: 'Procurou arquivos', WebFetch: 'Abriu link',
  WebSearch: 'Pesquisou', Agent: 'Agente', Task: 'Agente', Skill: 'Padrão', TodoWrite: 'Plano',
  AskUserQuestion: 'Pergunta', ToolSearch: 'Carregou ferramentas',
};

// -> { rotulo, resumo, detalhe?, tipo? }
export function resumirFerramenta(nome, input = {}) {
  const i = input || {};
  let rotulo = ROTULOS[nome];
  let resumo = '';
  let detalhe;
  let tipo = 'acao';
  switch (nome) {
    case 'Read': resumo = base(i.file_path); break;
    case 'Write': resumo = base(i.file_path); detalhe = corta(i.content, 2000); break;
    case 'Edit': case 'MultiEdit': resumo = base(i.file_path);
      detalhe = i.old_string !== undefined ? `- ${corta(i.old_string, 900)}\n+ ${corta(i.new_string, 900)}` : undefined; break;
    case 'Bash': case 'PowerShell': resumo = i.description || corta(i.command); detalhe = i.command; break;
    case 'Grep': resumo = `"${corta(i.pattern, 60)}"${i.path ? ` em ${base(i.path)}` : ''}`; break;
    case 'Glob': resumo = i.pattern; break;
    case 'WebFetch': resumo = i.url; break;
    case 'WebSearch': resumo = i.query; break;
    case 'Agent': case 'Task':
      tipo = 'agente';
      resumo = `${String(i.subagent_type || 'geral').replace(/^dev-area:/, '')}${i.model ? ` (${i.model})` : ''}: ${corta(i.description || i.prompt, 90)}`;
      break;
    case 'AskUserQuestion': tipo = 'oculta'; resumo = ''; break;
    case 'ToolSearch': resumo = String(i.query || '').replace(/^select:/, '').split(',').map((n) => n.split('__').pop()).join(', '); break;
    case 'Skill': tipo = 'padrao'; resumo = String(i.skill || '').replace(/^dev-area:/, ''); break;
    case 'TodoWrite':
      tipo = 'plano';
      detalhe = JSON.stringify((i.todos || []).map((t) => ({ texto: t.content || t.activeForm, status: t.status })));
      resumo = `${(i.todos || []).filter((t) => t.status === 'completed').length}/${(i.todos || []).length}`;
      break;
    default:
      if (nome.startsWith('mcp__dev-area-tela__vigia_')) {
        rotulo = 'Vigia';
        resumo = { criar: `criou: ${i.titulo || `${i.tipo}/${i.quando}`}`, listar: 'listou', cancelar: `cancelou ${i.id}` }[nome.split('vigia_')[1]] || nome;
      } else if (nome.startsWith('mcp__claude-in-chrome__')) {
        rotulo = 'Navegador';
        resumo = `${nome.replace('mcp__claude-in-chrome__', '')}${i.url ? ` ${i.url}` : ''}${i.action ? ` ${i.action}` : ''}`;
      } else if (nome.startsWith('mcp__')) {
        rotulo = nome.split('__')[1];
        resumo = nome.split('__').slice(2).join(' ');
      } else {
        rotulo = nome;
        resumo = corta(JSON.stringify(i), 100);
      }
  }
  return { rotulo: rotulo || nome, resumo: corta(resumo), detalhe, tipo };
}

export function resumirResultado(conteudo) {
  if (typeof conteudo === 'string') return corta(conteudo, 300);
  if (Array.isArray(conteudo)) {
    return corta(conteudo.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join(' '), 300);
  }
  return '';
}
