export interface SamBuiltInTemplate {
  id: string;
  name: string;
  category: "Produtividade" | "Estudos" | "Criatividade" | "Pessoal";
  description: string;
  icon: string;
  tags: string[];
  markdown: string;
}

export const SAM_BUILT_IN_TEMPLATES: SamBuiltInTemplate[] = [
  {
    id: "tpl_meeting",
    name: "Ata de Reunião",
    category: "Produtividade",
    description: "Pauta, decisões tomadas e próximos passos com responsáveis.",
    icon: "users",
    tags: ["reuniao", "trabalho"],
    markdown: `# Ata de Reunião

## Informações Gerais
- **Data:** ${new Date().toLocaleDateString("pt-BR")}
- **Participantes:** 
- **Objetivo principal:** 

## Pauta & Discussões
- 

## Decisões Tomadas
> Resumo das principais definições acordadas.

## Próximos Passos (Ações)
- [ ] Definir responsável e prazo da primeira entrega
- [ ] Enviar resumo para os participantes`,
  },
  {
    id: "tpl_study",
    name: "Ficha de Estudo (Cornell)",
    category: "Estudos",
    description: "Resumo estruturado com perguntas-chave, conceitos e revisão.",
    icon: "book",
    tags: ["estudos"],
    markdown: `# Ficha de Estudo

## Tema & Fonte
- **Assunto:** 
- **Livro / Aula / Link:** 

## Conceitos Principais
- 

## Perguntas de Revisão
- [ ] Qual é a ideia central deste tema?
- [ ] Como aplicar isso na prática?

## Resumo com Minhas Palavras
> Escreva aqui um resumo curto de 3 linhas como se estivesse explicando para outra pessoa.`,
  },
  {
    id: "tpl_project",
    name: "Planejamento de Projeto",
    category: "Produtividade",
    description: "Escopo, metas, marcos, riscos e checklist de entregas.",
    icon: "rocket",
    tags: ["projeto"],
    markdown: `# Planejamento de Projeto

## Visão Geral
- **Objetivo:** 
- **Prazo desejado:** 

## Metas & Entregáveis
- [ ] Fase 1 — Pesquisa e definição
- [ ] Fase 2 — Execução principal
- [ ] Fase 3 — Revisão e lançamento

## Recursos & Links Úteis
- 

## Riscos e Pontos de Atenção
> Anote bloqueios possíveis e como contorná-los.`,
  },
  {
    id: "tpl_rpg_character",
    name: "Ficha de Personagem / Lore",
    category: "Criatividade",
    description: "Perfeito para campanhas de RPG, livros e worldbuilding.",
    icon: "sparkles",
    tags: ["rpg", "lore", "personagem"],
    markdown: `# Ficha de Personagem

## Identidade
- **Nome / Título:** 
- **Raça / Origem:** 
- **Facção / Afiliação:** 

## Aparência & Personalidade
- **Traços marcantes:** 
- **Motivação:** 
- **Medo ou fraqueza:** 

## História & Conexões
> Relacione com outras notas usando [[Nome da Nota]].

## Ganchos & Segredos
- [ ] Segredo a ser revelado na história`,
  },
  {
    id: "tpl_daily_journal",
    name: "Diário Reflexivo",
    category: "Pessoal",
    description: "Intenções da manhã, prioridades, gratidão e balanço do dia.",
    icon: "calendar",
    tags: ["diario", "pessoal"],
    markdown: `# Diário — ${new Date().toLocaleDateString("pt-BR")}

## Prioridades de Hoje (Top 3)
- [ ] 
- [ ] 
- [ ] 

## Notas & Acontecimentos
- 

## Fechamento do Dia
> O que funcionou bem hoje? O que posso ajustar amanhã?`,
  },
  {
    id: "tpl_reading_list",
    name: "Resenha de Livro / Filme",
    category: "Pessoal",
    description: "Citações favoritas, avaliação e aprendizados marcantes.",
    icon: "bookmark",
    tags: ["leitura", "cultura"],
    markdown: `# Resenha & Anotações

## Ficha Técnica
- **Título:** 
- **Autor / Diretor:** 
- **Nota pessoal:** / 5

## Citações Favoritas
> "Trecho marcante..."

## Principais Aprendizados
- 
- `,
  },
];
