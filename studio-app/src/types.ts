export type Mode = "activity" | "storybook" | "nonfiction" | "fiction" | "planner" | "gamebook" | "tracing";
export type JobStatus = "idle" | "running" | "done" | "error";

import type { Trim } from "./utils/trims";
import type { Fingerprint, Proposal } from "../../netlify/lib/integrity";
export type SectionKind = "coloring" | "template" | "cutout" | "detour" | "picture" | "written";
export type WidgetKind = "wordbank" | "compass" | "mapgrid" | "steps" | "dots" | "tracing" | "dotmarker";
export type SectionRole = "front" | "back" | "partEnd" | "partStart";
export type PageAppears = "all" | "p1" | "p2" | "parts" | "full" | "p2full";
export const SECTION_ROLES: { id: SectionRole | ""; label: string; hint: string }[] = [
  { id: "", label: "Story chapter or divider", hint: "Numbered chapters, Prologue, Epilogue, Act and Part dividers" },
  { id: "front", label: "Front matter", hint: "Map, island guide, dedication: printed before the story" },
  { id: "back", label: "Back matter", hint: "Glossary, island pages, about the author: printed after the story" },
  { id: "partEnd", label: "End of a part (Part One)", hint: "The 'continues in Part Two' page, right after the last chapter of Part One" },
  { id: "partStart", label: "Opening of a part (Part Two)", hint: "The 'Previously' recap, right before the first chapter of Part Two" },
];
export const PAGE_APPEARS: { id: PageAppears; label: string }[] = [
  { id: "all", label: "Every edition (whole book and both parts)" },
  { id: "p1", label: "Part One only" },
  { id: "p2", label: "Part Two only" },
  { id: "parts", label: "Both parts, not the whole book" },
  { id: "full", label: "Whole book (Kindle) only" },
  { id: "p2full", label: "Part Two and the whole book (not Part One)" },
];
export interface Section { id: string; title: string; summary: string; draft: string; /** "coloring": a picture-only page with no text (a blank back is added). */ kind?: SectionKind; /** Template sections (planner, gamebook, tracing): which template and its fields. */ tpl?: string; data?: Record<string, string>; widget?: WidgetKind; /** Fixed drawing number for the widget. Blank = use the page position (older books). */ widgetSeed?: number; /** Number of stars (tracing) or other counted items; blank = chosen from the drawing number. */ widgetCount?: number; rank?: 0 | 1 | 2 | 3; /** Riddle answer for the Bonus Doodle; printed in the Answer Key. */ doodleAnswer?: string; /** Corner prop for this section (a Library prop id), "none" for no prop, blank to use the book prop. */ propId?: string; /** Leave this page out of the Explorer Passport (for a certificate or other finishing page). */ skipPassport?: boolean; /** Fiction: viewpoint name(s) printed under the chapter number, e.g. "Teresa". Blank = read it from a summary that starts "POV Teresa". */ pov?: string; /** Fiction/nonfiction page role: blank = a story chapter or divider. Front and back matter, and the two part pages (end of Part One, opening of Part Two), are never numbered as chapters. */ role?: SectionRole; /** Which editions print this page (see PAGE_APPEARS). Blank = every edition; the part pages default to their own part only. */ appears?: PageAppears; /** Front or back matter page: start a new printed page at each heading of this level (the first one stays with the page title). Print only; Kindle text reflows. */ breakOn?: "h1" | "h2" | "h3" | "h4"; /** Approved chapter: AI jobs never rewrite it. */ locked?: boolean; /** Word count, paragraphs, opening, ending and checksum taken when it was approved. */ lockFp?: Fingerprint }
export interface APlusModule {
  /** Stable id so a page can hold two modules of the same size. Books made before this have none; use aplusKey(). */
  id?: string;
  /** What this module is for, e.g. "hero", "inside", "character", "series", "imprint" (set by Auto-build). */
  slot?: string;
  /** "std" = one of Amazon's standard modules (see std below); the others are the older banner sizes. */
  size: "970x600" | "970x300" | "300x300" | "std";
  headline: string;
  body: string;
  imageId?: string;
  fit?: "fit" | "fill";
  textBar?: boolean;
  /** Which standard module this is: overlay, three, sidebar, left, right or text. Pictures live in images[], one per slot. */
  std?: "overlay" | "three" | "sidebar" | "left" | "right" | "text";
  images?: (string | undefined)[];
  /** Three-column module: one header and paragraph per column. */
  cols?: { headline: string; body: string }[];
  /** Sidebar module: the sidebar headline and its bullet points. */
  sub?: string;
  bullets?: string[];
}
export const aplusKey = (m: { id?: string; size: string }) => m.id ?? m.size;
export const MAX_APLUS = 5;
export interface KdpPackage {
  titleIdeas: string[];
  htmlDescription: string;
  keywords: string[];
  categories: string[];
  isLowContent: boolean;
  aPlusModules: APlusModule[];
  warnings?: string[];
}
export type RefKind = "character" | "badge" | "prop" | "cover" | "page" | "puzzle";
export interface CharacterRef { id: string; name: string; kind: RefKind }
export interface Book {
  id: string; slug: string; title: string; subtitle: string; mode: Mode; audience: string;
  seriesName: string; linkedBookIds: string[];
  trim: Trim; aiDisclosure: "none" | "assisted" | "generated";
  notes: string; styleBible: string; sections: Section[]; review: string; workbook: string;
  kdp: KdpPackage | null;
  images: GeneratedImage[];
  characterRefId: string;
  /** Character Library: named reference pictures (characters, badges, props) used by every image engine. */
  characters: CharacterRef[];
  research: string;
  preReview: string;
  reviewQuestion: string;
  reviewDirection: string;
  polishDirection: string;
  previousNotesBackup: string | null;
  previousStyleBibleBackup: string | null;
  previousSectionsBackup: Section[] | null;
  nameplateLabel: string;
  cover: CoverSettings;
  rescueAudit: string;
  /** Review #1 (idea, market, age fit) and Review #2 (proofread QA): structured fixes, picked ids and the last change log. */
  preReviewFixes: ReviewFix[];
  preReviewSelected: string[];
  reviewFixes: ReviewFix[];
  reviewSelected: string[];
  lastApplied: AppliedLog | null;
  /** AI rewrites held for approval, by section id (Review #2 "review first" mode). */
  proposals?: Record<string, Proposal>;
  approvedAt: string;
  /** idea, writing, art, interior, cover, proof, published. */
  stage: string;
  ignoredAssetNames: string[];
  /** Library item of type Prop stamped in the corner of printable pages (for example a Compass Rose). */
  cornerPropId: string;
  /** Studio extras (flags for Claude, snapshots, launch checklist, target date, book type). */
  studio?: BookStudio;
  jobStatus: JobStatus; jobAction: string; jobError: string; jobUpdatedAt: string;
  createdAt: string; updatedAt: string;
}
export type ImageProvider = "openai-mini" | "openai-1.5" | "nano-banana" | "upload";
export type ImageAspect = "portrait" | "square" | "landscape";
export type StylePreset = "coloring" | "storybook" | "cover" | "aplus" | "library_bw" | "library_color" | "planner" | "cutout";
export interface GeneratedImage {
  id: string; sectionId?: string; prompt: string; provider: ImageProvider; modelUsed: string;
  aspect: ImageAspect; stylePreset: StylePreset; quality: "low" | "medium"; createdAt: string;
  /** "puzzle": fills the worksheet box instead of being the page picture. */
  slot?: "puzzle";
}
export interface Flag { id: string; sectionId?: string; where: string; note: string; at: string; done?: boolean }
export interface Snapshot { /** A light entry: the full restore point is stored apart from the book and fetched on demand. */ light?: boolean; sectionCount?: number; bytes?: number; id: string; at: string; label: string; title: string; subtitle: string; notes: string; styleBible: string; sections: Section[]; /** Cover settings at that moment (older restore points have none, and restoring them leaves the cover alone). */ cover?: CoverSettings; /** Series, matter pages, layout choices and the other project settings at that moment (older restore points have none). */ extra?: SnapshotExtra }
/** Project settings kept in a restore point besides the text. */
export interface SnapshotExtra { mode: Mode; audience: string; seriesName: string; linkedBookIds: string[]; trim: Trim; workbook: string; studio: Partial<BookStudio> }
export interface GuideChar { on: boolean; name: string; look: string; voice: string }
export interface BookStudio {
  /** Cover settings for each part of a split book. Anything left out is taken from the whole-book cover. */
  partCovers?: { p1?: CoverSettings; p2?: CoverSettings };
  /** Steps in the tab checklists that were ticked by hand (key = tab title + step label). A step is done if Studio detects it OR it is ticked here. */
  manualTicks?: Record<string, boolean>;
  /** Book Rescue Audit settings: a pass on one of our own books, with the sections (and any pasted excerpt) the AI should read. */
  rescue?: { own?: boolean; sectionIds?: string[]; excerpt?: string };
  /** Printable-book export choices, saved per book so they survive a reload. */
  exportOpts?: { doodleLayout?: "inline" | "page"; pictureLayout?: "page" | "inline"; backing?: boolean; copyrightPage?: boolean; evenPages?: boolean; /** Fiction: print the series line (name and book number) on the title page. */ seriesLine?: boolean; /** Fiction: inches from the top margin to the Act divider title (default 1.5). */ actTop?: number; /** Fiction: print a table of contents (chapter titles, no page numbers) after the dedication and before any map. */ toc?: boolean; /** Fiction: start the contents and the story on a right-hand (odd-numbered) page; blank pages are added where needed. */ storyOnRight?: boolean; /** Fiction: size of a page-shaped SVG map page, percent of the page (50-100, default 100). */ mapScale?: number; };
  /** Narrator / guide character that can be switched on or off (adds or removes its lines in the Style Bible and notes). */
  guide?: GuideChar;
  /** Bright Trails collection id (tiny, happy, rising, quiet, mellow, alone) and the book's number in its series. */
  line?: string;
  seriesNo?: string;
  /** Publish split plan: the id of the last section of Part One. A planning note only; it never changes the manuscript. */
  splitAfter?: string;
  /** Your own copyright page wording (placeholders {year} {author} {title} {isbn} {publisher}) and ISBNs; empty text keeps Studio's standard wording. */
  copyright?: { text?: string; isbn?: string; isbnP1?: string; isbnP2?: string };
  /** Publish split: the subtitle of each part (the title stays the book's). */
  parts?: { p1?: { subtitle?: string }; p2?: { subtitle?: string } };
  /** Gamebook: draw the progress map at the top of every page (default on; false turns it off). */
  progressMap?: boolean;
  /** Gamebook: show every page picture in the same 3:2 frame (square pictures are cropped to match). Default on; false keeps each picture at its own shape. */
  picFrame?: boolean;
  /** Gamebook: add a "Facts to Remember" recap of every Field Fact at the back (default off). */
  factKey?: boolean;
  /** Gamebook: add a "My Mission Badges" tally page at the back, one badge per Victory page (default off). */
  badgePage?: boolean;
  detailsFill?: { at: string; filled: string[]; kept: string[]; ideas: string[] };
  flags?: Flag[];
  snapshots?: Snapshot[];
  launch?: Record<string, boolean>;
  targetDate?: string;
  bookType?: string;
  outsideReview?: string;
  titleIdeas?: TitleIdeas;
  originality?: string;
  paperFor?: string;
  listPrice?: number;
  seriesKit?: boolean;
  /** Review #2: hold AI rewrites for approval before they replace text. On unless set to false. */
  reviewFirst?: boolean;
  sentPages?: Record<string, string>;
}
export interface TitleIdeas { at: string; options: { title: string; subtitle: string; why: string }[]; searches: string[]; results?: string }
export type Action = "generate_outline" | "draft_section" | "draft_all" | "review_book" | "extract_workbook" | "market_research" | "pre_review" | "apply_review" | "apply_polish" | "import_review" | "title_ideas" | "originality_review" | "fill_template" | "fill_details" | "shorten_section" | "split_section" | "extend_outline" | "back_blurb";
export interface CoverSettings {
  title?: string; subtitle?: string; author?: string; seriesPill?: string; seriesPillPlace?: "edge" | "bottom" | "top" | "hide" | "back";
  pageCount?: number; trim?: Trim; paper?: PaperType;
  frontArtId?: string; /** Optional faint picture behind the back-cover blurb. */ backArtId?: string; backArtStrength?: number; /** A finished back cover made outside (fills the whole back panel; the drawn title and blurb are skipped). */ backCoverId?: string; backBlurb?: string; barcodeCorner?: boolean;
  /** Framing and contrast controls. */
  fit?: "fill" | "fit"; padColor?: string; shift?: "top" | "center" | "bottom";
  titlePlacement?: "top" | "bottom" | "split"; scrim?: "none" | "softDark" | "softLight" | "pill";
  textColor?: string; textEffect?: "none" | "shadow" | "outline";
  /** Extra sky above the picture for Top and Split titles: the art moves down and the top color blends into the header band. */
  topSky?: "off" | "20" | "30";
  /** Where the author name sits: the bottom (default) or right under the title and subtitle. */
  authorPlace?: "bottom" | "top";
  /** The settings snapshot the author approved. The cover counts as approved while it matches. */
  approvedSig?: string; approvedAt?: string; checkNotes?: string; checkedAt?: string;
  /** Saved Cover Ideas so they are not paid for twice. */
  ideas?: CoverIdeas;
  /** Up to 3 finished covers (image ids) whose look new cover ideas should match. */
  refCoverIds?: string[];
  /** The front picture is a finished cover (title and author already on it): Studio puts nothing on top of it. */
  finished?: boolean;
  /** Spine color and the words printed on the spine (blank = title and author). */
  spineColor?: string; spineText?: string;
  /** A finished full wrap made outside, kept with the book. */
  wrapFullId?: string;
}
export interface CoverIdea { artId?: string; name: string; why: string; scene: string; layout: { titlePlacement: "top" | "bottom" | "split"; topSky: "off" | "20" | "30"; scrim: "none" | "softDark" | "softLight" | "pill"; textColor: string; textEffect: "none" | "shadow" | "outline" } }
export interface CoverIdeas { concepts: CoverIdea[]; tips: string[]; lookNotes?: string; model?: string; at?: string }
export type PaperType = "standardColor" | "premiumColor" | "white" | "cream";
export interface ReviewFix { id: string; title: string; detail: string; target: "notes" | "styleBible" | "sections" }
export interface AppliedLog { kind: "idea" | "qa"; at: string; changes: string[]; /** The changes were held for approval, not applied. */ proposed?: boolean }
