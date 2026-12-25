/**
 * Autocorretor leve PT-BR 100% offline para o editor de notas e Canvas do SAM.
 * Corrige apenas erros inequívocos de digitação e acentuação (sem mexer em URLs,
 * e-mails, #tags, [[wikilinks]], @menções, código ou palavras ignoradas pelo usuário).
 */

import type { SamAutoCorrectMode, SamSpellcheckConfig } from "@/types/appearance";

export const PT_BR_AUTOCORRECT_MAP: Record<string, string> = {
  // Palavras de altíssima frequência e falta de acento inequívoca
  voce: "você",
  voces: "vocês",
  nao: "não",
  tambem: "também",
  ja: "já",
  ate: "até",
  apos: "após",
  entao: "então",
  porem: "porém",
  alguem: "alguém",
  ninguem: "ninguém",
  alem: "além",
  atras: "atrás",
  atraves: "através",
  alias: "aliás",
  tres: "três",
  mes: "mês",
  sao: "são",
  serao: "serão",
  estao: "estão",
  estavamos: "estávamos",
  tinhamos: "tínhamos",
  fariamos: "faríamos",
  terao: "terão",
  farao: "farão",
  vao: "vão",
  eh: "é",
  mae: "mãe",
  maes: "mães",
  irma: "irmã",
  irmao: "irmão",
  irmaos: "irmãos",
  cao: "cão",
  caes: "cães",
  pao: "pão",
  paes: "pães",
  mao: "mão",
  maos: "mãos",
  chao: "chão",
  cafe: "café",
  amanha: "amanhã",
  manha: "manhã",
  coracao: "coração",
  coracoes: "corações",
  padrao: "padrão",
  padroes: "padrões",
  orgao: "órgão",
  orgaos: "órgãos",
  cidadao: "cidadão",
  cidadaos: "cidadãos",
  alemao: "alemão",
  alema: "alemã",
  dragao: "dragão",
  dragoes: "dragões",
  leao: "leão",
  leoes: "leões",
  vilao: "vilão",
  viloes: "vilões",
  bencao: "bênção",
  bencaos: "bênçãos",
  sotao: "sótão",
  aviao: "avião",
  avioes: "aviões",

  // Substantivos terminados em -ção / -são / -ão
  acao: "ação",
  acoes: "ações",
  alteracao: "alteração",
  alteracoes: "alterações",
  anotacao: "anotação",
  anotacoes: "anotações",
  aplicacao: "aplicação",
  aplicacoes: "aplicações",
  apresentacao: "apresentação",
  atencao: "atenção",
  atualizacao: "atualização",
  atualizacoes: "atualizações",
  avaliacao: "avaliação",
  colecao: "coleção",
  colecoes: "coleções",
  comissao: "comissão",
  comunicacao: "comunicação",
  conexao: "conexão",
  conexoes: "conexões",
  configuracao: "configuração",
  configuracoes: "configurações",
  construcao: "construção",
  correcao: "correção",
  correcoes: "correções",
  criacao: "criação",
  decisao: "decisão",
  decisoes: "decisões",
  descricao: "descrição",
  destruicao: "destruição",
  direcao: "direção",
  discussao: "discussão",
  documentacao: "documentação",
  edicao: "edição",
  edicoes: "edições",
  educacao: "educação",
  estacao: "estação",
  estacoes: "estações",
  excecao: "exceção",
  excecoes: "exceções",
  explicacao: "explicação",
  expressao: "expressão",
  funcao: "função",
  funcoes: "funções",
  impressao: "impressão",
  informacao: "informação",
  informacoes: "informações",
  instalacao: "instalação",
  localizacao: "localização",
  manutencao: "manutenção",
  missao: "missão",
  navegacao: "navegação",
  obrigacao: "obrigação",
  opcao: "opção",
  opcoes: "opções",
  opiniao: "opinião",
  opinioes: "opiniões",
  organizacao: "organização",
  permissao: "permissão",
  producao: "produção",
  profissao: "profissão",
  protecao: "proteção",
  questao: "questão",
  questoes: "questões",
  razao: "razão",
  razoes: "razões",
  recomendacao: "recomendação",
  regiao: "região",
  regioes: "regiões",
  religiao: "religião",
  reuniao: "reunião",
  reunioes: "reuniões",
  revisao: "revisão",
  secao: "seção",
  selecao: "seleção",
  sessao: "sessão",
  sincronizacao: "sincronização",
  situacao: "situação",
  situacoes: "situações",
  solucao: "solução",
  solucoes: "soluções",
  sugestao: "sugestão",
  sugestoes: "sugestões",
  transmissao: "transmissão",
  uniao: "união",
  verificacao: "verificação",
  versao: "versão",
  versoes: "versões",
  visao: "visão",

  // Cedilha (ç)
  abraco: "abraço",
  abracos: "abraços",
  alcancar: "alcançar",
  almocar: "almoçar",
  almoco: "almoço",
  avancar: "avançar",
  avanco: "avanço",
  cabeca: "cabeça",
  comeca: "começa",
  comecando: "começando",
  comecar: "começar",
  comeco: "começo",
  comecou: "começou",
  crianca: "criança",
  criancas: "crianças",
  diferenca: "diferença",
  diferencas: "diferenças",
  endereco: "endereço",
  enderecos: "endereços",
  espaco: "espaço",
  espacos: "espaços",
  esperanca: "esperança",
  forca: "força",
  lancar: "lançar",
  lancamento: "lançamento",
  licenca: "licença",
  mudanca: "mudança",
  mudancas: "mudanças",
  orcamento: "orçamento",
  peca: "peça",
  preco: "preço",
  precos: "preços",
  presenca: "presença",
  seguranca: "segurança",
  servico: "serviço",
  servicos: "serviços",

  // Adjetivos e proparoxítonas / paroxítonas inequívocas
  agil: "ágil",
  agradavel: "agradável",
  amavel: "amável",
  automatico: "automático",
  automatica: "automática",
  automaticos: "automáticos",
  automaticas: "automáticas",
  basico: "básico",
  basica: "básica",
  basicos: "básicos",
  basicas: "básicas",
  cientifico: "científico",
  cientifica: "científica",
  classico: "clássico",
  classica: "clássica",
  combustivel: "combustível",
  confiavel: "confiável",
  confortavel: "confortável",
  dificeis: "difíceis",
  dificil: "difícil",
  disponiveis: "disponíveis",
  disponivel: "disponível",
  docil: "dócil",
  dramatico: "dramático",
  economico: "econômico",
  economica: "econômica",
  elastico: "elástico",
  eletronico: "eletrônico",
  eletronica: "eletrônica",
  epico: "épico",
  epica: "épica",
  especifico: "específico",
  estavel: "estável",
  faceis: "fáceis",
  facil: "fácil",
  favoravel: "favorável",
  fertil: "fértil",
  fisico: "físico",
  fisica: "física",
  flexivel: "flexível",
  fragil: "frágil",
  gratis: "grátis",
  habil: "hábil",
  historico: "histórico",
  historica: "histórica",
  horrivel: "horrível",
  imovel: "imóvel",
  imoveis: "imóveis",
  impossiveis: "impossíveis",
  impossivel: "impossível",
  improvavel: "improvável",
  incriveis: "incríveis",
  incrivel: "incrível",
  inevitavel: "inevitável",
  instavel: "instável",
  invisivel: "invisível",
  logico: "lógico",
  logica: "lógica",
  magico: "mágico",
  magica: "mágica",
  maximo: "máximo",
  medico: "médico",
  medica: "médica",
  medicos: "médicos",
  medicas: "médicas",
  medio: "médio",
  memoravel: "memorável",
  minimo: "mínimo",
  movel: "móvel",
  moveis: "móveis",
  necessaria: "necessária",
  necessarias: "necessárias",
  necessario: "necessário",
  necessarios: "necessários",
  notavel: "notável",
  otima: "ótima",
  otimas: "ótimas",
  otimo: "ótimo",
  otimos: "ótimos",
  pessima: "péssima",
  pessimas: "péssimas",
  pessimo: "péssimo",
  pessimos: "péssimos",
  plastico: "plástico",
  portatil: "portátil",
  possiveis: "possíveis",
  possivel: "possível",
  pratico: "prático",
  propria: "própria",
  proprias: "próprias",
  proprio: "próprio",
  proprios: "próprios",
  provavel: "provável",
  proxima: "próxima",
  proximas: "próximas",
  proximo: "próximo",
  proximos: "próximos",
  publico: "público",
  publicos: "públicos",
  rapido: "rápido",
  rapida: "rápida",
  razoavel: "razoável",
  renovavel: "renovável",
  responsaveis: "responsáveis",
  responsavel: "responsável",
  saudavel: "saudável",
  sensivel: "sensível",
  serio: "sério",
  serios: "sérios",
  simbolico: "simbólico",
  simbolica: "simbólica",
  sistematico: "sistemático",
  sustentavel: "sustentável",
  tecnica: "técnica",
  tecnicas: "técnicas",
  tecnico: "técnico",
  tecnicos: "técnicos",
  telefonico: "telefônico",
  terrivel: "terrível",
  textil: "têxtil",
  ultima: "última",
  ultimas: "últimas",
  ultimo: "último",
  ultimos: "últimos",
  unica: "única",
  unicas: "únicas",
  unico: "único",
  unicos: "únicos",
  uteis: "úteis",
  util: "útil",
  variaveis: "variáveis",
  variavel: "variável",
  viavel: "viável",
  visivel: "visível",
  vulneravel: "vulnerável",

  // Substantivos comuns acentuados
  acucar: "açúcar",
  agencia: "agência",
  agua: "água",
  album: "álbum",
  albuns: "álbuns",
  aluminio: "alumínio",
  ambito: "âmbito",
  analise: "análise",
  analises: "análises",
  angulo: "ângulo",
  aniversario: "aniversário",
  aparencia: "aparência",
  aparencias: "aparências",
  apice: "ápice",
  area: "área",
  areas: "áreas",
  armazem: "armazém",
  arvore: "árvore",
  arvores: "árvores",
  audio: "áudio",
  audios: "áudios",
  ausencia: "ausência",
  automovel: "automóvel",
  beneficio: "benefício",
  beneficios: "benefícios",
  bonus: "bônus",
  cadaver: "cadáver",
  calculo: "cálculo",
  calculos: "cálculos",
  calendario: "calendário",
  camera: "câmera",
  cancer: "câncer",
  capitulo: "capítulo",
  capitulos: "capítulos",
  carater: "caráter",
  cardapio: "cardápio",
  celula: "célula",
  celulas: "células",
  cemiterio: "cemitério",
  cenario: "cenário",
  cenarios: "cenários",
  cerebro: "cérebro",
  ciencia: "ciência",
  ciencias: "ciências",
  circulo: "círculo",
  circunstancia: "circunstância",
  codigo: "código",
  codigos: "códigos",
  colegio: "colégio",
  comentario: "comentário",
  comentarios: "comentários",
  comercio: "comércio",
  competencia: "competência",
  condominio: "condomínio",
  consciencia: "consciência",
  consequencia: "consequência",
  consistencia: "consistência",
  cranio: "crânio",
  credito: "crédito",
  criterio: "critério",
  criterios: "critérios",
  cumplice: "cúmplice",
  debito: "débito",
  demonio: "demônio",
  dependencia: "dependência",
  deposito: "depósito",
  diario: "diário",
  diarios: "diários",
  dicionario: "dicionário",
  distancia: "distância",
  dominio: "domínio",
  duzia: "dúzia",
  edificio: "edifício",
  emergencia: "emergência",
  episodio: "episódio",
  episodios: "episódios",
  escritorio: "escritório",
  especie: "espécie",
  especies: "espécies",
  espetaculo: "espetáculo",
  essencia: "essência",
  estagio: "estágio",
  estomago: "estômago",
  estudio: "estúdio",
  evidencia: "evidência",
  evidencias: "evidências",
  exercicio: "exercício",
  exercicios: "exercícios",
  existencia: "existência",
  experiencia: "experiência",
  experiencias: "experiências",
  fabula: "fábula",
  familia: "família",
  familias: "famílias",
  fenomeno: "fenômeno",
  fenix: "fênix",
  ferias: "férias",
  formula: "fórmula",
  formulas: "fórmulas",
  forum: "fórum",
  foruns: "fóruns",
  fossil: "fóssil",
  frequencia: "frequência",
  genero: "gênero",
  generos: "gêneros",
  genio: "gênio",
  gloria: "glória",
  gremio: "grêmio",
  habito: "hábito",
  habitos: "hábitos",
  hamburguer: "hambúrguer",
  helice: "hélice",
  hifen: "hífen",
  hipotese: "hipótese",
  historia: "história",
  historias: "histórias",
  horario: "horário",
  horarios: "horários",
  imperio: "império",
  importancia: "importância",
  independencia: "independência",
  indice: "índice",
  indices: "índices",
  inteligencia: "inteligência",
  intimo: "íntimo",
  inumeros: "inúmeros",
  inventario: "inventário",
  itinerario: "itinerário",
  lagrima: "lágrima",
  lampada: "lâmpada",
  lapis: "lápis",
  lider: "líder",
  lideres: "líderes",
  lingua: "língua",
  linguas: "línguas",
  maquina: "máquina",
  maquinas: "máquinas",
  materia: "matéria",
  materias: "matérias",
  memoria: "memória",
  memorias: "memórias",
  missil: "míssil",
  misterio: "mistério",
  misterios: "mistérios",
  modulo: "módulo",
  modulos: "módulos",
  musica: "música",
  musicas: "músicas",
  nivel: "nível",
  niveis: "níveis",
  numero: "número",
  numeros: "números",
  obstaculo: "obstáculo",
  oculos: "óculos",
  odio: "ódio",
  oficio: "ofício",
  onibus: "ônibus",
  paciencia: "paciência",
  pagina: "página",
  paginas: "páginas",
  parabens: "parabéns",
  passaro: "pássaro",
  passaros: "pássaros",
  patio: "pátio",
  patrimonio: "patrimônio",
  periodo: "período",
  periodos: "períodos",
  persistencia: "persistência",
  polen: "pólen",
  preferencia: "preferência",
  premio: "prêmio",
  premios: "prêmios",
  privilegio: "privilégio",
  proposito: "propósito",
  radio: "rádio",
  referencia: "referência",
  referencias: "referências",
  regua: "régua",
  relatorio: "relatório",
  relatorios: "relatórios",
  relogio: "relógio",
  residencia: "residência",
  resistencia: "resistência",
  sabado: "sábado",
  sacrificio: "sacrifício",
  salario: "salário",
  saude: "saúde",
  seculo: "século",
  seculos: "séculos",
  sequencia: "sequência",
  serie: "série",
  series: "séries",
  silencio: "silêncio",
  simbolo: "símbolo",
  simbolos: "símbolos",
  sindrome: "síndrome",
  sintese: "síntese",
  substancia: "substância",
  subtitulo: "subtítulo",
  tenis: "tênis",
  terca: "terça",
  termino: "término",
  territorio: "território",
  titulo: "título",
  titulos: "títulos",
  tolerancia: "tolerância",
  topico: "tópico",
  topicos: "tópicos",
  torax: "tórax",
  transferencia: "transferência",
  transito: "trânsito",
  triangulo: "triângulo",
  tunel: "túnel",
  tuneis: "túneis",
  usuario: "usuário",
  usuarios: "usuários",
  veiculo: "veículo",
  veiculos: "veículos",
  vertice: "vértice",
  vertices: "vértices",
  video: "vídeo",
  videos: "vídeos",
  virus: "vírus",
  vitima: "vítima",
  vitoria: "vitória",
  vitorias: "vitórias",
  vocabulario: "vocabulário",

  // Erros de digitação e ortografia frequentes em PT-BR
  aconcelho: "aconselho",
  aconetece: "acontece",
  acotece: "acontece",
  advinhar: "adivinhar",
  aguma: "alguma",
  algmas: "algumas",
  apartir: "a partir",
  burogracia: "burocracia",
  concerteza: "com certeza",
  conscerteza: "com certeza",
  defato: "de fato",
  derrepente: "de repente",
  difcil: "difícil",
  encherga: "enxerga",
  enchergar: "enxergar",
  equecer: "esquecer",
  escrve: "escreve",
  escrver: "escrever",
  escrevr: "escrever",
  excessao: "exceção",
  exmeplo: "exemplo",
  exmplo: "exemplo",
  fazr: "fazer",
  geito: "jeito",
  imposivel: "impossível",
  mecher: "mexer",
  mechu: "mexeu",
  menas: "menos",
  mendingo: "mendigo",
  metereologia: "meteorologia",
  mortandela: "mortadela",
  muinto: "muito",
  necesario: "necessário",
  neccessario: "necessário",
  porblema: "problema",
  porqe: "porque",
  poruqe: "porque",
  posivel: "possível",
  preciza: "precisa",
  previlegio: "privilégio",
  principla: "principal",
  probema: "problema",
  probelma: "problema",
  requezito: "requisito",
  talves: "talvez",
};

const ABBREVIATIONS = new Set([
  "sr",
  "sra",
  "srta",
  "dr",
  "dra",
  "prof",
  "profa",
  "etc",
  "ex",
  "obs",
  "pag",
  "pág",
  "fig",
  "vs",
  "av",
  "num",
  "núm",
  "vol",
  "cap",
]);

const DELIMITER_CHARS = new Set([
  " ",
  "\u00a0",
  ",",
  ".",
  "!",
  "?",
  ";",
  ":",
  ")",
  "]",
]);

export function isLikelyDesktopDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return !window.matchMedia("(pointer: coarse)").matches;
}

export function shouldRunAutoCorrect(mode: SamAutoCorrectMode): boolean {
  if (mode === "OFF") return false;
  if (mode === "ALWAYS") return true;
  return isLikelyDesktopDevice();
}

function preserveCase(source: string, replacement: string): string {
  if (!source) return replacement;
  if (source === source.toUpperCase() && source !== source.toLowerCase()) {
    return replacement.toUpperCase();
  }
  const firstUpper =
    source[0] === source[0].toUpperCase() &&
    source[0] !== source[0].toLowerCase();
  if (firstUpper) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/** Verifica se o trecho imediatamente anterior ao delimitador não deve ser corrigido (URL, email, #tag, [[link]], @menção, código). */
function isProtectedToken(beforeDelimiter: string, tokenStartIdx: number): boolean {
  const prevChar = tokenStartIdx > 0 ? beforeDelimiter[tokenStartIdx - 1] : "";
  if (prevChar === "#" || prevChar === "@" || prevChar === "/" || prevChar === "\\" || prevChar === "`") {
    return true;
  }
  // Evita mexer dentro de [[wikilink sem fechar
  const lastOpenWiki = beforeDelimiter.lastIndexOf("[[");
  const lastCloseWiki = beforeDelimiter.lastIndexOf("]]");
  if (lastOpenWiki > lastCloseWiki) return true;

  // Evita mexer em URLs / e-mails / caminhos
  const fullChunk = beforeDelimiter.slice(
    Math.max(
      beforeDelimiter.lastIndexOf(" "),
      beforeDelimiter.lastIndexOf("\u00a0"),
      beforeDelimiter.lastIndexOf("\n")
    ) + 1
  );
  if (
    /^(https?:\/\/|www\.)/i.test(fullChunk) ||
    fullChunk.includes("@") ||
    fullChunk.includes("://") ||
    fullChunk.includes("/") ||
    fullChunk.includes("\\")
  ) {
    return true;
  }
  return false;
}

function shouldAutoCapitalizeBeforeWord(
  prefixBeforeWord: string,
  word: string
): boolean {
  if (!word || word[0] !== word[0].toLowerCase()) return false;
  // Detecta final de frase seguido de espaço(s): ". ", "! ", "? "
  const match = prefixBeforeWord.match(/([.!?])\s+$/);
  if (!match) return false;
  if (match[1] === ".") {
    // Não capitaliza após abreviações comuns (ex., dr., sr., etc.)
    const beforeDot = prefixBeforeWord
      .slice(0, prefixBeforeWord.length - match[0].length)
      .match(/([a-zA-ZÀ-ÿ]+)$/);
    if (beforeDot && ABBREVIATIONS.has(beforeDot[1].toLowerCase())) {
      return false;
    }
    // Não capitaliza após reticências (...)
    if (prefixBeforeWord.slice(0, prefixBeforeWord.length - match[0].length).endsWith(".")) {
      return false;
    }
  }
  return true;
}

export interface AutocorrectMatch {
  start: number;
  end: number;
  original: string;
  replacement: string;
}

/**
 * Avalia o texto imediatamente antes do cursor e retorna a substituição sugerida
 * apenas quando o último caractere digitado é um delimitador (espaço ou pontuação).
 */
export function findAutocorrectBeforeCaret(
  textBeforeCaret: string,
  config: SamSpellcheckConfig
): AutocorrectMatch | null {
  if (!textBeforeCaret || textBeforeCaret.length < 2) return null;
  if (!shouldRunAutoCorrect(config.autoCorrectMode)) return null;

  const lastChar = textBeforeCaret[textBeforeCaret.length - 1];
  if (!DELIMITER_CHARS.has(lastChar)) return null;

  const beforeDelimiter = textBeforeCaret.slice(0, -1);
  const wordMatch = beforeDelimiter.match(/([a-zA-ZÀ-ÿ-]+)$/);
  if (!wordMatch) return null;

  const word = wordMatch[1];
  const wordStart = beforeDelimiter.length - word.length;
  if (word.length < 2) return null;

  // Ignora palavras no dicionário pessoal
  const ignoredSet = new Set(
    (config.ignoredWords ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const lower = word.toLowerCase();
  if (ignoredSet.has(lower)) return null;

  if (isProtectedToken(beforeDelimiter, wordStart)) return null;

  let nextWord = word;
  const mapped = PT_BR_AUTOCORRECT_MAP[lower];
  if (mapped) {
    nextWord = preserveCase(word, mapped);
  }

  if (config.autoCapitalize) {
    const prefixBeforeWord = beforeDelimiter.slice(0, wordStart);
    if (shouldAutoCapitalizeBeforeWord(prefixBeforeWord, nextWord)) {
      nextWord = nextWord[0].toUpperCase() + nextWord.slice(1);
    }
  }

  if (nextWord === word) return null;

  return {
    start: wordStart,
    end: wordStart + word.length,
    original: word,
    replacement: nextWord,
  };
}

/** Verifica se um offset em Markdown puro está dentro de bloco ```...``` ou `código`. */
function isInsideMarkdownCode(fullText: string, offset: number): boolean {
  const before = fullText.slice(0, offset);
  const fences = before.match(/```/g);
  if (fences && fences.length % 2 === 1) return true;
  const lineStart = before.lastIndexOf("\n") + 1;
  const lineBefore = before.slice(lineStart);
  const ticks = lineBefore.match(/`/g);
  if (ticks && ticks.length % 2 === 1) return true;
  return false;
}

/** Aplica autocorreção diretamente no nó de texto do cursor em um `contentEditable` (sem reescrever innerHTML). */
export function applyAutocorrectInEditable(
  el: HTMLElement,
  config: SamSpellcheckConfig
): boolean {
  if (typeof window === "undefined") return false;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;

  const anchor = sel.anchorNode;
  if (!anchor || anchor.nodeType !== Node.TEXT_NODE || !el.contains(anchor)) {
    return false;
  }

  const parentEl = anchor.parentElement;
  if (
    parentEl?.closest(
      "code, pre, [data-wiki-page], [data-mention-page], [data-wiki-create], a[href]"
    )
  ) {
    return false;
  }

  const textNode = anchor as Text;
  const caretOffset = sel.anchorOffset;
  const textBefore = (textNode.nodeValue ?? "").slice(0, caretOffset);
  const match = findAutocorrectBeforeCaret(textBefore, config);
  if (!match) return false;

  const value = textNode.nodeValue ?? "";
  textNode.nodeValue =
    value.slice(0, match.start) + match.replacement + value.slice(match.end);

  const delta = match.replacement.length - match.original.length;
  const nextCaret = Math.max(0, caretOffset + delta);
  const nextRange = document.createRange();
  nextRange.setStart(textNode, Math.min(nextCaret, textNode.length));
  nextRange.collapse(true);
  sel.removeAllRanges();
  sel.addRange(nextRange);
  return true;
}

/** Aplica autocorreção em `<textarea>` ou `<input type="text">` preservando o cursor. */
export function applyAutocorrectInTextareaValue(
  fullValue: string,
  selectionStart: number | null,
  config: SamSpellcheckConfig,
  options?: { skipMarkdownCode?: boolean }
): { value: string; caret: number; changed: boolean } {
  if (selectionStart === null || selectionStart < 2) {
    return { value: fullValue, caret: selectionStart ?? 0, changed: false };
  }
  if (options?.skipMarkdownCode && isInsideMarkdownCode(fullValue, selectionStart)) {
    return { value: fullValue, caret: selectionStart, changed: false };
  }
  const textBefore = fullValue.slice(0, selectionStart);
  const match = findAutocorrectBeforeCaret(textBefore, config);
  if (!match) {
    return { value: fullValue, caret: selectionStart, changed: false };
  }
  const nextValue =
    fullValue.slice(0, match.start) +
    match.replacement +
    fullValue.slice(match.end);
  const delta = match.replacement.length - match.original.length;
  return {
    value: nextValue,
    caret: selectionStart + delta,
    changed: true,
  };
}
