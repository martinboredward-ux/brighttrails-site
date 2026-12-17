import type { FilmLayer, FilmSettings } from "./film";
import type { FilmScene } from "./filmBook";

/** "Mika_Reyes_walking_with_lantern_11.png" -> "Mika Reyes walking with lantern". Drops the extension, a trailing number and the word Sprite. */
export function prettyName(file: string): string {
  return file
    .replace(/\.[^.]+$/, "")
    .replace(/[_\-]+/g, " ")
    .replace(/\bsprite\b/gi, "")
    .replace(/\bS\d+\b/g, "")
    .replace(/\s+\d+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** One short line about what a character does. Small things (props, crates) stay still. Characters that slide are described as walking. */
function actionLine(l: FilmLayer): string {
  const who = prettyName(l.name) || "A character";
  if (l.height < 0.15) return `${who} stays completely still.`;
  if (l.slideTo != null && Math.abs(l.slideTo - l.x) > 0.02) return `${who} walks slowly to the ${l.slideTo > l.x ? "right" : "left"}.`;
  return `${who} breathes gently, with small natural movements and an occasional slow blink.`;
}

/**
 * A ready-to-paste motion prompt for a video AI (Higgsfield, Google Flow and similar). It keeps the artwork exactly as drawn and asks only for gentle motion,
 * because the start picture already has the approved characters and the AI should not redraw them.
 */
export function packPrompt(scene: FilmScene, film: FilmSettings): string {
  const layers = [...scene.layers].sort((a, b) => a.x - b.x);
  const moves = layers.map(actionLine).join(" ");
  const camera = film.pushIn > 0 ? "The camera makes a very slow push-in." : "The camera stays still.";
  return [
    `Vertical 9:16 animated children's picture-book scene, ${film.seconds} seconds.`,
    "Keep the picture exactly as drawn: the same characters, faces, outfits, colors, room and flat storybook illustration style. Do not add new characters, objects, text, captions or logos, and do not change anyone's clothes.",
    layers.length ? `Gentle motion only. ${moves}` : "Gentle motion only: soft light flicker and tiny natural movement.",
    camera,
    "No speech, no music and no sound effects.",
  ].join("\n");
}

/** The notes that go with a scene: how long, what captions and sounds Studio will add, and how to use the two pictures. */
export function packNotes(scene: FilmScene, film: FilmSettings): string {
  const caps = (film.captions ?? []).filter((c) => c.text.trim());
  const lines = [
    `Scene: ${scene.name}`,
    `Length: ${film.seconds} seconds (vertical 1080 x 1920, 9:16)`,
    "",
    "Pictures: start.png is the first frame of the scene (no captions). end.png is where the characters finish. Use start.png as the start frame.",
    "If the tool has an end frame option, use end.png as the end frame. If not, only use start.png.",
    "",
    "Captions Studio will add (they are not in the pictures):",
    ...(caps.length ? caps.map((c) => `  ${c.from}s to ${c.to}s: ${c.text}`) : ["  none"]),
    "",
    "Sounds set in Studio for this scene:",
    ...(scene.sounds.length ? scene.sounds.map((s) => `  ${s.start}s: ${s.name} (${s.kind}), file ${s.file.name}`) : ["  none"]),
    ...(scene.music ? [`  scene music: ${scene.music.file.name}`] : []),
  ];
  return lines.join("\n");
}

export const PACK_README = `VIDEO AI PACK
=============
One folder per scene, in film order. Each folder has:
  start.png   the first frame, built in Studio (approved characters and room, no captions)
  end.png     the last frame, where the characters finish
  prompt.txt  a motion prompt to paste in
  notes.txt   length, captions and sounds for that scene

How to use it
1. In Higgsfield or Google Flow, start an image-to-video clip (vertical 9:16).
2. Upload start.png as the start frame, and paste prompt.txt as the prompt. Pick the length in notes.txt.
3. Turn the tool's own sound OFF. Voices, effects and music are added from Studio.
4. Try ONE scene first and check that the faces, clothes and the star or watch details did not change before spending more credits.

Join the clips and add captions in an editor (CapCut, DaVinci Resolve). Studio cannot import finished clips yet.
`;

export const packFolder = (i: number, name: string): string => `${String(i + 1).padStart(2, "0")}-${name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 40) || "scene"}`;
