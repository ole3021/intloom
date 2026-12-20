const icons = {
  source: "M7 6 1 12l6 6M17 6l6 6-6 6M14 3l-4 18",
  layers: "M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  folder: "M2 5h7l3 3h10v12H2zM2 11h20",
  box: "M2 7 12 2l10 5v11l-10 5-10-5zM2 7l10 5 10-5M12 12v11M7 4.5l10 5V14",
  terminal: "M3 5h18v15H3zM7 9l3 3-3 3M13 15h4",
  chip: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  process: "M3 3h7v7H3zM14 14h7v7h-7zM6 10v8h5M13 6h5v5",
  model: "M3 7h18v13H3zM12 7V3M9 3h6M8 11v3m8-3v3M9 17h6M1 12v4m22-4v4",
  records:
    "M3 6a9 4 0 1 0 18 0A9 4 0 1 0 3 6v12a9 4 0 1 0 18 0V6M3 12a9 4 0 1 0 18 0",
  file: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h6",
  check: "M4 12l5 5L20 6",
  clock: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v6l3 2",
  report: "M3 4h18v13H11l-6 5v-5H3zM7 9h10M7 13h6",
  eye: "M1 12Q12-4 23 12 12 28 1 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  retry: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
};

type Icon = keyof typeof icons;
type TextStyle = "body" | "label" | "sub" | "mono" | "key" | "focus";

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function text(
  x: number,
  y: number,
  value: string,
  style: TextStyle = "body",
  anchor: "start" | "middle" | "end" = "start",
) {
  return `<text x="${x}" y="${y}" class="${style}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

export function icon(name: Icon, x: number, y: number, active = false) {
  return `<path d="${icons[name]}" transform="translate(${x - 12} ${y - 12})" fill="none" stroke="${active ? "#1ed63b" : "#e1e7e2"}" stroke-width="1.7"/>`;
}

export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  active = false,
) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${active ? "highlight" : "panel"}"/>`;
}

export function node(
  x: number,
  y: number,
  width: number,
  title: string,
  detail: string,
  symbol?: Icon,
  active = false,
) {
  return `<g class="node">
${rect(x, y, width, 72, active)}
${symbol ? icon(symbol, x + 24, y + 24, active) : ""}
${text(x + (symbol ? 44 : 14), y + 30, title, active ? "focus" : "label")}
${text(x + 14, y + 56, detail, "sub")}
</g>`;
}

export function path(
  d: string,
  style: "arrow" | "pass" | "optional" | "wire" | "guide" = "arrow",
) {
  return `<path class="${style}" d="${d}" fill="none"/>`;
}

export function point(
  x: number,
  y: number,
  shape: "step" | "decision" | "end" = "step",
) {
  if (shape === "decision")
    return `<path d="M${x} ${y - 12}l12 12-12 12-12-12Z" fill="#111311" stroke="#e1e7e2" stroke-width="2"/>`;
  if (shape === "end")
    return `<circle cx="${x}" cy="${y}" r="13" class="highlight"/>${icon("check", x, y, true)}`;
  return `<circle cx="${x}" cy="${y}" r="7" fill="#111311" stroke="#b9c1bb" stroke-width="2"/>`;
}

export function drawing(lang: "en" | "zh", compact: boolean) {
  const width = compact ? 336 : 720;
  return {
    compact,
    t: (en: string, zh: string) => (lang === "zh" ? zh : en),
    svg(
      height: number,
      title: string,
      description: string,
      ...elements: string[]
    ) {
      const source = `<svg xmlns="http://www.w3.org/2000/svg" lang="${lang}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title" aria-describedby="desc" stroke-linecap="round" stroke-linejoin="round">
<title id="title">${escapeXml(title)}</title>
<desc id="desc">${escapeXml(description)}</desc>
<style>
  text { font: ${compact ? 16 : 17}px "Helvetica Neue", Arial, "PingFang SC", sans-serif; fill: #ededed }
  .label, .focus { font-size: ${compact ? 17 : 18}px; font-weight: 500 }
  .sub { font-size: 16px; fill: #bdc7bf }
  .mono, .key { font: 16px ui-monospace, Menlo, Consolas, monospace; fill: #bdc7bf }
  .key, .focus { fill: #1ed63b }
  .panel { fill: #1a1e1b; stroke: #616e64 }
  .highlight { fill: #142b19; stroke: #1ed63b; stroke-width: 1.5 }
  .arrow, .wire, .optional { stroke: #9ca79f; stroke-width: 1.7 }
  .arrow, .optional { marker-end: url(#tip) }
  .pass { stroke: #1ed63b; stroke-width: 2; marker-end: url(#success) }
  .guide { stroke: #67746a; stroke-width: 1.4 }
  .guide, .optional { stroke-dasharray: 4 5 }
</style>
<defs>
  <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="0.85" fill="#323a34"/></pattern>
  <marker id="tip" viewBox="0 0 12 12" markerWidth="12" markerHeight="12" refX="10" refY="6" markerUnits="userSpaceOnUse" orient="auto"><path d="M3 1 10 6 3 11" stroke="#9ca79f" stroke-width="1.8" fill="none"/></marker>
  <marker id="success" viewBox="0 0 12 12" markerWidth="12" markerHeight="12" refX="10" refY="6" markerUnits="userSpaceOnUse" orient="auto"><path d="M3 1 10 6 3 11" stroke="#1ed63b" stroke-width="2" fill="none"/></marker>
</defs>
<rect width="100%" height="100%" fill="#111311"/>
<rect width="100%" height="100%" fill="url(#dots)"/>
${elements.join("\n")}
</svg>
`;
      return {
        width,
        height,
        source,
        alt: escapeXml(description).replaceAll('"', "&quot;"),
      };
    },
  };
}

export type Drawing = ReturnType<typeof drawing>;
