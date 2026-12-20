# Website — approved homepage reference

## Scope and provenance

This specification is grounded in the final approved design conversation and the standalone homepage delivered with it. It is not evidence that `apps/site` has already been updated. The bundled source is a self-contained integration reference, not a replacement for the current router or business data. Inspect the real source before implementation. Preserve the current site's public features, localization, routing, search, setup instructions, release metadata and Loom inventory.

## First viewport

1. Use the same header and outer rails as the catalog and docs, without an extra homepage frame. Include the original logo, [ looms ], [ docs ], search, a language button and github ↗. A thin green underline identifies the current section. On bilingual pages the button shows the language it will switch to: `{中}` on English pages and `{EN}` on Chinese pages. Switch in place and keep the braces stationary. On English-only docs show a disabled `EN`. Use truthful release/development status beneath the nav only if current source warrants it.
2. One large, left-aligned headline: `An AI-native framework for`. Allow it to wrap naturally on narrow screens.
3. A flush-left continuation at the same size and color, with a deliberate two-line break for each rotating ending:
   - Use the localized phrases in `apps/site/content/home.ts` for the three rotating endings.
   - Only the green verb slides vertically. Keep the shared ending and command in place. Use a 2.9s cycle and 520ms slide. Expose the full non-rotating sentence to assistive technology; render it visually under reduced motion.
4. Left-aligned copyable command below the subtitle:
   - `$` prompt, `npx intloom run @intloom/hello-loom` command, icon-only Tabler copy button with an accessible name. On successful copy, briefly show a green check in the same space.
   - Copy exactly the command, without the prompt. Show the checked icon only after success, with no error popup. Confirm the package/command against the current repository or registry before calling it verified.
   - Place the localized `heroHint` directly above the command and the supporting statement at the lower right. The metadata row begins with a green square followed by `FIG.01 /` and the current kernel version and ends with the motion control. The green ticker follows this row directly.
5. The [Packet Loom background](motion.md) extends behind the title, subtitle and command. Scattered squares gather around the pointer anywhere in the Hero and form the striped mark when it rests. Keep the field dark enough to preserve reading hierarchy.
6. The localized `ticker` from `apps/site/content/home.ts` sits at the bottom of the first viewport on sufficiently tall devices. Expose a single static accessible text equivalent and support stopping motion. Allow scrolling on short screens so the heading and command stay visible.

## Information architecture

Use `apps/site/src/home/Home.tsx` for the section order and `apps/site/content/home.ts` for localized copy. A short, muted diagonal hatch sits to the left of each chapter number. The table below describes the older standalone reference.

| Section | Purpose / implementation |
|---|---|
| 01 The Operating Principle | Explain how agents, code and optional workflow work together in reusable outcome-driven Looms. Strong editorial statement, concise explanation, composition/outcome/reuse symbols. |
| 02 What Makes a Loom | Preserve interactive Compose, Guide, Verify, Track, Reuse capability explorer. On selection, update explanation, diagram and example; not just a cosmetic active state. |
| 03 Intloom CLI | Installation/setup, supported package-manager selector where applicable, actual docs, copyable commands, example input and result. Simulated output must be explicitly identified. |
| 04 Loom Packages | Show actual available Looms from the current data source. Use index/list structure and optional input/outcome disclosures. Presentation, software development, and photo editing in standalone are illustrative examples, not evidence of released packages. |
| 05 Create a Loom | Explain how to turn expertise into a capability; link authoring guides. Show actual package layout or accurate examples, avoid implying every Loom requires agents or workflows. |
| 06 Studio | Show supported execution environments, actual product UI where available, and real download/release links. Concepts labeled as such. |
| Closing/footer | Concise brand sign-off, useful links, real version/release information if applicable, back-to-top anchor. |

Clear product narrative: what Intloom is → how Looms work → try it → use/create a capability. Avoid flattening the site into an empty art page, duplicative copy, or a grid of generic marketing promises. Keep headline approachable for nontechnical users; implementation detail is progressive disclosure.

## Approved sign-off and Loom catalog

- Set `STAY IN THE LOOM` in bold capitals with `THE LOOM` and the square stop in green. Keep the title and links aligned at the bottom. The links use the shared bracket style without underlines and wrap when space runs out.
- Keep catalog search beside the introduction on wide screens and below it on narrow screens. Emphasize the title and Loom names over row numbers and package names. Hover and keyboard focus tint the row green and add a thin green leading edge. Keep the visible keyboard outline. The highlight belongs to the row; omit any sliding gray layer.

## Functional preservation

- Reuse current Search/SectionLabel/Link/CLI setup/Loom index/Studio components and data when available; don't rewrite the product behind the design.
- Localize with the actual existing system. English is the reference copy; other locales may require new line wrapping.
- Keep docs and Looms routes functional. The reference's homepage-only search is not a replacement for full-site search.
- Verify every release/download link and command. Do not infer current versions from a prior public site or prototype.
- Use the real Tabler library with project conventions. Replace the prototype's illustrative icons and approximate logo polygons with authoritative assets.
- Diagrams explain the relevant behavior; do not present a conceptual pipeline as a guaranteed execution graph for every Loom.
- Implement appropriate keyboard tab navigation, native disclosure, focus restoration, real loading/empty/error states and copy feedback.

## Reference implementation

`../assets/homepage-reference/` contains the exact reference `index.html`, `styles.css`, `hero-motion.js`, `site.js` and integration README. Use these for visual matching and porting; scope style changes to the target pages and extract shared components only where warranted. To inspect the reference, serve it over a local HTTP server. The source is standalone HTML/CSS/JS, not a framework-specific project component or patch.

Visual snapshots in `../assets/visual-reference/` show ambient, assembled, full-page, and mobile states. Read the code for behavior that screenshots cannot capture. The approved interaction is the priority; keep screenshot-specific sizing flexible.
