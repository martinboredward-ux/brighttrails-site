import { useState, type Dispatch, type SetStateAction } from "react";
import GroupBar from "../components/GroupBar";
import NextStep, { type StepGroup } from "../components/NextStep";
import type { Book } from "../types";
import { useRunJob } from "../hooks/useRunJob";
import ResearchPanel from "../components/ResearchPanel";
import PreReviewPanel from "../components/PreReviewPanel";
import StepGuide, { NotesCard, SuggestDetails } from "../components/StepGuide";
import StepBanner from "../components/StepBanner";
import Tab1Details from "./Tab1Details";

interface Props {
  /** Carries on to the next stage when the last section is done. */
  onNextStage?: () => void;
  book: Book; books: Book[];
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  save: () => Promise<Book | null>;
  setBook: Dispatch<SetStateAction<Book | null>>;
  fail: (e: unknown) => void;
  locked: boolean;
}

const GROUPS: StepGroup<"idea" | "details" | "review">[] = [{ id: "idea", label: "Idea & market", hint: "Notes (1A) and market research (1B)" }, { id: "details", label: "Details & Style Bible", hint: "Core details, series memory, Style Bible, characters (1C)" }, { id: "review", label: "Review", hint: "Idea, market and age-fit review (1D)" }];

/** Tab 1: research, core inputs (including the Character & Badge Library), then the pre-outline review. */
export default function Tab1Research({ book, books, update, commit, save, setBook, fail, locked, onNextStage }: Props) {
  const [g, setG] = useState<"idea" | "details" | "review">("idea");
  const run = useRunJob({ book, save, setBook, fail, commit });
  return (
    <div className="space-y-4">
      <GroupBar label="Plan sections" value={g} onChange={setG} groups={GROUPS} />
      <StepGuide book={book} update={update} commit={commit} run={(a) => run(a)} locked={locked} />
      {g === "idea" && <>
      <StepBanner code="1A" title="Notes" hint="your rough idea" />
      <NotesCard book={book} update={update} locked={locked} />
      <StepBanner code="1B" title="Market Research & Positioning" hint="Run Market Research, then Update in Notes & KDP" />
      <div id="step-research" className="scroll-mt-4"><ResearchPanel book={book} update={update} commit={commit} run={(a) => run(a)} /></div>
      </>}
      {g === "details" && <>
      <StepBanner code="1C" title="Core Details & Style Bible" hint="Suggest the details, then check the Core inputs below" />
      <SuggestDetails book={book} run={(a) => run(a)} locked={locked} />
      <Tab1Details book={book} books={books} update={update} commit={commit} fail={fail} locked={locked} />
      </>}
      {g === "review" && <>
      <StepBanner code="1D" title="Idea, Market & Age-Fit Review" hint="Run the review, tick fixes, apply" />
      <div id="step-review" className="scroll-mt-4"><PreReviewPanel book={book} update={update} commit={commit} run={(a) => run(a)} /></div>
      </>}
      <p className="rounded-lg bg-forest/10 px-3 py-2 text-sm font-semibold text-forest">Finished 1A to 1D? Go to tab 2 · Book Builder.</p>
      <NextStep groups={GROUPS} value={g} onChange={setG} nextStage={onNextStage && { label: "Write", onClick: onNextStage }} />
    </div>
  );
}
