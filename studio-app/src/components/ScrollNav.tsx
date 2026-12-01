/** Two small floating buttons (bottom-right) that jump to the very top or bottom of the page. */
export default function ScrollNav() {
  const top = () => window.scrollTo({ top: 0, behavior: "smooth" });
  const bottom = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  const cls = "btn-alt !px-3 !py-2 shadow-lg";
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 print:hidden" aria-label="Page navigation">
      <button type="button" className={cls} onClick={top} aria-label="Jump to top of page" title="Top">↑ Top</button>
      <button type="button" className={cls} onClick={bottom} aria-label="Jump to bottom of page" title="Bottom">↓ Bottom</button>
    </div>
  );
}
