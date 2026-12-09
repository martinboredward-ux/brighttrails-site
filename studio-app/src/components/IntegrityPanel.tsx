import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { Book, Section, Snapshot } from "../types";
import { TooltipButton } from "./TooltipButton";
import { checkRevision, checksum, fingerprint, paragraphDiff, verifyAgainst, wordCount, type DiffOp } from "../../../netlify/lib/integrity";
import { loadSnapshot, meta, withSnapshot } from "../utils/studioMeta";
import { useCollapse, CollapseHeader } from "./useCollapse";
import { readRules, scanCanon, type CanonHit } from "../../../netlify/lib/canon";

interface Props { book: Book; commit: (p: Partial<Book>) => Promise<void> }

const hasText = (s: Section) => wordCount(s.draft ?? "") > 0;

/** Tab 6: lock approved chapters and check that none has changed or lost text since. */
export function IntegrityPanel({ book, commit }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useCollapse("integrity", false);
  const rows = book.sections.map((s, i) => ({ s, i })).filter(({ s }) => hasText(s));
  const status = (s: Section) => (s.locked ? (s.lockFp ? verifyAgainst(s.draft, s.lockFp) : null) : undefined);
  const total = rows.reduce((n, { s }) => n + wordCount(s.draft), 0);
  const lockedN = rows.filter(({ s }) => s.locked).length;
  const changedN = rows.filter(({ s }) => status(s)?.ok === false).length;

  const setLock = (ids: string[], lock: boolean) => {
    const sections = book.sections.map((s) => (ids.includes(s.id) ? (lock ? { ...s, locked: true, lockFp: fingerprint(s.draft) } : { ...s, locked: false, lockFp: undefined }) : s));
    return commit({ sections });
  };

  return (
    <section className="card space-y-2">
      <CollapseHeader title="Manuscript integrity &amp; chapter locks" open={panelOpen} onToggle={() => setPanelOpen(!panelOpen)} summary={`${rows.length} drafted · ${total.toLocaleString()} words · ${lockedN} locked${changedN ? ` · ${changedN} changed` : ""}`} />
      {panelOpen && <div className="space-y-2">
      <p className="hint">Lock a chapter when you approve it. Locked chapters are skipped by every AI job (Draft, Draft all, Apply fixes, Shorten, Split, Generate outline), and Studio remembers its word count, paragraphs, opening, ending and a checksum. If the text ever differs from the approved version, it shows here. You can still edit a locked chapter yourself; then press “Accept current text”.</p>
      <p className="text-sm">{rows.length} drafted · {total.toLocaleString()} words · {lockedN} locked{changedN ? <span className="text-accent"> · {changedN} changed since approval</span> : lockedN ? <span className="text-green"> · all locked chapters verified</span> : null}</p>
      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn-alt" disabled={!rows.length} onClick={() => { if (confirm(`Lock all ${rows.length} drafted chapters as approved?`)) void setLock(rows.map(({ s }) => s.id), true); }}>Lock all drafted chapters</TooltipButton>
        <TooltipButton className="btn-alt" disabled={!lockedN} onClick={() => { if (confirm("Unlock every chapter? AI jobs will be able to rewrite them again.")) void setLock(rows.map(({ s }) => s.id), false); }}>Unlock all</TooltipButton>
      </div>
      <ul className="space-y-1 text-sm">
        {rows.map(({ s, i }) => {
          const v = status(s);
          return (
            <li key={s.id} className="rounded border border-line p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{i + 1}. {s.title} <span className="text-xs text-muted">· {wordCount(s.draft).toLocaleString()} words</span></span>
                {v === undefined && <span className="text-xs text-muted">not locked</span>}
                {v === null && <span className="text-xs text-muted">locked (no baseline yet)</span>}
                {v && v.ok && <span className="text-xs text-green">locked · verified</span>}
                {v && !v.ok && <span className="text-xs text-accent">locked · CHANGED since approval</span>}
                {v && <TooltipButton className="text-xs underline" onClick={() => setOpenId(openId === s.id ? null : s.id)}>{openId === s.id ? "Hide checks" : "Checks"}</TooltipButton>}
                {s.locked
                  ? <>
                      {(v === null || (v && !v.ok)) && <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" onClick={() => void setLock([s.id], true)}>Accept current text</TooltipButton>}
                      <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" onClick={() => void setLock([s.id], false)}>Unlock</TooltipButton>
                    </>
                  : <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" onClick={() => void setLock([s.id], true)}>Lock</TooltipButton>}
              </div>
              {openId === s.id && v && (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {v.lines.map((l) => <li key={l.label} className={l.ok ? "text-green" : "text-accent"}>{l.ok ? "✓" : "✗"} {l.label}: {l.detail}</li>)}
                  {s.lockFp && <li className="text-muted">Approved {new Date(s.lockFp.at).toLocaleString()}</li>}
                </ul>
              )}
            </li>
          );
        })}
        {!rows.length && <li className="text-muted">No drafted chapters yet.</li>}
      </ul>
      </div>}
    </section>
  );
}

function Diff({ ops }: { ops: DiffOp[] }) {
  // Collapse runs of unchanged paragraphs so only the changes show.
  const out: ReactElement[] = [];
  let same = 0;
  const flush = (k: number) => { if (same) { out.push(<li key={`s${k}`} className="text-xs text-muted">… {same} unchanged paragraph{same === 1 ? "" : "s"} …</li>); same = 0; } };
  ops.forEach((o, k) => {
    if (o.type === "same") { same++; return; }
    flush(k);
    out.push(<li key={k} className={`whitespace-pre-wrap rounded px-2 py-1 text-xs ${o.type === "del" ? "bg-red-900/30 text-red-200" : "bg-green-900/30 text-green-200"}`}>{o.type === "del" ? "− " : "+ "}{o.text}</li>);
  });
  flush(ops.length);
  return <ul className="mt-1 space-y-1">{out}</ul>;
}

/** Shows what changed between a restore point and the book as it is now, chapter by chapter. */
export function SnapshotCompare({ book, snapId, snap: given, onClose }: { book: Book; snapId?: string; snap?: Snapshot; onClose: () => void }) {
  const found = given ?? (meta(book).snapshots ?? []).find((s) => s.id === snapId);
  const [full, setFull] = useState<Snapshot | null>(found && !found.light ? found : null);
  const [loadErr, setLoadErr] = useState("");
  useEffect(() => {
    if (!found) return;
    if (!found.light) { setFull(found); return; }
    let live = true;
    loadSnapshot(book, found).then((f) => { if (live) setFull(f); }).catch((e) => { if (live) setLoadErr(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [found?.id, found?.light]); // eslint-disable-line react-hooks/exhaustive-deps
  const snap = full ?? undefined;
  const [openId, setOpenId] = useState<string | null>(null);
  const changes = useMemo(() => {
    if (!snap) return [];
    const ids = [...new Set([...snap.sections.map((s) => s.id), ...book.sections.map((s) => s.id)])];
    return ids.map((id) => {
      const before = snap.sections.find((s) => s.id === id), after = book.sections.find((s) => s.id === id);
      const b = before?.draft ?? "", a = after?.draft ?? "";
      if (before && after && checksum(a) === checksum(b)) return null;
      return { id, title: (after ?? before)!.title, before: before ? wordCount(b) : null, after: after ? wordCount(a) : null, b, a };
    }).filter((x): x is NonNullable<typeof x> => !!x);
  }, [snap, book.sections]);
  if (!snap) return found ? <p className="mt-2 text-sm text-muted">{loadErr ? `Could not load this restore point: ${loadErr}` : "Loading this restore point…"}</p> : null;
  return (
    <div className="mt-2 space-y-1 rounded border border-line p-2">
      <div className="flex items-center gap-2"><strong className="text-sm">Changes since “{snap.label}” ({new Date(snap.at).toLocaleString()})</strong><TooltipButton className="text-xs underline" onClick={onClose}>Close</TooltipButton></div>
      {!changes.length && <p className="text-sm text-green">No chapter text differs from this restore point.</p>}
      <ul className="space-y-1 text-sm">
        {changes.map((c) => {
          const drop = c.before && c.after !== null && c.after < c.before * 0.8;
          return (
            <li key={c.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{c.title} · {c.before === null ? "new section" : c.after === null ? "removed" : `${c.before.toLocaleString()} → ${c.after.toLocaleString()} words`}{drop ? <span className="text-accent"> · lost more than 20% of its words</span> : null}</span>
                {c.before !== null && c.after !== null && <TooltipButton className="text-xs underline" onClick={() => setOpenId(openId === c.id ? null : c.id)}>{openId === c.id ? "Hide changes" : "Show changes"}</TooltipButton>}
              </div>
              {openId === c.id && <Diff ops={paragraphDiff(c.b, c.a)} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Revision mode: AI rewrites that are held for approval. Nothing here has touched the chapter yet. */
export function ProposalsPanel({ book, commit }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const held = book.proposals ?? {};
  const rows = book.sections.map((s, i) => ({ s, i, p: held[s.id] })).filter((r): r is { s: Section; i: number; p: NonNullable<typeof r.p> } => !!r.p);
  if (!rows.length) return null;
  const without = (ids: string[]) => Object.fromEntries(Object.entries(held).filter(([id]) => !ids.includes(id)));
  const stale = (r: (typeof rows)[number]) => checksum(r.s.draft) !== r.p.baseSum;

  const accept = (ids: string[]) => {
    const picked = rows.filter((r) => ids.includes(r.s.id));
    if (!picked.length) return;
    const warn: string[] = [];
    picked.forEach((r) => {
      if (stale(r)) warn.push(`"${r.s.title}" was edited after this change was proposed`);
      if (r.s.locked) warn.push(`"${r.s.title}" is locked (approved)`);
      const chk = checkRevision(r.s.draft, r.p.text);
      if (!chk.ok) warn.push(`"${r.s.title}" looks incomplete (${chk.reasons.join("; ")})`);
    });
    if (warn.length && !window.confirm(`Check before accepting:\n\n- ${warn.join("\n- ")}\n\nAccept anyway?`)) return;
    const sections = book.sections.map((s) => {
      const p = held[s.id];
      if (!p || !ids.includes(s.id)) return s;
      return { ...s, draft: p.text, ...(s.locked ? { lockFp: fingerprint(p.text) } : {}) };
    });
    // A restore point is saved in the same update, so Restore (Tab 6) undoes the acceptance.
    void commit({ sections, proposals: without(ids), studio: withSnapshot(book, `Before accepting AI changes to ${picked.length} chapter${picked.length === 1 ? "" : "s"}`) });
  };
  const reject = (ids: string[]) => void commit({ proposals: without(ids) });

  return (
    <div className="space-y-2 rounded border border-line p-3">
      <h3 className="text-sm font-bold text-forest">Proposed changes waiting for you ({rows.length})</h3>
      <p className="hint">The AI's rewrites are held here. Your chapters are unchanged until you accept. A restore point is saved when you accept.</p>
      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn" onClick={() => accept(rows.map((r) => r.s.id))}>Accept all ({rows.length})</TooltipButton>
        <TooltipButton className="btn-alt" onClick={() => { if (window.confirm(`Discard all ${rows.length} proposed changes?`)) reject(rows.map((r) => r.s.id)); }}>Reject all</TooltipButton>
      </div>
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.s.id} className="rounded border border-line p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{r.i + 1}. {r.s.title} <span className="text-xs text-muted">· {wordCount(r.s.draft).toLocaleString()} → {wordCount(r.p.text).toLocaleString()} words</span>
                {stale(r) && <span className="text-xs text-accent"> · chapter edited since proposed</span>}
                {r.s.locked && <span className="text-xs text-muted"> · locked</span>}{r.p.key === "redraft" && <span className="text-xs text-muted"> · new draft</span>}</span>
              <TooltipButton className="text-xs underline" onClick={() => setOpenId(openId === r.s.id ? null : r.s.id)}>{openId === r.s.id ? "Hide changes" : "Show changes"}</TooltipButton>
              <TooltipButton className="btn !px-2 !py-0.5 !text-xs" onClick={() => accept([r.s.id])}>Accept</TooltipButton>
              <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" onClick={() => reject([r.s.id])}>Reject</TooltipButton>
            </div>
            {r.p.changes.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-muted">{r.p.changes.map((c, k) => <li key={k}>{c}</li>)}</ul>}
            {openId === r.s.id && <Diff ops={paragraphDiff(r.s.draft, r.p.text)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Free canon check: banned terms and fixed names from the Style Bible and Notes, scanned across every chapter. No AI, no credits. */
export function CanonPanel({ book }: { book: Book }) {
  const [hits, setHits] = useState<CanonHit[] | null>(null);
  const rules = useMemo(() => readRules(book.styleBible ?? "", book.notes ?? ""), [book.styleBible, book.notes]);
  const run = () => setHits(scanCanon(book.sections.map((s) => ({ title: s.title, draft: s.draft ?? "" })), rules));
  return (
    <section className="card space-y-2">
      <h2 className="text-base font-bold text-forest">Canon check (free)</h2>
      <p className="hint">Reads your Style Bible and Notes for banned terms (a line like Never use "Ashgrave" or "Redoubt") and fixed names (a line starting FIXED NAMES: …), then scans every chapter for the banned terms and for names that are one letter off. No AI and no credits; it only flags, it never changes text. Some flags will be real different names; check each one.</p>
      <p className="text-sm">Found in your Style Bible and Notes: {rules.banned.length} banned term{rules.banned.length === 1 ? "" : "s"}, {rules.names.length} fixed-name word{rules.names.length === 1 ? "" : "s"}.</p>
      <TooltipButton className="btn" disabled={!rules.banned.length && !rules.names.length} onClick={run}>Run canon check</TooltipButton>
      {!rules.banned.length && !rules.names.length && <p className="text-xs text-muted">Nothing to check yet. Add a line such as FIXED NAMES (spell exactly): Marit. Kaelen. Hobb. Never use "Ashgrave" or "Redoubt". to the Style Bible in Tab 1.</p>}
      {hits && !hits.length && <p className="text-sm text-green">No banned terms and no near-miss names found in any chapter.</p>}
      {hits && hits.length > 0 && (
        <ul className="space-y-1 text-sm">
          {hits.map((h, k) => (
            <li key={k} className="rounded border border-line p-2">
              <span className={h.kind === "banned" ? "text-accent" : ""}>{h.kind === "banned" ? "Banned term" : "Possible misspelling"}: “{h.found}”{h.expected ? ` (fixed name is ${h.expected})` : ""} · {h.count}× in {h.section}. {h.title}</span>
              <div className="text-xs text-muted">…{h.snippet}…</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
