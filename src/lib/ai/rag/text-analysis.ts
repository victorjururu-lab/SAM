/**
 * Análise de Texto em Português para o Assistente do SAM (puro, sem dependências — roda
 * no navegador ou no servidor). Inclui: normalização, radicalização (stemming) leve,
 * sinônimos do dia a dia, detecção do tipo de pergunta, períodos de tempo e datas.
 */

export const PT_STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "a", "o", "as", "os", "e", "em", "no", "na",
  "nos", "nas", "um", "uma", "uns", "umas", "para", "pra", "pro", "por", "com",
  "sem", "que", "se", "ao", "aos", "como", "mais", "mas", "foi", "ser", "sao",
  "esta", "este", "isso", "isto", "aquilo", "qual", "quais", "sobre", "entre",
  "pelo", "pela", "pelos", "pelas", "seu", "sua", "seus", "suas", "me", "meu",
  "minha", "meus", "minhas", "tem", "tenho", "temos", "onde", "quando", "eu",
  "voce", "voces", "ele", "ela", "eles", "elas", "nos", "lhe", "ja", "nao",
  "sim", "ou", "tambem", "muito", "pouco", "ate", "apos", "desde", "num",
  "numa", "dele", "dela", "deles", "delas", "esse", "essa", "esses", "essas",
  "aquele", "aquela", "estou", "estava", "era", "sera", "vai", "vou", "ha",
  "foram", "fiz", "faz", "fazer", "algum", "alguma", "alguns", "algumas",
  "todo", "toda", "todos", "todas", "sabe", "saber", "diga", "fale", "falar",
  "mostre", "mostrar", "quero", "queria", "gostaria", "poderia", "pode",
  "favor", "porfavor", "anotei", "anotado", "anotada", "escrevi", "nota",
  "notas", "anotacao", "anotacoes", "cofre", "sam", "ai", "la", "aqui", "agora",
  "entao", "assim", "coisa", "coisas", "vez", "quanto", "quanta", "quantos",
  "quantas", "quem", "porque", "pois", "the", "and", "of", "to", "is",
]);

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/r\$\s?/g, " rs ")
    .replace(/[^\w\s#/:-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Radicalizador leve para português em 2 etapas (plural -> sufixo), consistente e seguro */
const PLURAL_RULES: Array<[string, string]> = [
  ["oes", "ao"], ["aes", "ao"], ["ais", "al"], ["eis", "el"], ["ois", "ol"],
  ["res", "r"], ["zes", "z"], ["ses", "s"], ["ens", "em"], ["ns", "m"],
];

const SUFFIX_RULES: Array<[string, string, number]> = [
  // [sufixo, substituição, tamanho mínimo do radical]
  ["amento", "", 4], ["imento", "", 4], ["acao", "", 3], ["icao", "", 3],
  ["mente", "", 4], ["idade", "", 4], ["ismo", "", 4], ["ista", "", 4],
  ["avel", "", 4], ["ivel", "", 4], ["zinho", "", 3], ["zinha", "", 3],
  ["inho", "", 3], ["inha", "", 3], ["aremo", "", 3], ["eremo", "", 3],
  ["iremo", "", 3], ["ariamo", "", 3], ["avamo", "", 3], ["aramo", "", 3],
  ["aram", "", 3], ["eram", "", 3], ["iram", "", 3], ["avam", "", 3],
  ["ando", "", 3], ["endo", "", 3], ["indo", "", 3], ["ado", "", 3],
  ["ada", "", 3], ["ido", "", 3], ["ida", "", 3], ["ava", "", 3],
  ["amo", "", 3], ["emo", "", 3], ["imo", "", 3], ["ao", "ao", 2],
  ["ar", "", 3], ["er", "", 3], ["ir", "", 3], ["ou", "", 3], ["ei", "", 3],
  ["o", "", 3], ["a", "", 3], ["e", "", 3],
];

const stemCache = new Map<string, string>();

export function stemPt(word: string): string {
  const cached = stemCache.get(word);
  if (cached) return cached;
  if (stemCache.size > 20000) stemCache.clear();
  let w = word;
  if (w.length <= 3 || /\d/.test(w)) {
    stemCache.set(word, w);
    return w;
  }
  // Etapa 1: plural
  let pluralDone = false;
  for (const [suf, rep] of PLURAL_RULES) {
    if (w.endsWith(suf) && w.length - suf.length >= 2) {
      w = w.slice(0, w.length - suf.length) + rep;
      pluralDone = true;
      break;
    }
  }
  if (!pluralDone && w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) {
    w = w.slice(0, -1);
  }
  // Etapa 2: sufixos derivacionais / verbais / vogal temática
  for (const [suf, rep, minStem] of SUFFIX_RULES) {
    if (w.endsWith(suf) && w.length - suf.length >= minStem) {
      w = w.slice(0, w.length - suf.length) + rep;
      break;
    }
  }
  if (stemCache.size > 20000) stemCache.clear();
  stemCache.set(word, w);
  return w;
}
export function tokenize(text: string, keepStopwords = false): string[] {
  return normalizeText(text)
    .replace(/#/g, " ")
    .split(/[\s/:-]+/)
    .filter(
      (t) =>
        t.length >= 2 && (keepStopwords || !PT_STOPWORDS.has(t))
    );
}

export function stemTokens(text: string): string[] {
  return tokenize(text).map(stemPt);
}

/**
 * Grupos de sinônimos do dia a dia (normalizados, sem acento).
 * Uma pergunta como "quanto custa o hotel?" também procura "diária", "hospedagem", "R$"...
 */
const SYNONYM_GROUPS: string[][] = [
  ["hotel", "hospedagem", "pousada", "hostel", "airbnb", "estadia", "acomodacao", "hospedar", "hospedado", "hospedados", "diaria", "reserva", "ficaremos"],
  ["gasto", "gastar", "gastei", "custo", "custa", "custar", "preco", "valor", "orcamento", "pagar", "paguei", "despesa", "rs", "reais", "dinheiro", "total", "estimado", "estimada"],
  ["viagem", "viajar", "ferias", "roteiro", "passeio", "turismo", "visitar", "conhecer"],
  ["voo", "passagem", "passagens", "aviao", "aereo", "aerea", "aereas", "aeroporto", "embarque"],
  ["tarefa", "tarefas", "afazer", "pendente", "pendentes", "checklist", "fazer", "concluir", "todo"],
  ["livro", "livros", "leitura", "ler", "autor", "romance", "paginas"],
  ["comida", "restaurante", "comer", "cafe", "confeitaria", "doce", "pastel", "pasteis", "culinaria", "receita", "prato", "jantar", "almoco", "provar"],
  ["reuniao", "encontro", "call", "meeting", "conversa", "pauta"],
  ["medico", "saude", "exame", "exames", "consulta", "checkup", "check", "hospital", "rotina"],
  ["data", "dia", "prazo", "vencimento", "agenda", "calendario", "horario"],
  ["personagem", "heroi", "heroina", "protagonista", "npc", "vilao"],
  ["cidade", "local", "lugar", "lugares", "regiao", "bairro", "capital"],
  ["mala", "bagagem", "levar", "malas"],
  ["documento", "passaporte", "visto", "identidade", "rg", "cpf"],
  ["trabalho", "emprego", "projeto", "cliente", "empresa", "escritorio"],
  ["estudo", "estudar", "aula", "curso", "prova", "modulo", "aprender", "aprendizado", "aprendizados"],
  ["ideia", "ideias", "inspiracao", "brainstorm"],
  ["compra", "compras", "comprar", "mercado", "supermercado", "loja"],
  ["casa", "lar", "apartamento", "moradia"],
  ["familia", "pais", "filhos", "filho", "filha", "esposa", "marido"],
  ["seguro", "seguradora", "cobertura", "apolice"],
  ["trem", "comboio", "comboios", "metro", "onibus", "transporte"],
  ["meta", "metas", "objetivo", "objetivos", "habito", "habitos"],
  ["lenda", "historia", "mito", "profecia"],
  ["foto", "fotografia", "fotos", "camera", "edicao"],
];

const synonymIndex = (() => {
  const map = new Map<string, Set<string>>();
  for (const group of SYNONYM_GROUPS) {
    const stems = group.map(stemPt);
    for (const s of stems) {
      const set = map.get(s) ?? new Set<string>();
      stems.forEach((x) => x !== s && set.add(x));
      map.set(s, set);
    }
  }
  return map;
})();

export function expandStemsWithSynonyms(stems: string[]): string[] {
  const out = new Set<string>();
  for (const s of stems) {
    synonymIndex.get(s)?.forEach((x) => {
      if (!stems.includes(x)) out.add(x);
    });
  }
  return [...out];
}

// ============================================================================
// TIPO DE PERGUNTA
// ============================================================================
export type QuestionType =
  | "QUANTITY"
  | "DATE"
  | "PLACE"
  | "PERSON"
  | "LIST"
  | "HOW"
  | "WHY"
  | "YES_NO"
  | "GENERAL";

export function detectQuestionType(question: string): QuestionType {
  const q = normalizeText(question);
  if (/\b(quanto|quanta|quantos|quantas|valor|preco|custa|custo|gast)/.test(q)) return "QUANTITY";
  if (/\b(quando|que dia|qual dia|que data|qual data|prazo|que horas|ate quando)\b/.test(q)) return "DATE";
  if (/\b(onde|aonde|em que lugar|qual lugar|qual bairro|qual cidade|qual hotel)\b/.test(q)) return "PLACE";
  if (/\b(quem|com quem)\b/.test(q)) return "PERSON";
  if (/\b(quais|liste|listar|lista|enumere|todas as|todos os)\b/.test(q)) return "LIST";
  if (/\b(como)\b/.test(q)) return "HOW";
  if (/\b(por que|porque|por qual motivo|motivo)\b/.test(q)) return "WHY";
  if (/^(e |sera que |eu )?(tenho|ja|existe|ha|tem)\b/.test(q)) return "YES_NO";
  return "GENERAL";
}

// ============================================================================
// PERÍODOS DE TEMPO ("semana passada", "este mês", "em julho"...)
// ============================================================================
const MONTHS = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro",
];

export interface TimeRange {
  from: Date;
  to: Date;
  label: string;
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function parseTimeRange(question: string, now = new Date()): TimeRange | null {
  const q = normalizeText(question);
  const today = startOfDay(now);

  if (/\bhoje\b/.test(q)) return { from: today, to: endOfDay(now), label: "hoje" };
  if (/\bontem\b/.test(q)) {
    const d = new Date(today);
    d.setDate(d.getDate() - 1);
    return { from: d, to: endOfDay(d), label: "ontem" };
  }
  const lastN = q.match(/\bultim[oa]s?\s+(\d{1,3})\s+dias\b/);
  if (lastN) {
    const d = new Date(today);
    d.setDate(d.getDate() - Number(lastN[1]));
    return { from: d, to: endOfDay(now), label: `últimos ${lastN[1]} dias` };
  }
  if (/\b(semana passada|ultima semana)\b/.test(q)) {
    const d = new Date(today);
    const dow = (d.getDay() + 6) % 7;
    const startThis = new Date(d);
    startThis.setDate(d.getDate() - dow);
    const startPrev = new Date(startThis);
    startPrev.setDate(startThis.getDate() - 7);
    const endPrev = new Date(startThis);
    endPrev.setMilliseconds(-1);
    return { from: startPrev, to: endPrev, label: "semana passada" };
  }
  if (/\b(esta semana|essa semana|nesta semana|nessa semana|da semana)\b/.test(q)) {
    const d = new Date(today);
    const dow = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dow);
    return { from: d, to: endOfDay(now), label: "esta semana" };
  }
  if (/\b(mes passado|ultimo mes)\b/.test(q)) {
    const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const to = new Date(today.getFullYear(), today.getMonth(), 0, 23, 59, 59);
    return { from, to, label: "mês passado" };
  }
  if (/\b(este mes|esse mes|neste mes|nesse mes)\b/.test(q)) {
    return {
      from: new Date(today.getFullYear(), today.getMonth(), 1),
      to: endOfDay(now),
      label: "este mês",
    };
  }
  if (/\b(ano passado)\b/.test(q)) {
    const y = today.getFullYear() - 1;
    return { from: new Date(y, 0, 1), to: new Date(y, 11, 31, 23, 59, 59), label: "ano passado" };
  }
  if (/\b(este ano|esse ano|neste ano)\b/.test(q)) {
    return { from: new Date(today.getFullYear(), 0, 1), to: endOfDay(now), label: "este ano" };
  }
  return null;
}

/** Mês mencionado na pergunta (ex: "em julho") — usado para dar preferência a trechos com essa data */
export function detectMentionedMonth(question: string): number | null {
  const q = normalizeText(question);
  for (let i = 0; i < MONTHS.length; i++) {
    if (new RegExp(`\\b${MONTHS[i]}\\b`).test(q)) return i;
  }
  return null;
}

// ============================================================================
// DATAS E HORÁRIOS PARA LEMBRETES ("sexta às 15h", "amanhã de manhã", "dia 20/07")
// ============================================================================
const WEEKDAYS: Array<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(-feira)?\b/, 1],
  [/\bterca(-feira)?\b/, 2],
  [/\bquarta(-feira)?\b/, 3],
  [/\bquinta(-feira)?\b/, 4],
  [/\bsexta(-feira)?\b/, 5],
  [/\bsabado\b/, 6],
];

export function parseDateTimePt(
  text: string,
  now = new Date()
): { date: Date; label: string; hasTime: boolean } | null {
  const q = normalizeText(text).replace(/-feira/g, "");
  let date: Date | null = null;
  let label = "";

  if (/\bdepois de amanha\b/.test(q)) {
    date = startOfDay(now);
    date.setDate(date.getDate() + 2);
    label = "depois de amanhã";
  } else if (/\bamanha\b/.test(q)) {
    date = startOfDay(now);
    date.setDate(date.getDate() + 1);
    label = "amanhã";
  } else if (/\bhoje\b/.test(q)) {
    date = startOfDay(now);
    label = "hoje";
  }

  if (!date) {
    const inDays = q.match(/\bem (\d{1,3}) dias?\b/);
    if (inDays) {
      date = startOfDay(now);
      date.setDate(date.getDate() + Number(inDays[1]));
      label = `em ${inDays[1]} dias`;
    }
  }

  if (!date) {
    const dm = q.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (dm) {
      const day = Number(dm[1]);
      const month = Number(dm[2]) - 1;
      let year = dm[3] ? Number(dm[3]) : now.getFullYear();
      if (year < 100) year += 2000;
      date = new Date(year, month, day);
      if (!dm[3] && date < startOfDay(now)) date.setFullYear(year + 1);
      label = `${String(day).padStart(2, "0")}/${String(month + 1).padStart(2, "0")}`;
    }
  }

  if (!date) {
    const dayOfMonth = q.match(/\bdia (\d{1,2})(?: de ([a-z]+))?\b/);
    if (dayOfMonth) {
      const day = Number(dayOfMonth[1]);
      const monthIdx = dayOfMonth[2] ? MONTHS.indexOf(dayOfMonth[2]) : -1;
      date = new Date(
        now.getFullYear(),
        monthIdx >= 0 ? monthIdx : now.getMonth(),
        day
      );
      if (date < startOfDay(now)) {
        if (monthIdx >= 0) date.setFullYear(date.getFullYear() + 1);
        else date.setMonth(date.getMonth() + 1);
      }
      label = `dia ${day}${dayOfMonth[2] ? ` de ${dayOfMonth[2]}` : ""}`;
    }
  }

  if (!date) {
    for (const [re, dow] of WEEKDAYS) {
      if (re.test(q)) {
        date = startOfDay(now);
        let diff = (dow - date.getDay() + 7) % 7;
        if (diff === 0) diff = 7;
        if (/\b(que vem|proxima|proximo)\b/.test(q) && diff < 7) diff += 7;
        date.setDate(date.getDate() + diff);
        label = q.match(re)?.[0] ?? "";
        break;
      }
    }
  }

  if (!date && /\b(semana que vem|proxima semana)\b/.test(q)) {
    date = startOfDay(now);
    date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));
    label = "semana que vem";
  }

  // Horário
  let hasTime = false;
  const hm =
    q.match(/\b(?:as|a|para as)?\s*(\d{1,2})(?:h|:)(\d{2})?\b/) ??
    q.match(/\b(\d{1,2})\s*horas?\b/);
  let hours: number | null = null;
  let minutes = 0;
  if (hm) {
    const h = Number(hm[1]);
    if (h >= 0 && h <= 23) {
      hours = h;
      minutes = hm[2] ? Number(hm[2]) : 0;
    }
  } else if (/\bde manha\b/.test(q)) hours = 9;
  else if (/\b(a tarde|de tarde)\b/.test(q)) hours = 14;
  else if (/\b(a noite|de noite)\b/.test(q)) hours = 19;

  if (!date && hours !== null) {
    date = startOfDay(now);
    if (hours < now.getHours()) date.setDate(date.getDate() + 1);
    label = "hoje";
  }
  if (!date) return null;
  if (hours !== null) {
    date.setHours(hours, minutes, 0, 0);
    hasTime = true;
  } else {
    date.setHours(9, 0, 0, 0);
  }
  return { date, label, hasTime };
}

export function formatDatePt(d: Date | string, withTime = false): string {
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return String(d);
  const base = date.toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
  return withTime
    ? `${base} às ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    : base;
}

/** Divide um texto em frases (para respostas extrativas precisas) */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?;])\s+(?=[A-ZÀ-Ú0-9"“(])|\s+\|\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

export function hasNumberOrMoney(text: string): boolean {
  return /(r\$|\$|€|\d)/i.test(text);
}

export function hasDateMention(text: string): boolean {
  const n = normalizeText(text);
  return (
    /\b\d{1,2}\/\d{1,2}\b/.test(n) ||
    /\b\d{4}-\d{2}-\d{2}\b/.test(n) ||
    new RegExp(`\\b(${MONTHS.join("|")})\\b`).test(n) ||
    /\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje)\b/.test(n)
  );
}
