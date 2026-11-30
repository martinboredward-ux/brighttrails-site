/** A gold step code (1A, 2C ...) with a title. Put one above each card so the order reads straight down the screen. */
export default function StepBanner({ code, title, hint, id }: { code: string; title: string; hint?: string; id?: string }) {
  return (
    <div id={id} className="scroll-mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-forest px-3 py-2 text-cream">
      <span className="min-w-9 rounded bg-sun px-2 py-0.5 text-center text-xs font-extrabold text-onsun">{code}</span>
      <span className="text-sm font-bold">{title}</span>
      {hint && <span className="text-xs opacity-80">{hint}</span>}
    </div>
  );
}
