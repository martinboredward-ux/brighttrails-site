/** Markdown for custom front and back matter pages (map notes, laws, glossary, island profiles, tables). Used by the print HTML, Word and Kindle exports so all three agree. Narrative chapters do not use this. */
export type MdBlock =
  | { t: "h"; level: number; text: string; pb?: boolean }
  | { t: "pagebreak" }
  | { t: "p"; text: string }
  | { t: "gl"; term: string; def: string }
  | { t: "list"; ordered: boolean; items: string[] }
  | { t: "table"; head: string[]; rows: string[][]; align: ("l" | "c" | "r")[] }
  | { t: "rule" };

const escH = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const isRule = (l: string) => /^((\*|-|_)\s*){3,}$/.test(l);
const isSepRow = (l: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes("-") && (l.includes("|") || /^:?-{3,}:?$/.test(l) === false);
const splitRow = (l: string): string[] => {
  let s = l.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
};
const GL = /^\*\*(.{1,80}?)\*\*\s*[:—–-]?\s*(\S.*)$/;
const GL_PIPE = /^([^|*#]{1,60}?)\s+\|\s+(\S[^|]*)$/;

export type BreakOn = "h1" | "h2" | "h3" | "h4";
export const breakLevel = (b?: string): number => (b ? Number(b.slice(1)) || 0 : 0);
const PAGE_MARK = /^(\[page\]|\\pagebreak|<!--\s*pagebreak\s*-->)$/i;

/** breakOn: start a new printed page at each heading of that level (the first one stays with the page title). A line [page] (or \\pagebreak) forces a page break anywhere. */
export function parseMatterMd(draft: string, title = "", breakOn?: BreakOn): MdBlock[] {
  const lines = (draft || "").replace(/\r/g, "").split("\n");
  const out: MdBlock[] = [];
  // A glossary page pasted without Markdown: a lone capital letter is a section heading, and a short line followed by its definition is a term.
  const glossary = /glossary|lexicon/i.test(title);
  const termLike = (t: string) => t.length <= 70 && !/[.!?:;,]$/.test(t) && !t.includes("**");
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join(" ");
    const g = GL.exec(text);
    // "**Term**" on its own line with the definition on the next line is a glossary entry too.
    if (g) out.push({ t: "gl", term: g[1].trim(), def: g[2].trim() });
    else if (glossary && para.length >= 2 && termLike(para[0])) out.push({ t: "gl", term: para[0], def: para.slice(1).join(" ") });
    else out.push({ t: "p", text });
    para = [];
  };
  const same = (a: string, b: string) => a.replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase() === b.replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], l = raw.trim();
    if (!l) { flush(); continue; }
    if (PAGE_MARK.test(l)) { flush(); if (out.length && out[out.length - 1].t !== "pagebreak") out.push({ t: "pagebreak" }); continue; }
    if (/^#$/.test(l) || isRule(l)) { flush(); if (out.length && out[out.length - 1].t !== "rule") out.push({ t: "rule" }); continue; }
    if (glossary && /^[A-Z]$/.test(l)) { flush(); out.push({ t: "h", level: 2, text: l }); continue; }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) {
      flush();
      // A first "# Title" that only repeats the page title is dropped (the page already prints its title).
      if (h[1].length === 1 && !out.length && title && same(h[2], title)) continue;
      out.push({ t: "h", level: h[1].length, text: h[2] });
      continue;
    }
    // Table: a row with pipes followed by a separator row.
    if (l.includes("|") && i + 1 < lines.length && isSepRow(lines[i + 1].trim()) && !isSepRow(l)) {
      flush();
      // A short line right before a table is its caption: print it as a subheading.
      const cap = out[out.length - 1];
      if (cap && cap.t === "p" && cap.text.length <= 70 && !/[.!?:;,]$/.test(cap.text)) out[out.length - 1] = { t: "h", level: 3, text: cap.text };
      const head = splitRow(l);
      const align = splitRow(lines[i + 1]).map((c): "l" | "c" | "r" => (c.startsWith(":") && c.endsWith(":") ? "c" : c.endsWith(":") ? "r" : "l"));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) { rows.push(splitRow(lines[i])); i++; }
      i--;
      out.push({ t: "table", head, rows: rows.map((r) => head.map((_, k) => r[k] ?? "")), align: head.map((_, k) => align[k] ?? "l") });
      continue;
    }
    const li = /^\s*[-*•+]\s+(.*)$/.exec(raw);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(raw);
    if (li || ol) {
      flush();
      const ordered = !!ol;
      const last = out[out.length - 1];
      const text = (li ?? ol)![1];
      if (last && last.t === "list" && last.ordered === ordered) last.items.push(text); else out.push({ t: "list", ordered, items: [text] });
      continue;
    }
    // Indented continuation of the previous list item.
    if (/^\s{2,}\S/.test(raw) && !para.length && out.length && out[out.length - 1].t === "list") {
      const last = out[out.length - 1] as Extract<MdBlock, { t: "list" }>;
      last.items[last.items.length - 1] += " " + l;
      continue;
    }
    const q = l.replace(/^>\s?/, "");
    const g = GL.exec(q) ?? (l.includes("|") ? GL_PIPE.exec(q) : null);
    if (g) { flush(); out.push({ t: "gl", term: g[1].trim(), def: g[2].trim() }); continue; }
    // A plain line right after a glossary entry continues that entry.
    const last = out[out.length - 1];
    if (!para.length && last && last.t === "gl" && lines[i - 1]?.trim()) { last.def += " " + q; continue; }
    para.push(q);
  }
  flush();
  while (out.length && (out[out.length - 1].t === "rule" || out[out.length - 1].t === "pagebreak")) out.pop();
  const bl = breakLevel(breakOn);
  if (bl) {
    let first = true;
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      if (b.t !== "h" || b.level !== bl) continue;
      if (first) { first = false; continue; }
      // No second break when a [page] marker already sits right before this heading.
      if (out[i - 1]?.t !== "pagebreak") b.pb = true;
    }
  }
  // Running text with several " | " separators (a line of fields) reads better with middle dots.
  const dePipe = (t: string) => ((t.match(/ \| /g) ?? []).length >= 2 ? t.replace(/ \| /g, " \u00b7 ") : t);
  for (const b of out) {
    if (b.t === "p") b.text = dePipe(b.text);
    else if (b.t === "gl") b.def = dePipe(b.def);
    else if (b.t === "list") b.items = b.items.map(dePipe);
  }
  return out;
}

/** Inline Markdown to HTML: bold, italic, bold italic; links keep their text; stray asterisks are dropped. */
export function mdInline(t: string, strong = "b", em = "i"): string {
  return escH(t)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*\*(.+?)\*\*\*/g, `<${strong}><${em}>$1</${em}></${strong}>`)
    .replace(/\*\*(.+?)\*\*/g, `<${strong}>$1</${strong}>`)
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, `$1<${em}>$2</${em}>`)
    .replace(/\*/g, "");
}

/** Print and Kindle HTML for the blocks. Classes are styled in the print stylesheet; the Kindle style sheet styles the plain tags. */
export function mdBlocksHtml(blocks: MdBlock[], o: { strong?: string; em?: string; classes?: boolean } = {}): string {
  const { strong = "b", em = "i", classes = true } = o;
  const c = (cls: string) => (classes ? ` class="${cls}"` : "");
  const inl = (s: string) => mdInline(s, strong, em);
  return blocks.map((b) => {
    switch (b.t) {
      case "h": { const tag = b.level <= 2 ? "h3" : b.level === 3 ? "h4" : "h5"; return `<${tag}${c(b.pb ? "mh pb" : "mh")}>${inl(b.text)}</${tag}>`; }
      case "pagebreak": return classes ? `<div class="pbk"></div>` : "";
      case "p": return `<p>${inl(b.text)}</p>`;
      case "gl": return `<p${c("gl")}><${strong}>${escH(b.term)}</${strong}> ${inl(b.def)}</p>`;
      case "list": { const tag = b.ordered ? "ol" : "ul"; return `<${tag}${c("ml")}>${b.items.map((x) => `<li>${inl(x)}</li>`).join("")}</${tag}>`; }
      case "table": {
        const al = (k: number) => (b.align[k] === "c" ? ' style="text-align:center"' : b.align[k] === "r" ? ' style="text-align:right"' : "");
        return `<table${c("mt")}><thead><tr>${b.head.map((x, k) => `<th${al(k)}>${inl(x)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((x, k) => `<td${al(k)}>${inl(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      }
      case "rule": return `<hr${c("mr")}>`;
    }
  }).join("\n");
}
