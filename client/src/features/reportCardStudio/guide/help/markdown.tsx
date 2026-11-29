/* eslint-disable react-refresh/only-export-components -- the renderer and its parsing helpers belong together */
/**
 * A small, safe Markdown renderer for the help articles: builds React
 * elements (never HTML strings), so article text cannot inject markup.
 * Supports what docs/studio-help/README.md documents: ## / ### headings with
 * {#anchor}, paragraphs, - and 1. lists, > notes, pipe tables, **bold**,
 * *italic*, `code`, [links](...) and bare help:<id>#anchor references.
 */
import type { ReactNode } from "react";
import type { HelpTarget } from "./types";

export interface MarkdownLinks {
  /** Open another article (help:<id>#anchor). */
  onNavigate: (target: HelpTarget) => void;
  /** Title of an article id, or null when it does not exist. */
  titleOf: (id: string) => string | null;
}

type Block =
  | { kind: "h"; level: 2 | 3; text: string; anchor?: string }
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "note"; text: string }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "code"; text: string };

const HEADING = /^(#{2,3})\s+(.*?)\s*(?:\{#([a-z0-9-]+)\})?\s*$/;

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push({ kind: "code", text: buf.join("\n") });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      out.push({ kind: "h", level: h[1].length === 2 ? 2 : 3, text: h[2], anchor: h[3] });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push({ kind: "table", head, rows });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const re = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i])) {
        let item = lines[i++].replace(re, "");
        // Indented continuation lines belong to the item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !re.test(lines[i])) item += ` ${lines[i++].trim()}`;
        items.push(item);
      }
      out.push({ kind: ordered ? "ol" : "ul", items });
      continue;
    }
    if (line.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) buf.push(lines[i++].replace(/^>\s?/, ""));
      out.push({ kind: "note", text: buf.join(" ") });
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i]) && !lines[i].startsWith(">") && !lines[i].startsWith("```") && !/^\s*\|/.test(lines[i])) buf.push(lines[i++].trim());
    out.push({ kind: "p", text: buf.join(" ") });
  }
  return out;
}

function parseHelpHref(href: string): HelpTarget | null {
  const m = /^help:([a-z0-9/-]+)(?:#([a-z0-9-]+))?$/.exec(href);
  return m ? { id: m[1], anchor: m[2] } : null;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))|(help:[a-z0-9/-]+(?:#[a-z0-9-]+)?)/g;

export function renderInline(text: string, links: MarkdownLinks, keyBase = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const tok = m[0];
    const key = `${keyBase}-${n++}`;
    if (m[1]) out.push(<code key={key}>{tok.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{renderInline(tok.slice(2, -2), links, key)}</strong>);
    else if (m[3]) out.push(<em key={key}>{renderInline(tok.slice(1, -1), links, key)}</em>);
    else if (m[4]) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)!;
      out.push(linkNode(lm[2], renderInline(lm[1], links, key), links, key));
    } else if (m[5]) {
      const target = parseHelpHref(tok);
      const title = target ? links.titleOf(target.id) : null;
      out.push(target && title ? linkNode(tok, title, links, key) : tok);
    }
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function linkNode(href: string, label: ReactNode, links: MarkdownLinks, key: string): ReactNode {
  const target = parseHelpHref(href);
  if (target) {
    if (!links.titleOf(target.id)) return <span key={key}>{label}</span>;
    return (
      <button key={key} type="button" className="rcg-link" onClick={() => links.onNavigate(target)}>
        {label}
      </button>
    );
  }
  if (/^https?:\/\//.test(href))
    return (
      <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="rcg-link">
        {label}
      </a>
    );
  return <span key={key}>{label}</span>;
}

/** Renders an article body. Heading ids are prefixed so they stay unique in the page. */
export function Markdown({ source, links, idPrefix }: { source: string; links: MarkdownLinks; idPrefix: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="rcg-md">
      {blocks.map((b, i) => {
        const k = `b${i}`;
        switch (b.kind) {
          case "h": {
            const id = b.anchor ? `${idPrefix}${b.anchor}` : undefined;
            return b.level === 2 ? (
              <h3 key={k} id={id} data-anchor={b.anchor} tabIndex={-1}>
                {renderInline(b.text, links, k)}
              </h3>
            ) : (
              <h4 key={k} id={id} data-anchor={b.anchor} tabIndex={-1}>
                {renderInline(b.text, links, k)}
              </h4>
            );
          }
          case "p":
            return <p key={k}>{renderInline(b.text, links, k)}</p>;
          case "ul":
            return (
              <ul key={k}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it, links, `${k}-${j}`)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={k}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it, links, `${k}-${j}`)}</li>
                ))}
              </ol>
            );
          case "note":
            return (
              <p key={k} className="rcg-note">
                {renderInline(b.text, links, k)}
              </p>
            );
          case "code":
            return (
              <pre key={k}>
                <code>{b.text}</code>
              </pre>
            );
          case "table":
            return (
              <div key={k} className="rcg-table">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col">
                          {renderInline(c, links, `${k}-h${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, x) => (
                          <td key={x}>{renderInline(c, links, `${k}-${j}-${x}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}

/** Plain text of a body, for search and snippets. */
export function plainText(src: string): string {
  return src
    .replace(/\{#[a-z0-9-]+\}/g, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/help:[a-z0-9/-]+(#[a-z0-9-]+)?/g, "")
    .replace(/[#>*`|]/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
