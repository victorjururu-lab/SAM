/**
 * Utilitário de ordenação lexicográfica fracionária para reordenação O(1)
 * em árvores infinitas, blocos, colunas e cartões Kanban (@dnd-kit).
 */
export function compareSortOrder(a?: string | null, b?: string | null): number {
  const sa = a ?? "";
  const sb = b ?? "";
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

export function rankBetween(prev?: string | null, next?: string | null): string {
  const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const a = prev || "";
  const b = next || "";

  let i = 0;
  let res = "";
  const midChar = ALPHABET[Math.floor(ALPHABET.length / 2)];
  while (true) {
    const rawA = i < a.length ? ALPHABET.indexOf(a[i]) : 0;
    const rawB = i < b.length && b !== "" ? ALPHABET.indexOf(b[i]) : ALPHABET.length;
    const charA = rawA < 0 ? 0 : rawA;
    const charB = rawB < 0 ? ALPHABET.length : rawB;

    if (charB - charA > 1) {
      const mid = Math.floor((charA + charB) / 2);
      return res + ALPHABET[mid];
    }

    res += ALPHABET[Math.max(0, charA)];
    i++;
    if (i > 128) {
      // Fallback seguro: garante unicidade quando a/b colidem após 128 níveis
      // (ex.: inserções extremas antes do menor dígito "0").
      const candidate = res + midChar;
      if (b && candidate >= b && a < b) {
        return a + midChar;
      }
      return candidate;
    }
  }
}

export function rankSequence(count: number): string[] {
  const result: string[] = [];
  let prev: string | null = null;
  for (let i = 0; i < count; i++) {
    const next = rankBetween(prev, null);
    result.push(next);
    prev = next;
  }
  return result;
}
