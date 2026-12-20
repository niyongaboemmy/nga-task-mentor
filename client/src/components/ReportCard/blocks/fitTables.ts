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
    for (const th of scoreHeads(t)) th.style.width = "";
    const box = t.parentElement?.clientWidth ?? 0;
    if (!box) return;
    let fs = parseFloat(getComputedStyle(t).fontSize) || 10;
    let guard = 0;
    while (t.scrollWidth > box + 1 && fs > 6 && guard++ < 40) {
      fs -= 0.25;
      t.style.fontSize = `${fs}px`;
    }
    if (t.scrollWidth > box + 1) left.push(t);
    equalScoreColumns(t);
  });
  return left;
}

/** The header cell of each score column (FA, IA, CA, TO… of every term and the year): not the subject, weight, code, comment or teacher columns. */
const scoreHeads = (t: HTMLTableElement): HTMLTableCellElement[] =>
  [...t.querySelectorAll<HTMLTableCellElement>("thead th[data-col]")].filter((th) => {
    const col = th.dataset.col || "";
    return th.colSpan === 1 && !col.startsWith("leading:") && !th.classList.contains("cmt") && !th.classList.contains("tch") && !th.classList.contains("ne");
  });

/**
 * Give every score column the same width, so the marks line up as an even
 * grid whatever each column holds. The columns keep the room they had between
 * them (their average), as a share of the table, so print scales with it.
 */
export function equalScoreColumns(t: HTMLTableElement): void {
  const heads = scoreHeads(t);
  for (const th of heads) th.style.width = "";
  if (heads.length < 2) return;
  const total = t.getBoundingClientRect().width;
  if (!total) return;
  const share = heads.reduce((a, th) => a + th.getBoundingClientRect().width, 0) / heads.length;
  const pct = `${((share / total) * 100).toFixed(3)}%`;
  for (const th of heads) th.style.width = pct;
}
