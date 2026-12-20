# Intloom website

Rspress serves the homepage, Loom catalog and documentation in English and Chinese. Chinese routes start with `/zh/`.

Run these commands from the repository root.

```sh
bun run --cwd apps/site dev
bun run --cwd apps/site typecheck
bun run --cwd apps/site test
bun run --cwd apps/site preview
```

## Where to edit

- **Homepage** — `content/home.ts` holds bilingual copy and CLI commands. The hero previews Hello Loom through `npx`. The CLI section pairs installation instructions with two ways to run Meeting Notes. Hover over or select a mode description to switch the terminal view. The controls above the terminal select the same modes. The command preview uses the npm package name and passes a transcript from the current directory with `--file`. It assumes a compatible Meeting Notes build and a configured model. The CLI version label comes from its manifest. Verify both npm releases together before removing the preview notice.
- **Components** — `src/home/` owns the capability panels, diagrams, CLI demo and Studio splash screen. The hero animation lives in `packet-loom.ts`. Shared layout, header, typography and link styles live in `src/styles/`.
- **Loom catalog** — `data/looms.yaml` defines the components used by each listing, its model requirement, input, output and guide. List each component type once, including Skills and Code tools. At build time `config/catalog.ts` reads `examples/<id>/package.json` and requires an `@intloom/` name and `private: false`. The URL stores the query in `q` and the open entry in the fragment.
- **Search** — `config/search.ts` maps the custom pages to Rspress index entries in each language. Keep section IDs stable across languages. The catalog search and site index use the same descriptions from `content/catalog.ts`. Add new data files to `indexInputs` in `rspress.config.ts` so cached builds update the search index URL.
- **Documentation** — `config/docs.ts` reads the repository’s `docs/` Markdown and the CLI, example and package READMEs. Update the matching file under `i18n/zh/` with each source change. Keep code blocks identical, use explicit heading IDs such as `{#run-a-loom}` to match English anchors, and link to translated pages with absolute paths starting with `/zh/`. The sidebar in `src/components/docs-sidebar.tsx` keeps the current group open and tracks manual toggles separately.

## Verification

`test` rebuilds the site and checks generated routes, links, search targets, catalog content, homepage commands and the translated guides’ heading IDs and code examples. To build only, run `bun run --cwd apps/site build`. Static assets go to `dist/`.

Run the browser suite separately. It rebuilds the site and starts a local preview for the tests. Install Playwright’s Chromium once, or set `CHROMIUM_EXECUTABLE_PATH` to a compatible browser executable and skip the first command.

```sh
bun run --cwd apps/site playwright-core install chromium
bun run --cwd apps/site test:browser
```

The browser suite covers search, keyboard focus, language changes, sidebar state, catalog history, mobile navigation, motion preferences and clipboard behavior. It simulates clipboard responses and never runs the commands shown on the site.
