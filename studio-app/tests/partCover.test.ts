import { coverDefaults, coverSig, coverApproved } from "../src/utils/coverComposer";
const ok = (c: boolean, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } };
const sec = (id: string) => ({ id, title: id }) as never;
const book = { title: "T", subtitle: "", trim: "5.5x8.5", sections: [sec("a"), sec("b")], cover: { author: "A", frontArtId: "whole", pageCount: 100, paper: "white", approvedSig: "x" },
  studio: { parts: { p2: { subtitle: "Two" } }, partCovers: { p1: { frontArtId: "one", pageCount: 444, paper: "cream", finished: true } } } } as never;
const w = coverDefaults(book), p1 = coverDefaults(book, "p1"), p2 = coverDefaults(book, "p2");
ok(w.frontArtId === "whole" && w.pageCount === 100, "whole book unchanged");
ok(p1.frontArtId === "one" && p1.pageCount === 444 && p1.paper === "cream" && p1.finished === true, "part one own settings");
ok(p2.frontArtId === undefined && p2.subtitle === "Two" && p2.author === "A", "part two inherits author, not art or approval");
ok(!coverApproved(p1) && !p1.approvedSig, "parts never inherit approval");
ok(coverSig(p1) !== coverSig({ ...p1, finished: false }), "finished changes the approval signature");
console.log("part cover: all checks passed");
