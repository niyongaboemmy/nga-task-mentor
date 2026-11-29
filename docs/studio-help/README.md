# Report Card Studio help articles

These files are the in-app help of the Report Card Studio (the ? Help drawer).
The client bundles them at build time through a generated index:

```
node client/src/features/reportCardStudio/guide/help/build-help.cjs          # write the index
node client/src/features/reportCardStudio/guide/help/build-help.cjs --check  # CI: fail if out of date
```

Run the build after every change here. `README.md` is not an article.

## Article format

Each article starts with front matter, one `key: value` per line:

| Key | Meaning |
|---|---|
| `id` | Unique article id, lowercase, `a-z0-9-/` (used in links: `help:<id>#anchor`) |
| `title` | Title in the list and the article header |
| `group` | `start`, `marks`, `design`, `publish`, `data` or `troubleshooting` |
| `order` | Sort order inside the group |
| `summary` | One sentence for the list and search results |
| `keywords` | Comma-separated extra search words |
| `links` | Comma-separated `glossary-article-key#anchor` pairs: the info icons whose "Learn more" opens this article at that heading |

Headings take an explicit anchor: `## Class average {#class-average}`.
Links to other articles use `help:<id>` or `help:<id>#anchor`.

Supported Markdown: `##` / `###` headings, paragraphs, `-` and `1.` lists,
`> ` notes, pipe tables, `**bold**`, `*italic*`, `` `code` `` and links.
No raw HTML (it is shown as text).

## Writing rules

- Plain words, short sentences, active voice. Say what to click.
- English only for now; keep each article self-contained so it can be translated.
- Never use real learner, staff or school names. Use invented ones.
