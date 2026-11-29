/** Help article shape, produced by build-help.cjs from docs/studio-help/*.md. */
export type HelpGroup = "start" | "marks" | "design" | "publish" | "data" | "troubleshooting";

export interface HelpLink {
  /** Glossary article key (studioGlossary.ts `article`), e.g. "marks/year". */
  key: string;
  /** Heading anchor inside the article, or "". */
  anchor: string;
}

export interface HelpArticle {
  id: string;
  title: string;
  group: HelpGroup | (string & {});
  order: number;
  summary: string;
  keywords: string[];
  links: HelpLink[];
  anchors: string[];
  /** Markdown body (front matter removed). */
  body: string;
  source: string;
}

/** Where to open: an article and optionally a heading. */
export interface HelpTarget {
  id: string;
  anchor?: string;
}
