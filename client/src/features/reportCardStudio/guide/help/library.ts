/**
 * The help library: loads the generated article index lazily (it is a
 * separate chunk, so the Studio does not pay for it until Help opens),
 * resolves glossary "Learn more" keys to articles, and searches.
 */
import type { HelpArticle, HelpTarget } from "./types";
import { plainText } from "./markdown";

export const GROUP_ORDER = ["start", "marks", "design", "publish", "data", "troubleshooting"];

/** Studio step id → help group, for contextual links. */
export const STEP_GROUP: Record<string, string> = { start: "start", marks: "marks", design: "design", publish: "publish" };

/** Studio step id → the article that explains it. */
export const STEP_ARTICLE: Record<string, string> = { start: "getting-started", marks: "marks", design: "design", publish: "publishing" };

/** Selection type → article and heading. */
export const SELECTION_ARTICLE: Record<string, HelpTarget> = {
  block: { id: "design", anchor: "sections" },
  column: { id: "design", anchor: "columns" },
  line: { id: "lines", anchor: "lines" },
  cell: { id: "marks", anchor: "explain" },
  text: { id: "getting-started", anchor: "on-card" },
};

export interface HelpLibrary {
  articles: HelpArticle[];
  byId: Map<string, HelpArticle>;
  /** Glossary article key → target. */
  byKey: Map<string, HelpTarget>;
  /** Lower-cased search text per article id. */
  text: Map<string, string>;
}

let cache: HelpLibrary | null = null;
let pending: Promise<HelpLibrary> | null = null;

function build(articles: HelpArticle[]): HelpLibrary {
  const sorted = [...articles].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.order - b.order || a.title.localeCompare(b.title));
  const byId = new Map(sorted.map((a) => [a.id, a]));
  const byKey = new Map<string, HelpTarget>();
  const text = new Map<string, string>();
  for (const a of sorted) {
    for (const l of a.links) byKey.set(l.key, { id: a.id, anchor: l.anchor || undefined });
    text.set(a.id, plainText(a.body).toLowerCase());
  }
  return { articles: sorted, byId, byKey, text };
}

export function peekLibrary(): HelpLibrary | null {
  return cache;
}

export function loadLibrary(): Promise<HelpLibrary> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = import("./articles.generated")
      .then((m) => (cache = build(m.HELP_ARTICLES)))
      .catch((e) => {
        pending = null;
        throw e;
      });
  }
  return pending;
}

/**
 * Turns a request into a target: an article id ("marks"), "id#anchor", or a
 * glossary article key ("marks/year"). Unknown → null.
 */
export function resolveTarget(lib: HelpLibrary, ref: string | HelpTarget): HelpTarget | null {
  if (typeof ref !== "string") return lib.byId.has(ref.id) ? ref : null;
  const [id, anchor] = ref.split("#");
  if (lib.byId.has(id)) return { id, anchor: anchor || undefined };
  const viaKey = lib.byKey.get(id);
  if (viaKey) return anchor ? { id: viaKey.id, anchor } : viaKey;
  return null;
}

export interface SearchHit {
  article: HelpArticle;
  score: number;
  snippet: string;
}

/** Every query word must match; title and keywords weigh more than body text. */
export function searchLibrary(lib: HelpLibrary, query: string): SearchHit[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: SearchHit[] = [];
  for (const a of lib.articles) {
    const title = a.title.toLowerCase();
    const kw = a.keywords.join(" ").toLowerCase();
    const summary = a.summary.toLowerCase();
    const body = lib.text.get(a.id) || "";
    let score = 0;
    let all = true;
    for (const w of words) {
      const s = (title.includes(w) ? 6 : 0) + (kw.includes(w) ? 4 : 0) + (summary.includes(w) ? 2 : 0) + (body.includes(w) ? 1 : 0);
      if (!s) {
        all = false;
        break;
      }
      score += s;
    }
    if (!all) continue;
    hits.push({ article: a, score, snippet: snippetFor(body, words[0], a.summary) });
  }
  return hits.sort((x, y) => y.score - x.score || x.article.title.localeCompare(y.article.title));
}

function snippetFor(body: string, word: string, fallback: string): string {
  const at = body.indexOf(word);
  if (at < 0) return fallback;
  const start = Math.max(0, body.lastIndexOf(" ", Math.max(0, at - 50)) + 1);
  const end = Math.min(body.length, at + 90);
  const s = body.slice(start, end).trim();
  return `${start > 0 ? "…" : ""}${s.charAt(0).toUpperCase()}${s.slice(1)}${end < body.length ? "…" : ""}`;
}
