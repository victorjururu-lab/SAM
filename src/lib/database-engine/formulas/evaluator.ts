/**
 * Motor de Fórmulas Relacionais do SAM (Parser & Avaliador AST Seguro sem eval()).
 * Suporta expressões matemáticas, lógicas, manipulação de strings, datas e prop("Coluna").
 */

import { formatLocalIsoDate } from "@/lib/utils/cn";

export type FormulaValue = string | number | boolean | Date | null;

type Token =
  | { type: "NUMBER"; value: number }
  | { type: "STRING"; value: string }
  | { type: "BOOLEAN"; value: boolean }
  | { type: "IDENT"; value: string }
  | { type: "OP"; value: string }
  | { type: "LPAREN" }
  | { type: "RPAREN" }
  | { type: "COMMA" }
  | { type: "EOF" };

function tokenizeFormula(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LPAREN" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "COMMA" });
      i++;
      continue;
    }

    // Operadores duplos e simples
    const two = input.slice(i, i + 2);
    if (["==", "!=", ">=", "<=", "&&", "||"].includes(two)) {
      tokens.push({ type: "OP", value: two });
      i += 2;
      continue;
    }
    if (["+", "-", "*", "/", "%", ">", "<", "!"].includes(ch)) {
      tokens.push({ type: "OP", value: ch });
      i++;
      continue;
    }

    // Strings entre aspas simples ou duplas
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = "";
      while (i < input.length && input[i] !== quote) {
        if (input[i] === "\\" && i + 1 < input.length) {
          i++;
          str += input[i];
        } else {
          str += input[i];
        }
        i++;
      }
      i++; // fecha aspas
      tokens.push({ type: "STRING", value: str });
      continue;
    }

    // Números
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(input[i + 1] || ""))) {
      let numStr = "";
      while (i < input.length && /[0-9.]/.test(input[i])) {
        numStr += input[i++];
      }
      tokens.push({ type: "NUMBER", value: parseFloat(numStr) || 0 });
      continue;
    }

    // Identificadores e booleanos
    if (/[a-zA-Z_À-ÿ]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[a-zA-Z0-9_À-ÿ]/.test(input[i])) {
        ident += input[i++];
      }
      if (ident === "true") {
        tokens.push({ type: "BOOLEAN", value: true });
      } else if (ident === "false") {
        tokens.push({ type: "BOOLEAN", value: false });
      } else {
        tokens.push({ type: "IDENT", value: ident });
      }
      continue;
    }

    i++;
  }

  tokens.push({ type: "EOF" });
  return tokens;
}

export interface FormulaContext {
  resolveProp: (propertyName: string) => FormulaValue;
}

class FormulaParser {
  private pos = 0;
  private depth = 0;
  private readonly maxDepth = 64;

  constructor(
    private tokens: Token[],
    private ctx: FormulaContext
  ) {}

  private enterDepth() {
    this.depth++;
    if (this.depth > this.maxDepth) {
      throw new Error("Expressão muito aninhada.");
    }
  }

  private leaveDepth() {
    this.depth--;
  }

  peek(): Token {
    return this.tokens[this.pos] ?? { type: "EOF" };
  }

  private consume(): Token {
    return this.tokens[this.pos++] ?? { type: "EOF" };
  }

  parseExpression(): FormulaValue {
    this.enterDepth();
    try {
      return this.parseOr();
    } finally {
      this.leaveDepth();
    }
  }

  private parseOr(): FormulaValue {
    let left = this.parseAnd();
    while (
      this.peek().type === "OP" &&
      (this.peek() as { type: "OP"; value: string }).value === "||"
    ) {
      this.consume();
      const right = this.parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  private parseAnd(): FormulaValue {
    let left = this.parseEquality();
    while (
      this.peek().type === "OP" &&
      (this.peek() as { type: "OP"; value: string }).value === "&&"
    ) {
      this.consume();
      const right = this.parseEquality();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  private parseEquality(): FormulaValue {
    let left = this.parseComparison();
    while (
      this.peek().type === "OP" &&
      ["==", "!="].includes((this.peek() as { type: "OP"; value: string }).value)
    ) {
      const op = (this.consume() as { type: "OP"; value: string }).value;
      const right = this.parseComparison();
      const eq = String(left ?? "") === String(right ?? "");
      left = op === "==" ? eq : !eq;
    }
    return left;
  }

  private parseComparison(): FormulaValue {
    let left = this.parseAdditive();
    while (
      this.peek().type === "OP" &&
      [">", ">=", "<", "<="].includes(
        (this.peek() as { type: "OP"; value: string }).value
      )
    ) {
      const op = (this.consume() as { type: "OP"; value: string }).value;
      const right = this.parseAdditive();
      const dateLike = (v: FormulaValue): number | null => {
        if (typeof v !== "string") return null;
        if (!/^\d{4}-\d{2}-\d{2}/.test(v.trim())) return null;
        const ms = new Date(
          /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? `${v.trim()}T00:00:00` : v.trim()
        ).getTime();
        return Number.isFinite(ms) ? ms : null;
      };
      const lDate = dateLike(left);
      const rDate = dateLike(right);
      const lNum = lDate !== null && rDate !== null ? lDate : this.toNumber(left);
      const rNum = lDate !== null && rDate !== null ? rDate : this.toNumber(right);
      if (op === ">") left = lNum > rNum;
      else if (op === ">=") left = lNum >= rNum;
      else if (op === "<") left = lNum < rNum;
      else left = lNum <= rNum;
    }
    return left;
  }

  private parseAdditive(): FormulaValue {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === "OP" &&
      ["+", "-"].includes((this.peek() as { type: "OP"; value: string }).value)
    ) {
      const op = (this.consume() as { type: "OP"; value: string }).value;
      const right = this.parseMultiplicative();
      if (
        op === "+" &&
        (typeof left === "string" || typeof right === "string")
      ) {
        left = `${left ?? ""}${right ?? ""}`;
      } else {
        left =
          op === "+"
            ? this.toNumber(left) + this.toNumber(right)
            : this.toNumber(left) - this.toNumber(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): FormulaValue {
    let left = this.parseUnary();
    while (
      this.peek().type === "OP" &&
      ["*", "/", "%"].includes(
        (this.peek() as { type: "OP"; value: string }).value
      )
    ) {
      const op = (this.consume() as { type: "OP"; value: string }).value;
      const right = this.parseUnary();
      const l = this.toNumber(left);
      const r = this.toNumber(right);
      if (op === "*") left = l * r;
      else if (op === "/") left = r === 0 ? 0 : l / r;
      else left = r === 0 ? 0 : l % r;
    }
    return left;
  }

  private parseUnary(): FormulaValue {
    const tok = this.peek();
    if (tok.type === "OP" && tok.value === "-") {
      this.consume();
      this.enterDepth();
      try {
        return -this.toNumber(this.parseUnary());
      } finally {
        this.leaveDepth();
      }
    }
    if (tok.type === "OP" && tok.value === "!") {
      this.consume();
      this.enterDepth();
      try {
        return !Boolean(this.parseUnary());
      } finally {
        this.leaveDepth();
      }
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FormulaValue {
    const tok = this.peek();

    if (tok.type === "NUMBER" || tok.type === "STRING" || tok.type === "BOOLEAN") {
      this.consume();
      return tok.value;
    }

    if (tok.type === "LPAREN") {
      this.consume();
      const val = this.parseExpression();
      if (this.peek().type === "RPAREN") this.consume();
      return val;
    }

    if (tok.type === "IDENT") {
      this.consume();
      const fnName = tok.value;
      if (this.peek().type === "LPAREN") {
        this.consume(); // (
        const args: FormulaValue[] = [];
        if (this.peek().type !== "RPAREN" && this.peek().type !== "EOF") {
          args.push(this.parseExpression());
          while (this.peek().type === "COMMA") {
            this.consume();
            args.push(this.parseExpression());
          }
        }
        if (this.peek().type === "RPAREN") this.consume();
        return this.invokeFunction(fnName, args);
      }
      return this.ctx.resolveProp(fnName);
    }

    this.consume();
    return null;
  }

  private toNumber(v: FormulaValue): number {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (v instanceof Date) return v.getTime();
    if (typeof v === "string") {
      const parsed = parseFloat(v);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  }

  private invokeFunction(name: string, args: FormulaValue[]): FormulaValue {
    const fn = name.toLowerCase();
    switch (fn) {
      case "prop":
        return this.ctx.resolveProp(String(args[0] ?? ""));
      case "if":
        return Boolean(args[0]) ? (args[1] ?? null) : (args[2] ?? null);
      case "and":
        return args.every((a) => Boolean(a));
      case "or":
        return args.some((a) => Boolean(a));
      case "not":
        return !Boolean(args[0]);
      case "empty": {
        const v = args[0];
        return v === null || v === undefined || String(v).trim() === "";
      }
      case "round": {
        const n = this.toNumber(args[0]);
        const dec =
          args[1] !== undefined
            ? Math.min(10, Math.max(0, Math.floor(this.toNumber(args[1]))))
            : 0;
        const factor = Math.pow(10, dec);
        const rounded = Math.round(n * factor) / factor;
        return Number.isFinite(rounded) ? rounded : 0;
      }
      case "ceil":
        return Math.ceil(this.toNumber(args[0]));
      case "floor":
        return Math.floor(this.toNumber(args[0]));
      case "abs":
        return Math.abs(this.toNumber(args[0]));
      case "sqrt":
        return Math.sqrt(Math.max(0, this.toNumber(args[0])));
      case "min":
        return args.length ? Math.min(...args.map((a) => this.toNumber(a))) : 0;
      case "max":
        return args.length ? Math.max(...args.map((a) => this.toNumber(a))) : 0;
      case "concat":
        return args.map((a) => String(a ?? "")).join("");
      case "lower":
        return String(args[0] ?? "").toLowerCase();
      case "upper":
        return String(args[0] ?? "").toUpperCase();
      case "length":
        return String(args[0] ?? "").length;
      case "contains":
        return String(args[0] ?? "")
          .toLowerCase()
          .includes(String(args[1] ?? "").toLowerCase());
      case "replace":
        return String(args[0] ?? "").replaceAll(
          String(args[1] ?? ""),
          String(args[2] ?? "")
        );
      case "format":
        return String(args[0] ?? "");
      case "now":
      case "today":
        return formatLocalIsoDate(new Date());
      case "datebetween": {
        const d1 = args[0] ? new Date(String(args[0])).getTime() : NaN;
        const d2 = args[1] ? new Date(String(args[1])).getTime() : NaN;
        if (Number.isNaN(d1) || Number.isNaN(d2)) return 0;
        const unit = String(args[2] ?? "days").toLowerCase();
        const diffMs = d1 - d2;
        if (unit.startsWith("hour")) return Math.round(diffMs / 3600000);
        if (unit.startsWith("month")) return Math.round(diffMs / (86400000 * 30));
        return Math.round(diffMs / 86400000);
      }
      default:
        return null;
    }
  }
}

export function evaluateSamFormula(
  expression: string,
  ctx: FormulaContext
): { value: FormulaValue; display: string; error?: string } {
  if (!expression || !expression.trim()) {
    return { value: null, display: "" };
  }
  try {
    const tokens = tokenizeFormula(expression);
    const parser = new FormulaParser(tokens, ctx);
    const value = parser.parseExpression();
    if (parser.peek().type !== "EOF") {
      return { value: null, display: "#ERRO", error: "Expressão inválida" };
    }
    if (value === null || value === undefined) {
      return { value: null, display: "" };
    }
    if (typeof value === "boolean") {
      return { value, display: value ? "Verdadeiro" : "Falso" };
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return { value: 0, display: "0" };
      }
      const formatted = Number.isInteger(value)
        ? String(value)
        : Number(value.toFixed(2)).toString();
      return { value, display: formatted };
    }
    if (value instanceof Date) {
      if (!Number.isFinite(value.getTime())) {
        return { value: null, display: "#DATA" };
      }
      return { value, display: formatLocalIsoDate(value) };
    }
    return { value, display: String(value) };
  } catch (err) {
    return {
      value: null,
      display: "#ERRO",
      error: err instanceof Error ? err.message : "Expressão inválida",
    };
  }
}
