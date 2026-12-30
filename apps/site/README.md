# Intloom website

Rspress serves the homepage, Loom catalog, case studies and documentation in English and Chinese. Chinese routes start with `/zh/`.

Run these commands from the repository root.

```sh
bun run --cwd apps/site dev
bun run --cwd apps/site typecheck
bun run --cwd apps/site test
bun run --cwd apps/site preview
```

## Where to edit

- **Homepage** — `content/home.ts` holds bilingual copy and CLI commands. The hero shows the `npx` command for Hello Loom. The CLI section pairs installation instructions with two ways to run Meeting Notes. Hover over or select a mode description to switch the terminal view. The controls above the terminal select the same modes. The command demo passes a transcript from the current directory with `--file`. It assumes both `default` and `reasoning` models are configured. The CLI and Kernel labels come from their respective package manifests.
- **Components** — `src/home/` owns the capability panels, diagrams, CLI demo, Studio splash screen and coding agent example. The hero animation lives in `packet-loom.ts`. Shared layout, header, typography and link styles live in `src/styles/`.
- **Copy controls** — `src/components/copy-button.tsx` handles homepage commands, the editable prompt and documentation code blocks. Only the prompt button displays its label. A check mark confirms success. If copying fails, an X appears and the text stays selected. `src/components/code-button-group.tsx` keeps the Rspress wrap control and excludes line numbers and `.rp-copy-ignore` content from copied code.
- **Loom catalog** — `data/looms.yaml` describes each Loom’s inputs, outputs, operations, setup, privacy and requirements. Give model and network requirements once for the whole Loom or separately for every operation. For workspace examples, list each component type once and link to the local guide. The build reads `examples/<id>/package.json` and checks for a public `@intloom/` package. For external Looms, check the package and guide at a specific commit, then record the repository, full commit, package name, version and availability under `source`. The site links to the README at that commit.
- **Case studies** — Each file in [data/cases/](data/cases/) supplies a bilingual article, its index entry and its links from the catalog. Edit shared interface labels in `content/cases.ts` and `content/catalog.ts`.
- **Search** — `config/search.ts` maps the custom pages to Rspress index entries in each language. Keep section IDs stable across languages. The catalog search and site index use the same descriptions from `content/catalog.ts`. Add new data files to `indexInputs` in `rspress.config.ts` so cached builds update the search index URL.

The search dialog initializes Rspress `PageSearcher` directly to report download errors and let readers retry. The Bun patch in `patches/` assigns a match at a section boundary to the new heading. When upgrading Rspress, check the deep imports and run the search and browser tests without the patch first. Remove it when the upstream implementation passes the exact-heading checks.

## Add a case study

Set `showCaseLinks` in [content/cases.ts](content/cases.ts) to `true` and rebuild to show cases in the header, Loom catalog and site search. With it set to `false`, the index, articles, step links and `/looms?tab=cases#<loomId>` still work by URL in both languages. These pages remain public.

1. Copy [wiki-saved-answers.yaml](data/cases/wiki-saved-answers.yaml) to `data/cases/<slug>.yaml`. Use lowercase letters, digits and single hyphens. The filename determines both `/cases/<slug>` and `/zh/cases/<slug>`. The index follows filename order. Files ending in `.draft.yaml` are excluded from the pages and search. Keep private data, raw transcripts and logs out of the repository.
2. Set `loomId` to the entry’s `id` in [looms.yaml](data/looms.yaml). Any number of articles can share an ID. The catalog builds its list from the articles and hides the Cases tab when none match. Keep `version` at the tested version when the catalog advances.
3. Write the reader’s question in `title`, the situation in `intro`, a short index entry in `summary` and the limits of the comparison in `scope`. Supply `en` and `zh` for the copy. Describe the comparison in `conditions.summary` and use optional `conditions.details` for the expandable method.
4. Put the main scenario first in `scenarios`. Give each a name, context, optional questions and ordered `stages`. Each stage has a title, common `input`, and the observed outcomes in `plain` and `loom`. An optional `change` explains a before-and-after result. Keep scenario and stage IDs unique and stable within the article so links like `#b-update` keep working.
5. Set `resultsTitle` and add one row per measure to `results`. Use localized values or a quoted string for a shared number. Mark at most one row `featured: true` to repeat that comparison in the catalog, index and article header. Set `featuredStage` to a stage ID for a direct link. End with `closingTitle` and a list of `conclusion` choices for each scenario. The last choice opens by default.

[config/cases.ts](config/cases.ts) validates the documents during the build. Run `bun run verify:site` from the repository root. Check both languages in the preview, including the catalog link at `/looms?tab=cases#<loomId>`, the step link and the return to `/looms?tab=use#<loomId>`. The catalog keeps its search in `q`.

## Documentation

`config/outline.ts` defines eight chapters and the reading order for both languages. Each chapter links directly to articles. In long chapters, `{ topicStart: "cli/commands/basics" }` adds space above a link. Entries are relative to `docs/` without the `.md` extension. `README` opens at `/docs/`. The sidebar uses the first heading as the link label, or “Overview” when it matches the chapter title. `config/docs.ts` rejects missing, duplicate or unlisted articles. Authoring and maintenance documents and the CLI, example and package READMEs keep their URLs and share a separate sidebar.

The chapter title stays visible as its articles scroll past. Readers can collapse any chapter, including the one they’re reading. Opening another article reveals its chapter and keeps manually opened chapters expanded.

When adding an article:

1. Write the English source in `docs/` and its translation at the same path under `i18n/zh/`. Give both versions the same heading IDs (`{#start}`) and heading levels.
2. Link to the new article from a related article so readers can reach it from the documentation homepage by following links in the text. Use relative Markdown links in English (`/docs/` for the documentation homepage) and site paths starting with `/zh/` in Chinese. Link to the same destinations and fragments in the same order.
3. Add the article to the outline. Update the chapter counts in `test/site.test.mjs` when the outline changes.

For both articles and supplementary documents, keep paragraphs, lists, quotations, tables, figures and code blocks in the same order under the corresponding headings. The translation test compares the rendered structure, the set of inline code terms under each heading, link destinations and the original fenced code blocks. Review the wording in both languages separately.

### Coding agent Skill

`src/home/DevelopLoom.tsx` pairs the install command with an editable prompt. The prompt stays in the browser until the reader copies it. The tool logos rotate while visible and respect the local pause button, site motion control and reduced motion preference. Keep the SVGs and their sources together in `assets/coding-agents/`.

Edit the English [loom-develop directory](../../skills/loom-develop/SKILL.md) for both GitHub and website installations. Link every reference from the entry. Use relative Markdown links within the Skill and public HTTPS URLs for other documentation. Keep the implementation status aligned with the CLI. Translate the pages under `i18n/zh/skills/loom-develop/` for readers of the website. Only the English entry carries Skill metadata.

`config/loom-develop.ts` emits `/SKILL.md` and `/skills/loom-develop/references/*.md` with absolute links for agents that read URLs. The archive at `/skills/loom-develop.tar.gz` contains the unmodified `SKILL.md` and `references/` at its root. The discovery index at `/.well-known/agent-skills/index.json` uses the entry metadata and a SHA-256 digest of that archive. Keep hidden files enabled for the `site-dist` upload. The homepage uses `npx skills add intloom.ai`; the [development guide](../../docs/develop/with-ai.md) covers explicit selection and manual installation.

### Documentation diagrams

Edit the bilingual labels and the wide and compact SVG layouts in `diagrams/`. Run `bun run --cwd apps/site diagrams` from the repository root to regenerate the SVG files under `docs/diagrams/` and `apps/site/i18n/zh/docs/diagrams/` and update the corresponding `<figure class="docs-diagram">` blocks. Keep the generated files with the Markdown so the images also work outside Rspress.

For a new diagram, register its article and drawing in `diagrams/generate.ts` and place `<figure class="docs-diagram"></figure>` at the intended position in both articles. The drawing description supplies the image’s alternative text. Check the connectors and labels in both languages, including tablet widths where the sidebar reduces the space for diagrams.

## Verification

`test` rebuilds the site and checks generated routes, reading order, links, search targets, catalog content, homepage commands, translation parity, online Markdown, Skill discovery and the archive. The archive check uses `tar`. To build only, run `bun run --cwd apps/site build`. Static assets go to `dist/`. For changes to the Skill, also run `node --test test/engineering/authoring-docs.test.mjs` from the repository root.

Run `verify:site` from the repository root for the same checks as CI. It checks formatting, the authoring docs and site types, then builds once and runs the static and browser tests on that build. The browser tests start a local preview. Install Playwright’s Chromium once, or set `CHROMIUM_EXECUTABLE_PATH` to a compatible browser executable and skip the first command. For just the browser suite and a fresh build, run `bun run --cwd apps/site test:browser`.

```sh
bun run --cwd apps/site playwright-core install --only-shell chromium
bun run verify:site
```

The browser suite covers search, keyboard focus, language changes, chapter toggles and article navigation, catalog history, mobile navigation, motion preferences and clipboard behavior. It checks the downloaded files against `dist/` in both languages. It simulates clipboard responses and never runs the commands shown on the site.

Set `INTLOOM_BROWSER_DIAGNOSTICS` to an absolute directory to capture failed pages. CI keeps the separate `browser-diagnostics` artifact for five days. Each failed page includes search state, network paths and timings, a screenshot and a Playwright trace. Traces include local page content and requests. Use only public fixtures and review captures before sharing them.

## Deployment

When website inputs change, `CI · Quick Checks` runs the static and browser tests against one build and uploads `dist/` as `site-dist` for same-repository PRs and `main` pushes. `Deploy · Website` uses the artifact ID from that successful run. The deployment scripts and `wrangler.jsonc` come from `main`.

Configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as **repository secrets** under **Settings → Secrets and variables → Actions**. The release workflow checks that both are present before regression and passes them explicitly to `Deploy · Website`. The deployment job uses the `preview` or `production` GitHub environment for deployment rules. A same-named environment secret overrides the repository value for that job. Only the Wrangler step receives the credentials as environment variables.

- An open PR targeting `main` gets a Cloudflare Worker preview and a `Site preview` commit status after verification. Fork PRs run the tests without deploying.
- A merged PR at the head of `main` can deploy independently when all public package versions in the checkout have published GitHub Releases. If any version is missing, the summary lists it and deployment stops without waiting. Keep documentation for unreleased behavior with the version change.
- Standalone `CI · Full Regression` runs test the site without deploying it. When npm packages are planned, [Release · Verify and Publish](../../releases/README.md#publish-a-batch) runs the same regression and passes its tested website artifact to `Deploy · Website` in the same run. An empty release plan skips deployment and leaves independent Quick Checks deployments unchanged. The website has no separate version bump.

Release deployment requires successful publication of every planned package and checks that each GitHub Release points to the verified commit. The deployment job checks the current PR or `main` head again after environment approval and has a separate 15-minute limit.

After deployment, `.github/scripts/verify-site.sh` compares the served homepages, documentation, quick starts, Loom catalogs, case indexes and articles, top-level JavaScript and CSS bundles, search indexes, Skill Markdown, discovery index and archive byte for byte with the original CI artifact. Production checks both the deployment URL and `https://intloom.ai`. PRs check only the preview URL.

Cloudflare can [serve different versions during propagation](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/). The job allows five minutes for two consecutive complete passes, five seconds apart. A failed request or mismatch resets the count. Check the URL, HTTP status, `cf-ray` and cache status in the log if verification fails. These checks sample the routes reachable from the runner. Run `bash .github/scripts/verify-site.sh http://127.0.0.1:8787` from the repository root for a single local check, or set `SITE_VERIFY_TIMEOUT=300` to use the deployment policy.

For a temporary [release deployment failure](../../releases/README.md#recover-a-failed-release), use **Re-run failed jobs** in the original release run while `main` is unchanged. A retry uses the original workflow revision.

To deploy the website independently, run [Deploy · Website](https://github.com/ole3021/intloom/actions/workflows/site-release.yml) on `main`. Enter the run ID of a successful **CI · Quick Checks** push or manual run at the current head of `main` with an unexpired `site-dist` artifact. Release and Full Regression run IDs are rejected. If there is no eligible build, run **CI · Quick Checks** manually on `main`; a successful run triggers website deployment automatically. Check the **Deploy site** job and its verification results. A separate deployment leaves the original release run's status unchanged.
