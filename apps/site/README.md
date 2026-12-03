# Intloom website

The Rspress site serves the English and Chinese homepage and Loom catalog. Both link to the current English documentation.

From the repository root:

```sh
bun run --cwd apps/site dev
bun run --cwd apps/site typecheck
bun run --cwd apps/site test
bun run --cwd apps/site preview
```

- **Homepage** — `content/home.ts` holds bilingual product copy. The CLI section shows how to install and run Looms with the published CLI, with separate links for the development checkout and its CLI guide. `src/home/packet-loom.ts` renders the Hero animation; homepage layout and responsive styles live in `src/styles/home*.css`.
- **Documentation** — edit the repository's `docs/` Markdown. Rspress renders these files, the linked package READMEs, CLI guide and example guides, and builds navigation and full-text search. The site exposes these sources through `config/docs.ts`.
- **Loom catalog** — edit `data/looms.yaml`. Each record has a stable ID, entry kind, guide link and bilingual descriptions of its purpose, input and output. The site validates the YAML during compilation.
- **Theme** — `src/components/site-header.tsx` supplies the navigation and search entry on every page. The shared header, search panel and documentation reading styles live in `src/styles/header.css`, `search.css` and `docs.css`; `tokens.css` owns shared colors, type and spacing.

The test command builds the site and checks its generated routes, links, search indexes and catalog. To build alone, run `bun run --cwd apps/site build`. The build writes static assets to `dist/`. Cloudflare deployment CI is paused.
