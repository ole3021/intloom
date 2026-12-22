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

- **Homepage** — `content/home.ts` holds bilingual copy and CLI commands. The hero shows the `npx` command for Hello Loom. The CLI section pairs installation instructions with two ways to run Meeting Notes. Hover over or select a mode description to switch the terminal view. The controls above the terminal select the same modes. The command demo passes a transcript from the current directory with `--file`. It assumes both `default` and `reasoning` models are configured. The CLI and Kernel labels come from their respective package manifests.
- **Components** — `src/home/` owns the capability panels, diagrams, CLI demo and Studio splash screen. The hero animation lives in `packet-loom.ts`. Shared layout, header, typography and link styles live in `src/styles/`.
- **Loom catalog** — `data/looms.yaml` defines the components used by each listing, its model requirement, input, output and guide. List each component type once, including Skills and Code tools. At build time `config/catalog.ts` reads `examples/<id>/package.json` and requires an `@intloom/` name and `private: false`. The URL stores the query in `q` and the open entry in the fragment.
- **Search** — `config/search.ts` maps the custom pages to Rspress index entries in each language. Keep section IDs stable across languages. The catalog search and site index use the same descriptions from `content/catalog.ts`. Add new data files to `indexInputs` in `rspress.config.ts` so cached builds update the search index URL.

The search dialog initializes Rspress `PageSearcher` directly to report download errors and let readers retry. The Bun patch in `patches/` assigns a match at a section boundary to the new heading. When upgrading Rspress, check the deep imports and run the search and browser tests without the patch first. Remove it when the upstream implementation passes the exact-heading checks.

## Documentation

`config/outline.ts` defines eight chapters and the reading order for both languages. Each chapter links directly to articles. In long chapters, `{ topicStart: "cli/commands/basics" }` adds space above a link. Entries are relative to `docs/` without the `.md` extension. `README` opens at `/docs/`. The sidebar uses the first heading as the link label, or “Overview” when it matches the chapter title. `config/docs.ts` rejects missing, duplicate or unlisted articles. Authoring and maintenance documents and the CLI, example and package READMEs keep their URLs and share a separate sidebar.

The chapter title stays visible as its articles scroll past. Readers can collapse any chapter, including the one they’re reading. Opening another article reveals its chapter and keeps manually opened chapters expanded.

When adding an article:

1. Write the English source in `docs/` and its translation at the same path under `i18n/zh/`. Give both versions the same heading IDs (`{#start}`) and heading levels.
2. Link to the new article from a related article so readers can reach it from the documentation homepage by following links in the text. Use relative Markdown links in English (`/docs/` for the documentation homepage) and site paths starting with `/zh/` in Chinese. Link to the same destinations and fragments in the same order.
3. Add the article to the outline. Update the chapter counts in `test/site.test.mjs` when the outline changes.

For both articles and supplementary documents, keep paragraphs, lists, quotations, tables, figures and code blocks in the same order under the corresponding headings. The translation test compares the rendered structure, the set of inline code terms under each heading, link destinations and the original fenced code blocks. Review the wording in both languages separately.

`config/authoring.ts` builds two English downloads from `docs/loom-authoring/SKILL.md` and the files it links under `references/`. The single `/loom-authoring.md` combines the sections and rewrites internal links to heading anchors. `/loom-authoring.tar.gz` preserves the `loom-authoring/` Skill directory. External documentation links use the site's `GITHUB_SHA` in Actions. Local builds fall back to a published GitHub tag. Verify the tag and linked sections before changing the fallback. GitHub includes the text of `{#id}` in its heading anchors. Keep the implementation status version aligned with the CLI. The AI development guide and technical reference index use native links with `download` so the browser saves both formats.

### Documentation diagrams

Edit the bilingual labels and the wide and compact SVG layouts in `diagrams/`. Run `bun run --cwd apps/site diagrams` from the repository root to regenerate the SVG files under `docs/diagrams/` and `apps/site/i18n/zh/docs/diagrams/` and update the corresponding `<figure class="docs-diagram">` blocks. Keep the generated files with the Markdown so the images also work outside Rspress.

For a new diagram, register its article and drawing in `diagrams/generate.ts` and place `<figure class="docs-diagram"></figure>` at the intended position in both articles. The drawing description supplies the image’s alternative text. Check the connectors and labels in both languages, including tablet widths where the sidebar reduces the space for diagrams.

## Verification

`test` rebuilds the site and checks generated routes, reading order, links, search targets, catalog content, homepage commands, translation parity and both downloads. The archive check uses `tar`. To build only, run `bun run --cwd apps/site build`. Static assets go to `dist/`. For changes to the authoring material, also run `node --test test/engineering/authoring-docs.test.mjs` from the repository root.

Run `verify:site` from the repository root for the same checks as CI. It checks formatting, the authoring docs and site types, then builds once and runs the static and browser tests on that build. The browser tests start a local preview. Install Playwright’s Chromium once, or set `CHROMIUM_EXECUTABLE_PATH` to a compatible browser executable and skip the first command. For just the browser suite and a fresh build, run `bun run --cwd apps/site test:browser`.

```sh
bun run --cwd apps/site playwright-core install --only-shell chromium
bun run verify:site
```

The browser suite covers search, keyboard focus, language changes, chapter toggles and article navigation, catalog history, mobile navigation, motion preferences and clipboard behavior. It checks the downloaded files against `dist/` in both languages. It simulates clipboard responses and never runs the commands shown on the site.

Set `INTLOOM_BROWSER_DIAGNOSTICS` to an absolute directory to capture failed pages. CI keeps the separate `browser-diagnostics` artifact for five days. Each failed page includes search state, network paths and timings, a screenshot and a Playwright trace. Traces include local page content and requests. Use only public fixtures and review captures before sharing them.

## Deployment

When website inputs change, `CI · Verify` runs the static and browser tests against one build and uploads `dist/` as `site-dist` for same-repository PRs and `main` pushes. `Deploy · Website` uses the artifact ID from that successful run. The deployment scripts and `wrangler.jsonc` come from `main`. Configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the `preview` and `production` GitHub environments.

- An open PR targeting `main` gets a Cloudflare Worker preview and a `Site preview` commit status after verification. Fork PRs run the tests without deploying.
- A merged PR on the current `main` deploys to production. When the same CI run includes an npm candidate, deployment [waits for its planned releases](../../releases/README.md#ci-and-first-time-setup) at that commit. Documentation-only builds can deploy independently. No website version bump is required.

The deployment summary lists verified and pending releases. If releases are missing and `NPM_PUBLISH_ENABLED` is off, or a matching publisher fails or is cancelled, deployment stops. A newer manual recovery for the same package and CI run takes precedence over the failed group run. [Recover missing releases](../../releases/README.md#recover-a-failed-release) before retrying deployment. The deployment job has a separate 15-minute limit.

After deployment, `.github/scripts/verify-site.sh` compares the served homepages, documentation, quick starts, Loom catalogs, search indexes and authoring downloads to `dist/`. Run `bash .github/scripts/verify-site.sh http://127.0.0.1:8787` from the repository root to check a local Wrangler server.

To retry production, dispatch `Deploy · Website` from `main` with the successful `CI · Verify` run ID. It must still match the head of `main` and have an unexpired website artifact. Resolve any missing npm releases first.
