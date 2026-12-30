import type {
  CanvasAnchorSide,
  CanvasColorKey,
  SamCanvasBoardData,
  SamCanvasNode,
} from "@/types/workspace";

const EXPORT_PALETTE_LIGHT: Record<
  CanvasColorKey,
  { bg: string; headerBg: string; border: string; stroke: string; groupBg: string }
> = {
  default: { bg: "#FFFDF9", headerBg: "#F2EAE0", border: "#CFC2B2", stroke: "#7A736D", groupBg: "rgba(242,234,224,0.45)" },
  rose: { bg: "#FFF7F7", headerBg: "#FEE2E2", border: "#E11D48", stroke: "#E11D48", groupBg: "rgba(244,63,94,0.08)" },
  amber: { bg: "#FFFBEB", headerBg: "#FEF3C7", border: "#D97706", stroke: "#D97706", groupBg: "rgba(245,158,11,0.09)" },
  emerald: { bg: "#ECFDF5", headerBg: "#D1FAE5", border: "#059669", stroke: "#059669", groupBg: "rgba(16,185,129,0.08)" },
  cobalt: { bg: "#EFF6FF", headerBg: "#DBEAFE", border: "#2563EB", stroke: "#2563EB", groupBg: "rgba(59,130,246,0.08)" },
  violet: { bg: "#F5F3FF", headerBg: "#EDE9FE", border: "#7C3AED", stroke: "#7C3AED", groupBg: "rgba(139,92,246,0.08)" },
  teal: { bg: "#F0FDFA", headerBg: "#CCFBF1", border: "#0D9488", stroke: "#0D9488", groupBg: "rgba(20,184,166,0.08)" },
};

const EXPORT_PALETTE_DARK: Record<
  CanvasColorKey,
  { bg: string; headerBg: string; border: string; stroke: string; groupBg: string }
> = {
  default: { bg: "#1E1B18", headerBg: "#292420", border: "#443C36", stroke: "#9C948D", groupBg: "rgba(41,36,32,0.45)" },
  rose: { bg: "#27171A", headerBg: "#3C1D22", border: "#FB7185", stroke: "#FB7185", groupBg: "rgba(244,63,94,0.10)" },
  amber: { bg: "#262015", headerBg: "#3B2F18", border: "#FBBF24", stroke: "#FBBF24", groupBg: "rgba(245,158,11,0.10)" },
  emerald: { bg: "#14241E", headerBg: "#1A382D", border: "#34D399", stroke: "#34D399", groupBg: "rgba(16,185,129,0.10)" },
  cobalt: { bg: "#151E2E", headerBg: "#1D2D48", border: "#60A5FA", stroke: "#60A5FA", groupBg: "rgba(59,130,246,0.10)" },
  violet: { bg: "#1E192D", headerBg: "#2D2347", border: "#A78BFA", stroke: "#A78BFA", groupBg: "rgba(139,92,246,0.10)" },
  teal: { bg: "#132322", headerBg: "#1A3634", border: "#2DD4BF", stroke: "#2DD4BF", groupBg: "rgba(20,184,166,0.10)" },
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getAnchor(node: SamCanvasNode, side: CanvasAnchorSide = "right") {
  if (side === "left") return { x: node.x, y: node.y + node.height / 2 };
  if (side === "top") return { x: node.x + node.width / 2, y: node.y };
  if (side === "bottom") return { x: node.x + node.width / 2, y: node.y + node.height };
  return { x: node.x + node.width, y: node.y + node.height / 2 };
}

function autoSides(from: SamCanvasNode, to: SamCanvasNode): [CanvasAnchorSide, CanvasAnchorSide] {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? ["right", "left"] : ["left", "right"];
  }
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}

function wrapTextLines(raw: string, maxCharsPerLine: number): string[] {
  const out: string[] = [];
  for (const para of raw.split(/\r?\n/)) {
    const clean = para
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/_([^_]+)_/g, "$1");
    if (!clean.trim()) {
      out.push("");
      continue;
    }
    const words = clean.split(/\s+/);
    let line = "";
    for (const w of words) {
      if (w.length > maxCharsPerLine) {
        if (line) {
          out.push(line);
          line = "";
        }
        for (let i = 0; i < w.length; i += maxCharsPerLine) {
          out.push(w.slice(i, i + maxCharsPerLine));
        }
        continue;
      }
      const candidate = line ? `${line} ${w}` : w;
      if (candidate.length > maxCharsPerLine && line) {
        out.push(line);
        line = w;
      } else {
        line = candidate;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export function buildCanvasSvgString(params: {
  title: string;
  board: SamCanvasBoardData;
  isDark?: boolean;
}): string {
  const { title, board, isDark = false } = params;
  const palette = isDark ? EXPORT_PALETTE_DARK : EXPORT_PALETTE_LIGHT;
  const bg = isDark ? "#141312" : "#FAF5ED";
  const textPrimary = isDark ? "#F3EFEA" : "#1D1917";
  const textMuted = isDark ? "#A39B93" : "#6F665E";

  const nodes = board.nodes ?? [];
  const edges = board.edges ?? [];

  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240">
      <rect width="640" height="240" fill="${bg}" />
      <text x="320" y="110" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="700" fill="${textPrimary}">${escapeXml(title || "Quadro Canvas")}</text>
      <text x="320" y="142" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" fill="${textMuted}">Quadro vazio</text>
    </svg>`;
  }

  const hasGroupAbove = nodes.some((n) => n.type === "GROUP_CARD" && n.title?.trim());
  const pad = 64;
  const minX = Math.min(...nodes.map((n) => n.x)) - pad;
  const minY = Math.min(...nodes.map((n) => n.y)) - pad - (hasGroupAbove ? 42 : 24);
  const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + pad;
  const maxY = Math.max(...nodes.map((n) => n.y + n.height)) + pad;
  const width = Math.max(400, Math.round(maxX - minX));
  const height = Math.max(260, Math.round(maxY - minY));

  const sortedNodes = [...nodes].sort((a, b) => {
    const ag = a.type === "GROUP_CARD" ? 0 : 1;
    const bg2 = b.type === "GROUP_CARD" ? 0 : 1;
    if (ag !== bg2) return ag - bg2;
    return (a.zIndex ?? 0) - (b.zIndex ?? 0);
  });

  const defs = Object.entries(palette)
    .map(
      ([ck, cfg]) =>
        `<marker id="arrow-${ck}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${cfg.stroke}" /></marker>`
    )
    .join("");

  const edgeSvg = edges
    .map((e) => {
      const from = nodes.find((n) => n.id === e.fromNodeId);
      const to = nodes.find((n) => n.id === e.toNodeId);
      if (!from || !to) return "";
      const [autoF, autoT] = autoSides(from, to);
      const fSide = e.fromSide ?? autoF;
      const tSide = e.toSide ?? autoT;
      const a = getAnchor(from, fSide);
      const b = getAnchor(to, tSide);
      const dist = Math.max(40, Math.min(180, Math.hypot(b.x - a.x, b.y - a.y) * 0.45));
      const cp1 = {
        x: a.x + (fSide === "right" ? dist : fSide === "left" ? -dist : 0),
        y: a.y + (fSide === "bottom" ? dist : fSide === "top" ? -dist : 0),
      };
      const cp2 = {
        x: b.x + (tSide === "right" ? dist : tSide === "left" ? -dist : 0),
        y: b.y + (tSide === "bottom" ? dist : tSide === "top" ? -dist : 0),
      };
      const pCfg = palette[e.color] ?? palette.default;
      const d = `M ${a.x} ${a.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${b.x} ${b.y}`;
      const rawEdgeLabel = e.label?.trim().slice(0, 28) ?? "";
      const pillW = Math.max(44, Math.round(rawEdgeLabel.length * 6.8 + 18));
      const label = rawEdgeLabel
        ? `<g transform="translate(${(a.x + b.x) / 2}, ${(a.y + b.y) / 2})">
             <rect x="${-pillW / 2}" y="-11" width="${pillW}" height="22" rx="11" fill="${bg}" stroke="${pCfg.border}" stroke-width="1"/>
             <text text-anchor="middle" y="4" font-family="system-ui, sans-serif" font-size="11" fill="${textMuted}">${escapeXml(rawEdgeLabel)}</text>
           </g>`
        : "";
      return `<path d="${d}" fill="none" stroke="${pCfg.stroke}" stroke-width="2" marker-end="url(#arrow-${e.color in palette ? e.color : "default"})" />${label}`;
    })
    .join("");

  const nodesSvg = sortedNodes
    .map((n) => {
      const c = palette[n.color] ?? palette.default;
      if (n.type === "GROUP_CARD") {
        const gTitle = n.title?.trim()
          ? `<text x="${n.x + 8}" y="${n.y - 8}" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="${textMuted}">${escapeXml(n.title.trim())}</text>`
          : "";
        return `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="14" fill="${c.groupBg}" stroke="${c.border}" stroke-width="1.5" stroke-dasharray="6 4"/>${gTitle}`;
      }

      const showHeader =
        n.type === "TEXT_CARD"
          ? n.hasHeader !== undefined
            ? n.hasHeader
            : Boolean(n.title && n.title.trim())
          : true;
      const headerH = showHeader ? 30 : 0;
      const headerSvg = showHeader
        ? `<path d="M ${n.x} ${n.y + 10} Q ${n.x} ${n.y} ${n.x + 10} ${n.y} L ${n.x + n.width - 10} ${n.y} Q ${n.x + n.width} ${n.y} ${n.x + n.width} ${n.y + 10} L ${n.x + n.width} ${n.y + headerH} L ${n.x} ${n.y + headerH} Z" fill="${c.headerBg}" />
           <text x="${n.x + 10}" y="${n.y + 20}" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="${textPrimary}">${escapeXml((n.title ?? (n.type === "WEBSITE_CARD" ? "Site" : n.type === "PDF_CARD" ? "PDF" : n.type === "IMAGE_CARD" ? "Imagem" : "")).slice(0, 40))}</text>`
        : "";

      const fs = n.fontSize ?? 13;
      const approxCharW = fs * 0.56;
      const maxChars = Math.max(10, Math.floor((n.width - 20) / approxCharW));
      const bodyRaw =
        n.type === "WEBSITE_CARD"
          ? n.url || ""
          : n.type === "IMAGE_CARD"
            ? "[Imagem]"
            : n.type === "PDF_CARD"
              ? "[PDF anexo]"
              : n.text || "";
      const lineH = Math.round(fs * 1.48);
      const maxLines = Math.max(1, Math.floor((n.height - headerH - 14) / lineH));
      const lines = wrapTextLines(bodyRaw, maxChars).slice(0, maxLines);
      const textSvg = lines
        .map(
          (ln, idx) =>
            `<text x="${n.x + 10}" y="${n.y + headerH + 10 + fs + idx * lineH}" font-family="system-ui, sans-serif" font-size="${fs}" fill="${textPrimary}">${escapeXml(ln)}</text>`
        )
        .join("");

      const clipId = `clip-${escapeXml(n.id).replace(/[^a-zA-Z0-9_-]/g, "")}`;
      return `<g>
        <clipPath id="${clipId}"><rect x="${n.x + 1}" y="${n.y + 1}" width="${Math.max(1, n.width - 2)}" height="${Math.max(1, n.height - 2)}" rx="9" /></clipPath>
        <rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="${c.bg}" stroke="${c.border}" stroke-width="1.5" />
        <g clip-path="url(#${clipId})">${headerSvg}${textSvg}</g>
      </g>`;
    })
    .join("");

  const titleSvg = `<text x="${minX + 20}" y="${minY + 30}" font-family="Georgia, serif" font-size="18" font-weight="700" fill="${textPrimary}">${escapeXml(title || "Quadro Canvas")}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">
    <defs>${defs}</defs>
    <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${bg}" />
    ${titleSvg}
    ${nodesSvg}
    ${edgeSvg}
  </svg>`;
}

export function downloadCanvasAsSvg(params: {
  title: string;
  board: SamCanvasBoardData;
  isDark?: boolean;
}) {
  const svg = buildCanvasSvgString(params);
  const safeName = (params.title || "canvas")
    .toLowerCase()
    .replace(/[^a-z0-9À-ÿ]+/gi, "-")
    .replace(/^-|-$/g, "");
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeName || "canvas"}.svg`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadCanvasAsPng(params: {
  title: string;
  board: SamCanvasBoardData;
  isDark?: boolean;
}): Promise<void> {
  const svg = buildCanvasSvgString(params);
  const matchW = svg.match(/width="(\d+)"/);
  const matchH = svg.match(/height="(\d+)"/);
  const width = matchW ? Number(matchW[1]) : 1200;
  const height = matchH ? Number(matchH[1]) : 800;
  const scale = Math.min(2, Math.max(1, 2400 / Math.max(width, height)));

  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D indisponível");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao gerar PNG"))), "image/png");
    });
    const safeName = (params.title || "canvas")
      .toLowerCase()
      .replace(/[^a-z0-9À-ÿ]+/gi, "-")
      .replace(/^-|-$/g, "");
    const dlUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = `${safeName || "canvas"}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}
