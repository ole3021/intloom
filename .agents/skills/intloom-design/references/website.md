# Website — approved homepage reference

## Scope and provenance

This specification is grounded in the final approved design conversation and the standalone homepage delivered with it. It is not evidence that `apps/site` has already been updated. The bundled source is a self-contained integration reference, not a replacement for the current router or business data. Inspect the real source before implementation. Preserve the current site's public features, localization, routing, search, setup instructions, release metadata and Loom inventory.

## First viewport

1. Use the same header and outer rails as the catalog and docs, without an extra homepage frame. Include the original logo, [ looms ], [ docs ], search, a language button and github ↗. A thin green underline identifies the current section. On bilingual pages the button shows the language it will switch to: `{中}` on English pages and `{EN}` on Chinese pages. Switch in place and keep the braces stationary. On English-only docs show a disabled `EN`. Use truthful release/development status beneath the nav only if current source warrants it.
2. One large, left-aligned headline: `An AI-native framework for`. Allow it to wrap naturally on narrow screens.
3. A flush-left continuation at the same size and color, with a deliberate two-line break for each rotating ending:
   - Use the localized phrases in `apps/site/content/home.ts` for the three rotating endings.
   - Green verb; the whole ending phrase slides vertically as a unit. 2.9s cycle and 520ms slide, no blinking cursor or extra gaps. Reserve sufficient height for longer phrases. Expose the full non-rotating sentence to assistive technology; render it visually under reduced motion.
4. Left-aligned copyable command below the subtitle:
   - `$` prompt, `npx intloom run @intloom/hello-loom` command, icon-only Tabler copy button with an accessible name. On successful copy, briefly show a green check in the same space.
   - Copy exactly the command, without the prompt. Show the checked icon only after success, with no error popup. Confirm the package/command against the current repository or registry before calling it verified.
   - Place the first Loom/CLI link directly above the command. Place the supporting two-line subtitle at the lower right. The metadata row begins with a green square followed by `FIG.01 /` and the current kernel version and ends with the animation status. The green ticker follows this row directly.
5. Full-field Packet Loom background extends behind title, subtitle and command. Logo packets drift throughout that field and gather around a moving pointer anywhere in the Hero, completing the mark when it rests. See motion reference. Dark enough to preserve reading hierarchy. Do not make a separate tall decorative section that pushes useful content below the fold.
6. End of Hero: compact metadata/status and optional accessible motion controls. The green capability ticker is the first-screen lower edge on sufficiently tall devices. Its content: `PACKAGE & REUSE ▪ FLEXIBLE EXECUTION ▪ DEFINED OUTCOMES ▪ TRACEABLE RUNS`. Expose a single static accessible text equivalent; support stopping motion and avoid duplicate announcements. Allow short screens to scroll instead of clipping the heading or command.

## Information architecture

Use the actual current homepage modules as source of truth. The standalone reference organizes the following content in connected sections. Section numbers aid scanning; do not require these exact numbers on every future page.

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
