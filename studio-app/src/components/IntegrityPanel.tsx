import { useMemo, useState, type ReactElement } from "react";
import type { Book, Section } from "../types";
import { TooltipButton } from "./TooltipButton";
import { checksum, fingerprint, paragraphDiff, verifyAgainst, wordCount, type DiffOp } from "../../../netlify/lib/integrity";
import { meta } from "../utils/studioMeta";

interface Props { book: Book; commit: (p: Partial<Book>) => Promise<void> }

const hasText = (s: Section) => wordCount(s.draft ?? "") > 0;

/** Tab 6: lock approved chapters and check that none has changed or lost text since. */
export function IntegrityPanel({ book, commit }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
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
      <h2 className="text-base font-bold text-forest">Manuscript integrity &amp; chapter locks</h2>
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
export function SnapshotCompare({ book, snapId, onClose }: { book: Book; snapId: string; onClose: () => void }) {
  const snap = (meta(book).snapshots ?? []).find((s) => s.id === snapId);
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
  if (!snap) return null;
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
