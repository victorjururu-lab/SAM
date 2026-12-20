import type { PropertyType, SamCellValue } from "@/types/workspace";

export interface ParsedCsvForDatabase {
  columns: Array<{ name: string; type: PropertyType; options?: string[] }>;
  rows: Array<{ title: string; cells: Record<number, SamCellValue> }>;
}

/** Detecta automaticamente se o CSV usa vírgula ou ponto-e-vírgula (comum no Excel PT-BR) */
function detectDelimiter(headerLine: string): "," | ";" {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (const ch of headerLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
    }
  }
  return semis > commas ? ";" : ",";
}

/** Faz parse completo de CSV respeitando aspas duplas e quebras de linha dentro de células */
export function parseCsvMatrix(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, "").trim();
  if (!cleaned) return [];
  const firstNewline = cleaned.indexOf("\n");
  const firstLine = firstNewline >= 0 ? cleaned.slice(0, firstNewline) : cleaned;
  const delim = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.length > 0));
}

function parseBooleanLoose(v: string): boolean | null {
  const low = v.trim().toLowerCase();
  if (["true", "sim", "yes", "1", "ok", "✓", "x"].includes(low)) return true;
  if (["false", "nao", "não", "no", "0", ""].includes(low)) return false;
  return null;
}

function parseNumberLoose(v: string): number | null {
  let cleaned = v.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  let sign = "";
  if (cleaned.startsWith("-") || cleaned.startsWith("+")) {
    sign = cleaned[0];
    cleaned = cleaned.slice(1);
  }
  cleaned = cleaned.replace(/^(?:R\$|\$|€)/i, "");
  if (!sign && (cleaned.startsWith("-") || cleaned.startsWith("+"))) {
    sign = cleaned[0];
    cleaned = cleaned.slice(1);
  }
  if (!cleaned) return null;
  // Suporta formato PT-BR (1.234,56 / -42,50) e EN (1234.56 / -42.50)
  const normalized =
    /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : /^\d+,\d+$/.test(cleaned)
        ? cleaned.replace(",", ".")
        : cleaned;
  const n = Number(`${sign}${normalized}`);
  return Number.isFinite(n) ? n : null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function parseIsoDateLoose(v: string): string | null {
  const t = v.trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return isValidCalendarDate(y, m, d) ? t : null;
  }
  const br = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) {
    const d = Number(br[1]);
    const m = Number(br[2]);
    const y = Number(br[3]);
    return isValidCalendarDate(y, m, d) ? `${br[3]}-${br[2]}-${br[1]}` : null;
  }
  return null;
}

export function parseCsvForDatabase(raw: string): ParsedCsvForDatabase {
  const matrix = parseCsvMatrix(raw);
  if (matrix.length === 0) {
    return { columns: [], rows: [] };
  }

  const headers = matrix[0].map((h, i) => h || `Coluna ${i + 1}`);
  const dataRows = matrix.slice(1);
  const colCount = headers.length;

  const columns: ParsedCsvForDatabase["columns"] = headers.map((name, colIdx) => {
    if (colIdx === 0) return { name, type: "TITLE" };

    const nonEmpty = dataRows
      .map((r) => (r[colIdx] ?? "").trim())
      .filter(Boolean);

    if (nonEmpty.length === 0) return { name, type: "TEXT" };

    const allBool = nonEmpty.every((v) =>
      ["true", "false", "sim", "nao", "não", "yes", "no"].includes(v.toLowerCase())
    );
    if (allBool) return { name, type: "CHECKBOX" };

    const allDate = nonEmpty.every((v) => parseIsoDateLoose(v) !== null);
    if (allDate) return { name, type: "DATE" };

    const allNum = nonEmpty.every((v) => parseNumberLoose(v) !== null);
    if (allNum) return { name, type: "NUMBER" };

    const allUrl = nonEmpty.every((v) => /^https?:\/\//i.test(v));
    if (allUrl) return { name, type: "URL" };

    const allEmail = nonEmpty.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
    if (allEmail) return { name, type: "EMAIL" };

    // Se houver repetição categórica (até 12 valores distintos e pelo menos 2 linhas), vira SELECT
    const unique = Array.from(new Set(nonEmpty));
    if (
      nonEmpty.length >= 3 &&
      unique.length >= 2 &&
      unique.length <= 12 &&
      unique.length <= Math.ceil(nonEmpty.length * 0.65) &&
      unique.every((u) => u.length <= 40)
    ) {
      return { name, type: "SELECT", options: unique };
    }

    return { name, type: "TEXT" };
  });

  const rows: ParsedCsvForDatabase["rows"] = dataRows.map((r) => {
    const title = (r[0] ?? "").trim() || "Item";
    const cells: Record<number, SamCellValue> = {};
    for (let c = 1; c < colCount; c++) {
      const val = (r[c] ?? "").trim();
      if (!val) continue;
      const col = columns[c];
      if (col.type === "NUMBER") {
        const n = parseNumberLoose(val);
        if (n !== null) cells[c] = { number: n };
      } else if (col.type === "CHECKBOX") {
        cells[c] = { boolean: parseBooleanLoose(val) ?? false };
      } else if (col.type === "DATE") {
        const iso = parseIsoDateLoose(val);
        if (iso) cells[c] = { dateStart: iso };
      } else {
        cells[c] = { text: val };
      }
    }
    return { title, cells };
  });

  return { columns, rows };
}
