# Foundations — Minimal Modern Terminal

## Design intent

Minimal means fewer competing visual devices, not less information. Modern means crisp type, responsive interaction, accessible controls and thoughtful motion, not default glassmorphism or generic AI aesthetics. Terminal means semantic punctuation, precise rules, commands and observable system state, not a wall of monospace text. Use all three together.

### Authority levels

- **Approved:** core brand palette; overall language; static logo appearance; animated deconstruction; link grammar; Tabler; shared website frame; approved homepage motion and hero copy. Change only with explicit approval.
- **Current reference:** grayscale values, type scale, nav height, responsive spacing, motion timing and opacity in the bundled standalone code. Preserve for matching the homepage; adapt deliberately if real source or accessibility requires it.
- **Evolution guidance:** cross-platform spacing, typography choice, client density, components, state colors, visualizations. These are proposed standards rather than a claim of existing production implementation.

## Color

| Token | Value | Status / use |
|---|---|---|
| Brand canvas | `#0F0F0F` | Approved; primary dark background |
| Brand surface | `#282828` | Approved; active rows, secondary surfaces |
| Brand accent | `#1ED63B` | Approved; brand emphasis, semantic link punctuation, primary actions |
| Text primary | `#EDEDED` | Current homepage reference |
| Text secondary | `#A8A8A8` | Current homepage reference |
| Hero subtitle | `#BCBCBC` | Current homepage reference |
| Rule | `#363636` | Current homepage reference; non-essential structural lines |
| Logo neutral | original light fill | Original asset is authoritative; reference uses `#F5F5F5` |

Prefer semantic tokens (`text`, `text-muted`, `surface`, `border`, `accent`, `focus`, `success`, `warning`, `error`) mapped to primitives. Do not rely on low-contrast border alone to identify a control. Verify text, focus, icons and status contrast against the actual surface, including backgrounds in motion. The accent can be a solid button or full-width band with dark text, but avoid filling every card or heading green. Warning/error colors may be added as semantic tokens if required; do not confuse active, successful, and selected states.

## Typography and composition

Current reference: `"Helvetica Neue", Arial, sans-serif`; technical type `ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace`. A future font selection must retain a clean geometric or neutral modern sans character, a legible mono, broad language coverage and good numeric/code rendering. No new typeface is mandated or approved by this skill. Use local/system or appropriately licensed fonts; verify actual rendering and fallback metrics. Keep product name `Intloom` in prose, not `IntLoom` or `INTLOOM` except intentional display metadata.

| Website baseline | Reference |
|---|---|
| Hero heading | `clamp(32px, 6.05vw, 96px)`, weight 400, line height 1.06, letter spacing -0.062em |
| Hero subtitle | `clamp(22px, 4.45vw, 68px)`, line height 1.12, letter spacing -0.052em |
| Section heading | `clamp(31px, 4.4vw, 70px)`, weight 400, line height 1.065 |
| Module heading | `clamp(20px, 2.5vw, 36px)`, weight 400, line height 1.15 |
| Technical labels | Typically 9–12px in reference; enlarge when needed for legibility |
| Navigation | Reference 36px visual height; keep compact but ensure adequate hit areas, particularly on touch |
| Frame | Approved: center the shared navigation and the home and catalog frames and footers, at most 1600px wide, with responsive side margins. Keep the Hero canvas and ticker inside the home frame. Documentation keeps its own reading layout. |
| Gutter | `clamp(14px, 2.2vw, 36px)`; mobile override 13px |
| Section spacing | `clamp(30px, 4.3vw, 70px)` vertical |
| Borders | 1px, neutral, aligned; corners mainly square |

Read the actual responsive styles in `../assets/homepage-reference/styles.css` when matching the homepage. These are baseline values, not a universal mobile or desktop component scale. Maintain readability with natural line breaks, especially in Chinese or other languages; do not force two-line headlines on narrow screens. Avoid excessively tight tracking in long body text. For data, use aligned columns and tabular numerals when useful.

## Logo

Use the original repository vector for navigation, app icon, footer, and static identity. The user-provided raster reference shows three separated inclined shapes: the left green, middle and right white. Never substitute the earlier connected mark. Keep proportions, angles and spacing. Animated artwork may deconstruct all three segments into horizontal data packets; static logo stays complete. A static decorative Deconstruct mark may slice the white segments with the left solid green, but that older static variation is NOT the Hero contract: Hero slices all three. Do not treat a preview polygon or a screenshot crop as a production asset.

## Semantic links

| Link kind | Visible form | Behavior |
|---|---|---|
| Same document anchor | `# overview` | Scroll/focus to the corresponding section; respect reduced motion |
| Internal website route | `[ docs ]` | Native same-site navigation; usually same tab |
| External destination | `github ↗` | External URL; follow existing new-tab policy, signal new-tab behavior if used |

Render punctuation/arrow in the theme green, label in normal readable text. Hover may turn the label green; keyboard focus must be visible. Classify links by actual destination and routing semantics rather than the presence of a slash. Keep icons/ornamental punctuation out of accessible names when redundant; provide external-link/new-window context where useful. `_` is no longer an external-link marker. Do not mark buttons as anchors: use appropriate semantic HTML or native controls. Bracketed text buttons may visually resemble terminal actions, but their accessible role and label must reflect the action.

## Symbols and icons

**Symbol-first, Icon-optional.** Use meaningful typographic symbols for brand and structural language. Use **Tabler Icons** consistently for standard functional controls such as search, copy, files, folder selection, settings, download, delete and overflow. Use existing project Tabler imports/components and platform adapters; do not mix general-purpose icon sets. Avoid hand-drawn replacements unless a bespoke brand graphic is required. Standard icons have consistent sizes and stroke weights; suggested starting sizes 16/20/24px and stroke 1.5–2, adjusted for legibility. The standalone reference uses 18px inline Tabler-style paths, not the actual Tabler dependency.

| Glyph | Typical meaning |
|---|---|
| `#` | Anchor / same-page navigation |
| `[ ]` | Same-site links; also grouping in non-link labels |
| `↗` | External destination, placed after link text |
| `+` / `−` | Expand/add / collapse; `+` can be a decorative registration mark |
| `$` | Command prompt, not part of the copied shell command |
| `>` / `↵` | Execute / submit in terminal context |
| `?` | Awaiting user input |
| `✓` | Successful operation or explicitly verified check |
| `!` / `△` | Warning or caution |
| `×` | Failed or close, distinguish through text/context |
| `▪` | Status marker or separator |
| `_` | Cursor only where appropriate; not used in rotating Hero subtitle |
| `///` | Brand hatch / technical decoration |
| `⊞`, `⌁`, `[✓]`, `∿`, `⟲` | Compose, Guide, Verify, Track, Reuse (homepage reference) |

A control with only a symbol or an icon needs an accessible name and discoverable meaning. Decorative symbols are hidden from assistive technology. Prefer a conventional icon over an unfamiliar Unicode character if the latter would make a client operation harder to learn. No obligatory icon on every row or heading.

## Component style

Use shared primitives for section labels, frames, commands and copy actions, semantic links, tab controls, disclosures, status rows, and input/output panels. Keep 1px rules aligned. Use square or restrained corners; allow modest rounding where a functional control or native platform convention warrants it. Use green for intentional emphasis, active tabs, focus, and the primary action. Keep buttons visibly actionable, including hover, focus, disabled, pending, success and error states. Do not use purely decorative cards, oversized badges, or artificial terminal syntax in ordinary reading text.
