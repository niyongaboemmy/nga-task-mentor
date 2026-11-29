/**
 * Make every results table fit its page: shrink the type step by step until
 * the table is no wider than the card (down to 6 px). Returns the tables that
 * still overflow, so an editor can suggest landscape. Call after layout.
 */
export function fitTables(root: HTMLElement | null): HTMLTableElement[] {
  const left: HTMLTableElement[] = [];
  if (!root) return left;
  root.querySelectorAll<HTMLTableElement>("table.res").forEach((t) => {
    t.style.fontSize = "";
    const box = t.parentElement?.clientWidth ?? 0;
    if (!box) return;
    let fs = parseFloat(getComputedStyle(t).fontSize) || 10;
    let guard = 0;
    while (t.scrollWidth > box + 1 && fs > 6 && guard++ < 40) {
      fs -= 0.25;
      t.style.fontSize = `${fs}px`;
    }
    if (t.scrollWidth > box + 1) left.push(t);
  });
  return left;
}
