---
name: intloom-design
metadata:
  internal: "true"
description: Design, implement, review, and evolve Intloom's website, documentation, Studio, desktop and mobile interfaces using the approved Minimal Modern Terminal design language. Use for UI/UX, branding, layout, typography, design tokens, components, Tabler Icons, semantic links, data visualization, and motion, including the approved Packet Loom homepage animation. Preserve existing product functionality and outcome-first information architecture.
---

# Intloom Design

## Purpose

Create distinctive, clear, production-quality Intloom experiences. The design identity is **Minimal Modern Terminal**: the precision and semantic language of a terminal, the clarity of modern editorial typography, and the controlled motion of a running digital system. It is not a literal terminal emulator, a retro hacker theme, or a generic AI SaaS template.

Intloom is an AI-native framework for packaging reusable agent capabilities, running packaged expert-level agents, and observing runs the user can control. The Loom, not an individual agent or workflow, is the capability users receive. Communicate expertise, repeatability, observable execution, and meaningful outcomes. Lead with what a user can accomplish; reveal technical implementation progressively.

## Design authority and workflow

1. Inspect the target repository, project instructions, current routes, components, data sources, and original brand assets before editing. The live repository is authoritative for actual product functionality, localization, commands, package versions, and availability.
2. Follow this skill as the Intloom-specific visual baseline. General frontend-design or taste skills may complement it, but must not replace the approved identity with their own defaults. Explicit user-approved changes take precedence over older visual references.
3. Identify the target surface: marketing website, documentation, or operational client. Read the relevant reference below; do not copy the entire homepage into every surface.
4. Reuse existing design tokens and components. Preserve existing functionality and content unless the task explicitly requests a change. Prefer small, composable UI primitives and isolated animation modules over global styles, duplicate components, or new dependencies.
5. Implement the requested work; for exploration, provide meaningfully different options within the brand language. Do not silently change already-approved designs. Verify results in the actual target environment and report limitations.

## Approved identity — keep stable

| Aspect | Rule |
|---|---|
| Style | Minimal Modern Terminal; editorial scale, restrained technical symbols, continuous modular structure |
| Canvas | `#0F0F0F` |
| Surface | `#282828` |
| Brand accent | `#1ED63B` |
| Type | Modern sans-serif for natural language; monospace for commands, navigation, metadata and execution information |
| Static logo | Original three independent inclined shapes: first green and solid, middle and right light and solid. Use the repository's actual vector asset. |
| Animated logo | Scattered squares stretch into horizontal stripes across all three segments, including the green segment; 72% stripe height / 28% row gap. |
| Functional icons | Tabler Icons. Symbol-first, icon-optional; use standard icons when they improve comprehension. |
| Same-page link | Green `#` prefix, e.g. `# overview`. |
| Same-site link | Green brackets, e.g. `[ docs ]`. |
| External link | Green trailing `↗`, e.g. `github ↗`. Never use `_` as the external-link indicator. |
| Structure | Thin low-contrast rules, aligned content, restrained radius, concise hierarchy; information-rich without visual clutter. |
| Motion | Functional, purposeful, interruptible; do not distract from reading or simulate real activity as fact. |

The primary palette is not a restriction to literally three RGB values. Use neutral text and supporting grayscale for legibility; use additional semantic colors only when necessary for meaningful status communication. Green is the brand accent, not a universal status color.

## Visual composition

- Prioritize content and hierarchy over decoration. Large regular-weight headings, short direct sentences, selective green emphasis, strong alignment, editorial rhythm, and intentional negative space.
- Prefer connected sections, rule lines, shared grids, indexes, split panes and structured lists to disconnected rounded cards. Use cards where independent items actually need grouping.
- Use the terminal language as a visual and semantic system: `#`, `[ ]`, `↗`, `+`, `−`, `$`, `?`, `✓`, `!`, `×`, `▪`, `///`. A symbol must not replace an understandable label or accessible control name.
- Avoid arbitrary gradients, glass panels, ornamental neon glows, emoji-as-icons, faux hacker text, decorative dashboards, unnecessary pill badges, generic three-card landing-page patterns, and animation without a product or brand purpose.
- Keep branding recognizable across surfaces. A functional client can be quieter, denser, and more conventional than the public website. Never impose huge marketing headings, the website frame, or the full Hero animation on a task-oriented screen.

## Homepage contract — preserve approved direction

When working on the website homepage, read [website.md](references/website.md) and [motion.md](references/motion.md). Build previews and capture screenshots from the current `apps/site` checkout. The bundled standalone page and screenshots document an earlier iteration.

- Compact framed navigation, original logo, Docs/Looms/search/GitHub, truthful development or release status.
- Hero: keep `for` in the fixed headline. Set each rotating phrase on two lines in the same display type, using the localized line breaks in `apps/site/content/home.ts`. Highlight only the action verb. Keep the command stable during rotation and supply all three endings for reduced motion and accessibility. Place the supporting statement at the lower right above the controls.
- Copyable command, left-aligned under the subtitle: `npx intloom run @intloom/hello-loom`. Verify actual execution and package availability separately; do not invent installation or release information.
- Preserve the approved Packet Loom Hero: background signals and idle logo packets drift across the full Hero, including behind the headline. Packets begin gathering on pointer entry anywhere in the Hero. Each continuously adjusts its path as the pointer moves; faster and slower packets catch up to form the complete three-part logo when the pointer rests. Keep slight drift after assembly. **No hover brightness boost, no independent overlaid or permanently visible Hero logo.**
- End the first viewport at the green band on suitable screens. Use the localized ticker from `apps/site/content/home.ts`. Allow scrolling on short viewports so all content remains visible.
- Retain clear functional sections, including the operating principle, Loom capabilities, CLI and setup, available Looms, authoring and supported clients where present in the current source. Use actual site data and routes. Do not replace live features with the standalone demo.

## Future evolution

Use [client-and-evolution.md](references/client-and-evolution.md) for Studio, desktop, mobile, Docs, and new interaction patterns. Preserve identity but adapt density, navigation, components, typography, and motion to the task and platform. Design around selecting a Loom, supplying input, observing execution, interacting when required, and inspecting a delivered outcome. Distinguish progress from results and verified outcomes from merely completed execution. Do not claim unreleased product features.

Only evolve stable brand decisions with explicit user approval. Test alternative layouts, art direction, typography, or motions in isolated previews before changing canonical components. Prefer refining recognizable Intloom patterns to repeatedly replacing them. Record decisions, token changes, and validation evidence.

## Completion checklist

Before declaring a design task done, read [validation.md](references/validation.md). At minimum, check real product functionality, visual hierarchy and readability, responsive layout, keyboard and touch behavior, accessible link and icon semantics, reduced motion, and animation lifecycle/performance. Run the repository's relevant checks if available. Report which work is implemented, tested, conceptual, or blocked. Do not claim production integration when only an independent reference was created.

## Reference map

- [foundations.md](references/foundations.md): visual tokens, typography, components, links, symbols and icons.
- [website.md](references/website.md): approved homepage structure and integration requirements.
- [motion.md](references/motion.md): Packet Loom behavior and reference parameters; future motion guidance.
- [client-and-evolution.md](references/client-and-evolution.md): future product design and surface adaptation.
- [validation.md](references/validation.md): acceptance and delivery checks.
- [tokens.css](assets/tokens.css): portable CSS token starter; map to the target design system, do not inject globally by default.
- [homepage-reference](assets/homepage-reference/README.md): exact standalone reference source from the approved design iteration. Read or port only relevant pieces.
- [visual-reference](assets/visual-reference/): user-provided logo reference and desktop, assembled, full-page, mobile screenshots. The live repository's original logo asset remains canonical; reference SVG polygons are approximations.
