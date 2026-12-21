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
    if (i > 24) {
      return res + ALPHABET[Math.floor(ALPHABET.length / 2)];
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
