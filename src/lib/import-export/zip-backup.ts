import type { SamWorkspaceSnapshot } from "@/types/workspace";
import { exportPageToMarkdown } from "@/lib/import-export/converters";

// ============================================================================
// GERADOR E LEITOR PURO DE ARQUIVOS .ZIP (ZERO DEPENDÊNCIAS EXTERNAS)
// Usa método Store (0) + CRC32 IEEE 802.3 + UTF-8 (flag 0x0800), 100% compatível
// com Windows, macOS, Android, iOS e Linux.
// ============================================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipFileEntry {
  path: string;
  data: Uint8Array;
}

export function createZipArchive(entries: ZipFileEntry[]): Blob {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.path.replace(/^\/+/, ""));
    const data = entry.data;
    const crc = crc32(data);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }

  return new Blob([out], { type: "application/zip" });
}

const MAX_ENTRY_UNCOMPRESSED_BYTES = 128 * 1024 * 1024; // 128 MB por arquivo (anti zip-bomb)
const MAX_TOTAL_UNCOMPRESSED_BYTES = 512 * 1024 * 1024; // 512 MB no total

async function inflateDeflateWithLimit(
  rawSlice: Uint8Array,
  maxBytes: number
): Promise<Uint8Array | null> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const writePromise = writer
    .write(new Uint8Array(rawSlice))
    .then(() => writer.close())
    .catch(() => {
      // Silencia rejeição se o stream abortar por entrada corrompida ou limite excedido
    });

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        await writer.abort().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    await writePromise;
  } catch {
    await reader.cancel().catch(() => {});
    await writer.abort().catch(() => {});
    await writePromise;
    return null;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Lê arquivos armazenados (método Store ou Deflate via DecompressionStream) de um .zip */
export async function readZipEntries(
  buffer: ArrayBuffer
): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder("utf-8");
  const result = new Map<string, Uint8Array>();
  let totalInflated = 0;

  // Localiza EOCD (End of Central Directory)
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error("Arquivo ZIP inválido ou corrompido.");
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const centralOffset = view.getUint32(eocdPos + 16, true);
  let pos = centralOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    if (pos + 46 + nameLen > bytes.length) {
      break;
    }
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue;
    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      continue;
    }
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart < 0 || dataStart + compSize > bytes.length) {
      continue;
    }
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      if (
        rawSlice.byteLength > MAX_ENTRY_UNCOMPRESSED_BYTES ||
        totalInflated + rawSlice.byteLength > MAX_TOTAL_UNCOMPRESSED_BYTES
      ) {
        throw new Error("Arquivo ZIP excede o limite de segurança de descompressão.");
      }
      totalInflated += rawSlice.byteLength;
      result.set(name, rawSlice);
    } else if (method === 8 && typeof DecompressionStream !== "undefined") {
      if (uncompSize > MAX_ENTRY_UNCOMPRESSED_BYTES) {
        throw new Error("Arquivo dentro do ZIP excede o limite de segurança (128 MB).");
      }
      const remainingTotal = MAX_TOTAL_UNCOMPRESSED_BYTES - totalInflated;
      if (remainingTotal <= 0) {
        throw new Error("Arquivo ZIP excede o limite de segurança de descompressão.");
      }
      const entryLimit = Math.min(MAX_ENTRY_UNCOMPRESSED_BYTES, remainingTotal);
      const inflated = await inflateDeflateWithLimit(rawSlice, entryLimit);
      if (!inflated) {
        throw new Error(`Falha ao descomprimir o arquivo "${name}" dentro do ZIP.`);
      }
      totalInflated += inflated.byteLength;
      result.set(name, inflated);
    }
  }

  return result;
}

function safeFileName(raw: string): string {
  return (
    raw
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 72) || "Sem-titulo"
  );
}

/** Gera um backup completo .zip do cofre (Markdown legível + sam-backup.json fiel) */
export function buildVaultBackupZip(snapshot: SamWorkspaceSnapshot): Blob {
  const enc = new TextEncoder();
  const entries: ZipFileEntry[] = [];

  // 1. JSON estruturado completo (sem vetores numéricos pesados de RAG)
  const cleanSnap: SamWorkspaceSnapshot = {
    ...snapshot,
    ragChunks: (snapshot.ragChunks ?? []).map((c) => ({ ...c, embedding: [] })),
  };
  entries.push({
    path: "sam-backup.json",
    data: enc.encode(JSON.stringify(cleanSnap, null, 2)),
  });

  // 2. Pasta notas/ com todas as anotações em Markdown puro respeitando hierarquia de pastas
  const pageById = new Map(snapshot.pages.map((p) => [p.id, p]));
  const getFolderPath = (parentId: string | null): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = parentId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const p = pageById.get(cur);
      if (!p) break;
      parts.unshift(safeFileName(p.title || "Pasta"));
      cur = p.parentPageId;
    }
    return parts.join("/");
  };

  const usedPaths = new Set<string>();
  const activeNotes = snapshot.pages.filter(
    (p) => !p.isInTrash && p.kind !== "FOLDER"
  );
  for (const note of activeNotes) {
    const folder = getFolderPath(note.parentPageId);
    const baseName = safeFileName(note.title || "Nota");
    let fullPath = folder ? `notas/${folder}/${baseName}.md` : `notas/${baseName}.md`;
    let suffix = 2;
    while (usedPaths.has(fullPath.toLowerCase())) {
      fullPath = folder
        ? `notas/${folder}/${baseName}-${suffix}.md`
        : `notas/${baseName}-${suffix}.md`;
      suffix++;
    }
    usedPaths.add(fullPath.toLowerCase());
    const md = exportPageToMarkdown(note, snapshot.blocks);
    entries.push({
      path: fullPath,
      data: enc.encode(md),
    });
  }

  // 3. Quadros Canvas individuais em JSON legível (com deduplicação de nomes)
  const usedCanvasPaths = new Set<string>();
  for (const [canvasId, board] of Object.entries(snapshot.canvases ?? {})) {
    const canvasPage = pageById.get(canvasId);
    const baseTitle = safeFileName(canvasPage?.title || canvasId);
    let cPath = `quadros/${baseTitle}.canvas`;
    let cSuffix = 2;
    while (usedCanvasPaths.has(cPath.toLowerCase())) {
      cPath = `quadros/${baseTitle}-${cSuffix}.canvas`;
      cSuffix++;
    }
    usedCanvasPaths.add(cPath.toLowerCase());
    entries.push({
      path: cPath,
      data: enc.encode(JSON.stringify(board, null, 2)),
    });
  }

  // 4. LEIA-ME informativo
  const readme = [
    `SAM — Backup Completo do Cofre "${snapshot.workspace?.name || "Meu Cofre"}"`,
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
    `Total de notas: ${activeNotes.length}`,
    `Total de quadros Canvas: ${Object.keys(snapshot.canvases ?? {}).length}`,
    "",
    "Como restaurar:",
    "1. Abra o SAM -> Gerenciador de Cofres.",
    "2. Clique em 'Restaurar Backup (.zip / .json)' e selecione este arquivo.",
    "",
    "Suas notas também estão salvas em formato aberto Markdown (.md) dentro da pasta /notas.",
  ].join("\n");
  entries.push({ path: "LEIA-ME.txt", data: enc.encode(readme) });

  return createZipArchive(entries);
}

/** Lê um backup .zip ou .json e retorna o snapshot pronto para restauração */
export async function parseVaultBackupFile(
  file: File
): Promise<{ snapshot: SamWorkspaceSnapshot; vaultName: string }> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".json")) {
    const text = await file.text();
    const parsed = JSON.parse(text) as SamWorkspaceSnapshot;
    if (!parsed || !parsed.workspace || !Array.isArray(parsed.pages)) {
      throw new Error("Arquivo JSON não é um backup válido do SAM.");
    }
    return {
      snapshot: parsed,
      vaultName: parsed.workspace.name || file.name.replace(/\.json$/i, ""),
    };
  }

  if (lower.endsWith(".zip")) {
    const buf = await file.arrayBuffer();
    const entries = await readZipEntries(buf);
    const jsonBytes =
      entries.get("sam-backup.json") ??
      Array.from(entries.entries()).find(([k]) =>
        k.toLowerCase().endsWith("sam-backup.json")
      )?.[1];
    if (!jsonBytes) {
      throw new Error(
        "Este arquivo .zip não contém 'sam-backup.json'. Para importar arquivos .md soltos, use 'Importar Markdown / CSV'."
      );
    }
    const text = new TextDecoder("utf-8").decode(jsonBytes);
    const parsed = JSON.parse(text) as SamWorkspaceSnapshot;
    if (!parsed || !parsed.workspace || !Array.isArray(parsed.pages)) {
      throw new Error("O 'sam-backup.json' dentro do ZIP está inválido.");
    }
    return {
      snapshot: parsed,
      vaultName: parsed.workspace.name || file.name.replace(/\.zip$/i, ""),
    };
  }

  throw new Error("Formato não suportado. Selecione um arquivo .zip ou .json.");
}
