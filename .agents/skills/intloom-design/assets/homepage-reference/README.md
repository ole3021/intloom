# Intloom / Homepage redesign

Status: standalone implementation and integration reference, not a committed change to `apps/site`.

## Run

The companion `intloom-homepage.html` bundles all styles and scripts and can be opened directly in a modern browser. To work with the separated source files, serve this directory with a local HTTP static server (ES modules require HTTP origin support).

## Modules

- `index.html`: semantic homepage structure, product content, navigation, setup and capability examples.
- `styles.css`: brand tokens, layout, semantic link symbols, responsive styles.
- `hero-motion.js`: isolated Packet Loom renderer with a mount/cleanup interface; preserves the approved v10/v11 algorithm, colors, opacity, stripe ratio and interaction timing.
- `site.js`: dynamic subtitle, feature tabs, setup selector, copy commands, search and illustrative Hello Loom execution.

## Integration into apps/site

1. Inspect the local checkout, AGENTS.md, site package, router, existing home sections and shared components. Do not overwrite the current site's Docs/Looms pages or replace its actual data sources with this static reference.
2. Port the existing homepage sections to the visual structure in `index.html`. Reuse current Search, Link, SectionLabel, CLI/setup, release metadata, Loom index, Studio/download and authoring components where present. Preserve their current routes, localization, accessibility and functionality. Standalone search is only a homepage section index, not a substitute for the original full-site search.
3. Integrate the shared tokens from `styles.css`. Scope homepage styles to the homepage; do not globally replace shared Docs styling in this change. Use actual Tabler icon components for copy, search and utility actions; the included inline symbols are local visual references.
4. Use the existing Intloom Logo asset for the navbar and derive the animation contours from its true vector coordinates. The included polygons are based on the supplied reference image and previous approved prototype, not the original repository SVG.
5. Mount `hero-motion.js` on the Hero's client-side lifecycle, and call its cleanup on unmount. Keep rendering independent from component state and preserve offscreen pause, visibility pause, reduced-motion support and manual assembly for touch/keyboard users.
6. Keep the new approved Hero command `npx intloom run @intloom/hello-loom`. Validate it with the current package and registry. Preserve the repository's current installation/startup instructions, rather than assuming the public 0.4.0 instructions still apply. The standalone package manager commands are illustrative; verify local versions and supported managers. The Hello Loom output in the reference is explicitly simulated.
7. Retain the repository's source-of-truth Loom list and Studio content. Presentation/development/photo examples in the reference are illustrative, not claims of availability. Preserve real release/download links and any locale-specific routes.
8. Run the current site build, lint, type checking, tests, and browser verification. Check desktop/mobile navigation, copy, setup commands, search, keyboard focus, accessible external links, tab controls and all current modules. Do not update dependencies outside the scoped site task without need.

## Approved visual constraints

- Minimal Modern Terminal. Colors #0F0F0F, #282828, #1ED63B, neutral text and subtle thin borders.
- Navigation: narrow, concise. Same-page anchor `# name`; same-site `[ name ]`; external `name ↗`. Highlight symbols green. Keep `+` for expand/add, `−` for collapse. Functional icons: Tabler. Prefer symbols for decorative technical language.
- Headline: `Expert-level AI capabilities.` / `Without the complexity.`; `Expert-level` is green.
- Subtitle: `An AI-native framework for` / dynamic `packaging|executing|sharing capabilities.`; highlight the verb, 2.9s interval, 520ms slide, no cursor. With reduced motion display all three verbs.
- Command under subtitle, left aligned, copy action.
- Hero full-field packet texture behind text, dark enough for readability. Logo target lower in Hero. No hover brightness change. Original brand slices 72% height with gaps, including the green segment in animation. Idle scattered packets; hover assembly 3.1s; leave release 2.3s; assembled horizontal pointer tracking ±3.1% of Hero width and gentle micro-motion. Independent background packets continue flowing.
- Desktop and mobile viewport should end with the green capability ticker when the viewport is tall enough; short screens may scroll rather than clipping content.
- Preserve complete module structure and distinct section headings.

## Validation boundary

The standalone HTML was tested in headless Chromium by injecting the self-contained HTML. Actual local source checkout is unavailable and GitHub cannot be cloned from this runtime. This package is not a patch or a production build of the repository. No production assets or files were replaced. Source modules passed Node syntax checks. Site-wide search, actual package execution, repository-specific routes, original SVG precision, framework build and browser performance at scale require local validation. Public homepage and README are useful only for checking the previous published content and should not override current 0.6.0 code.
