# Design acceptance and validation

Use this as a practical checklist, adapting it to the scope. A preview is not production integration. Record what was actually checked, what passed, what failed, and what cannot be verified.

## Source and product

- [ ] Read repository instructions and inspect actual routes, components, data and brand assets.
- [ ] Preserve current functionality, live data sources, localization, links and existing information unless user requests changes.
- [ ] Verify command syntax, registry/package availability, installation options, release and download links from authoritative source. Mark simulations, illustrations and planned features honestly.
- [ ] Changes are scoped; no unrelated packages/routes updated without need. Reuse tokens/components and isolate motion lifecycle.

## Visual

- [ ] Brand colors match `#0F0F0F`, `#282828`, `#1ED63B`; neutral text is legible; green is intentional.
- [ ] Use original three-segment logo, preserving shape/spacing; no substituted old connected mark.
- [ ] Minimal modern terminal hierarchy: modern sans for content, mono for technical information, coherent rules/sections and purposeful symbols. Modules and features remain clear.
- [ ] `# anchor`, `[ internal ]`, `external ↗` are semantically correct. Tabler used consistently for functional icons. `_` not external-link marker.
- [ ] Test real copy and realistic long names/values/locale variants, not only short mock content. No overflow, clipping or ambiguous interactive state.

## Homepage-specific

- [ ] One stable localized category headline; the smaller rotating continuation highlights its action verb. No cursor or layout jump; complete accessible/static wording.
- [ ] Left-aligned command `npx intloom run @intloom/hello-loom`; copy action excludes `$`; no unsupported CLI claims.
- [ ] First viewport ends at ticker on representative desktop/tall mobile view; shorter viewport scrolls rather than cropping content.
- [ ] Hero background spans full Hero behind heading, dark/readable at all phases. Idle logo fragments dispersed; no fixed logo overlay. Hover over Hero gradually assembles lower mark; all three segments sliced 72%. Other packets continue moving.
- [ ] No hover brightness boost. Check that idle and released logo packets cover the full Hero height. Move continuously from entry, then reverse mid-flight: packets should pursue the latest point independently, even behind the headline, without waiting or returning to ambient. Stop to check completion and slight drift. Test edge clipping and rapid exit/reentry.
- [ ] Verify five feature options and their details; real search and navigation; package/installation selector; copy; inputs and demo output; actual Loom list/details; authoring and Studio links where present.

## Accessibility, motion, and performance

- [ ] Semantic headings/landmarks and meaningful controls; decorative graphics hidden from assistive technology; content does not depend on color, glyph alone, or animation.
- [ ] Keyboard navigation, visible focus, logical order, accessible names, tab selection, disclosure, modal close/focus handling; links and actions behave according to type. Touch targets and tap alternatives usable.
- [ ] Check contrast for text, controls and states; text remains readable over the moving background. No uncontrolled flashing or distracting motion.
- [ ] Reduced motion renders meaningful static content; animation can be stopped; avoid repeated announcements of decorative text. Pause RAF when offscreen or document hidden; cleanup on unmount. Responsive canvas and safe fallback when unsupported.
- [ ] Inspect desktop and mobile in a real browser, including a narrow screen and short viewport. Exercise mouse, keyboard, touch where available. Capture ambient/assembled snapshots for motion-related changes. Check browser console and actual device performance where possible.
- [ ] Run relevant build, lint, typecheck and tests according to current repository instructions; do not substitute standalone checks for repo tests.

## Delivery note

Report changed modules, reused components, deliberate deviations, verification results and blockers. Separate approved design from proposed enhancements. If there is no local checkout, say so; do not claim repo changes, publication, production builds or working Kernel integration. If an asset is approximated, identify it. If the user requests a new visual rule, update the skill references and decision status together after approval, without silently changing unrelated conventions.
