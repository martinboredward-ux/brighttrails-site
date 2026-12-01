import { mdToHtml } from "../printableBook";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (l: string) => l.replace(/\*\*/g, "").replace(/^#{1,6}\s*/, "").trim();
const isList = (l: string) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(l);

/** Words an AI sometimes leaves in page text that belong to the production brief, not to the reader. */
const SPEC_LINE = /^(?:section spec|page type|template|layout|page layout)\s*:/i;
const NOTES_HEAD = /^(?:layout notes?|design notes?|production notes?|designer notes?|print notes?|art direction)\s*:?\s*$/i;
const COPY_LABEL = /^(?:page copy|copy|reader copy|page text)\s*:?\s*$/i;

/** Removes the spec block, the Layout Notes block, the "Page Copy" label and loose "---" lines, so only the words for the reader are left. */
export function cleanPageMarkdown(md: string): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = plain(lines[i]);
    if (SPEC_LINE.test(t)) continue;
    if (COPY_LABEL.test(t)) continue;
    if (/^[-*_]{3,}$/.test(t)) continue;
    if (NOTES_HEAD.test(t)) {
      // Drop the heading and the list under it (blank lines inside the list belong to it).
      let j = i + 1;
      while (j < lines.length && (isList(lines[j]) || !lines[j].trim())) j++;
      i = j - 1;
      continue;
    }
    out.push(lines[i]);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isSep = (l: string) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(l) && l.includes("-");
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const inline = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/☐/g, `<span class="box"></span>`);

function tableHtml(rows: string[]): string {
  const sepAt = rows.findIndex(isSep);
  const head = sepAt > 0 ? cells(rows[0]) : [];
  const body = rows.filter((r, i) => !isSep(r) && !(sepAt > 0 && i === 0)).map(cells);
  const n = Math.max(head.length, ...body.map((r) => r.length), 1);
  const pad = (r: string[]) => Array.from({ length: n }, (_, i) => r[i] ?? "");
  return `<table class="mdt">${head.length ? `<thead><tr>${pad(head).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>` : ""}<tbody>${body.map((r) => `<tr>${pad(r).map((c, i) => `<td${i === 0 ? ' class="k"' : ""}>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

/** Plain page text to HTML: cleaned of production notes, with pipe tables drawn as real tables. */
export function plainPageHtml(md: string): string {
  const lines = cleanPageMarkdown(md).split("\n");
  const parts: string[] = [];
  let chunk: string[] = [];
  const flush = () => { if (chunk.length) { parts.push(mdToHtml(chunk.join("\n"))); chunk = []; } };
  for (let i = 0; i < lines.length; i++) {
    if (isRow(lines[i])) {
      flush();
      const rows: string[] = [];
      while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]);
      i--;
      parts.push(tableHtml(rows));
    } else chunk.push(lines[i]);
  }
  flush();
  return parts.join("");
}
