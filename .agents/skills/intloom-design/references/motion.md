# Motion — Packet Loom

## Approved behavior

The homepage motion was refined through multiple rejected variants and a selected Packet Loom implementation. Preserve it unless the user specifically requests a new motion direction. Do not revert to Matrix rain, Git graph lines, generic particle grids, neon glow, an independent logo overlay, or pointer-local brightness effects.

Background and logo fragments share the same field of green and gray squares. Each logo fragment stretches into a horizontal stripe as it approaches its target and returns to a square on release. The background squares keep moving independently. Do not render a separate filled polygon behind/above them or reveal a fixed logo merely through a mask, opacity, or spotlight.

- **Ambient:** background packets and dispersed logo packets flow throughout the Hero, including above the subtitle and behind the headline. On release, logo packets return to this same full-height field.
- **Assembling:** pointer entry starts assembly immediately. Each packet aims at its own place in the silhouette centered on the latest pointer position, anywhere in the Hero. Packets respond at different rates; changing direction bends their paths without restarting assembly or translating an intact mark. Background packets continue flowing with no brightness change.
- **Assembled:** every packet oscillates continuously with its own phase, mostly horizontally. Keep the three silhouettes readable and the rows distinct. Each stripe fills 72% of its row. Edges of the mark can extend beyond the canvas.
- **Releasing:** leaving the Hero releases into the ambient field. Reentry redirects the existing packets from their current positions.
- **Accessible alternative:** honor reduced motion with static states or immediate state changes, no automatic subtitle/ticker motion, and a complete static subtitle. Keep the pause/resume button accessible to keyboard and touch; no essential information depends on the art.

## Current reference parameters

These values describe the homepage baseline in `apps/site/src/home/packet-loom.ts`. The standalone reference predates the square field and continuous per-packet pointer tracking.

| Parameter | Reference value |
|---|---|
| Rendering | Canvas 2D, one full-hero canvas; CSS veil beneath content |
| Logical width | 1000 units; logical height follows aspect ratio |
| Ambient-to-logo blend | 3000ms from entry; completion also requires the packets to reach their targets |
| Release duration | 2300ms on exit |
| Assembly interpolation | Each packet covers 68.75% of its path halfway through its transition. Its speed falls continuously to zero, most noticeably near arrival, with no separate braking phase. Per-packet stagger is up to 0.16 of the duration. Reversing retraces the same blend curve. |
| Diagonal contour timing | Packets touching a slanted edge finish the ambient-to-logo blend up to 135ms before the interior and catch up slightly faster when retargeted. The lead tapers inward on each of the three segments; there is no sweep across segments. |
| Pointer target | Update on every pointer move, with no dwell or movement threshold. Both easing stages use the packet's seeded 75–245ms base time, scaled continuously by remaining distance for a slower final approach. |
| Sharp turns | When a fast-moving packet needs to reverse, ease its lead back more slowly so it briefly carries on in its old direction. Vary this by packet, with more horizontal than vertical carry. Slow steering uses the normal response. |
| Assembled micro motion | Independent horizontal oscillation up to 6.5 logical units or 28% of packet width, whichever is smaller; vertical oscillation up to 1.8 units or 19% of packet height. A faint row ripple and whole-mark drift remain. |
| Stripe count | 29 rows per logo segment |
| Stripe fill | 72% of each row pitch; 28% gap, for all three segments |
| Logo target width | `min(1000*0.82, logicalHeight*1.43)` |
| Manual placement without a pointer | Centered horizontally, lower in the Hero above the bottom controls |
| Background rows | 32–95, approximately logicalHeight / 9.5 |
| Background packets per row | 13–25 squares with varying sizes and velocities |
| Square size | Scale the 2.4–4.5 CSS pixel base side by 1.6 around each square’s center (3.84–7.2 CSS pixels before individual variation). Apply this to the background and the larger dispersed logo squares. The scale fades out as each logo square becomes a stripe. |
| Background velocity | 14–89 logical units/sec before per-packet multiplier; occasional reversed lanes |
| Background palette | Neutral gray RGB(140,140,140) and theme green in roughly equal proportions; subdued opacity |
| Logo packet palette | Green RGB(30,214,59) at 18.5–32.5% opacity, or neutral RGB(224,224,224) at 16–30%; stable across hover states |
| Pixel ratio cap | 1.8 |
| Frame delta cap | 45ms |
| Subtitle | 2900ms per phrase, 520ms transition; no cursor |
| Ticker | 32-second reference loop; full duplicated track, accessible static equivalent |

Use original logo geometry from the real repository. The current standalone polygon values are approximations of the supplied raster; do not canonize them over the original SVG. Preserve true shape boundaries and separate segment spacing when calculating horizontal intersections. Do not use the static-logo rule (solid green segment) inside the Hero: the animated green segment must be sliced too.

## Implementation contract

Keep the renderer in a dedicated module/component; separate geometry/layout, deterministic packet generation, state update, rendering, and mounting/cleanup from product state. The included module exports `mountHeroMotion(...)` and a cleanup callback. Port to the target framework's client lifecycle, not a render loop tied to reactive component state.

- Generate stable seeds per layout. Avoid re-randomizing on every frame or pointer event.
- Render only while visible and active; suspend when offscreen or document hidden. Resume smoothly and cap time deltas. Disconnect observers, cancel RAF, and remove listeners on unmount. Support responsive layout and device-pixel ratio without unnecessary canvas reallocations.
- Keep real foreground text and interactive controls above the canvas. Canvas is decorative (`aria-hidden`), cannot intercept clicks, and never replaces text/status. Ensure readable contrast at all animation phases. The CSS veil is allowed; it is a readability layer, not a separate logo effect.
- Maintain the fixed per-packet color/opacity across hover states. Motion, not highlight, reveals the mark. Do not add tracking glows, rapidly flashing blocks, uncontrolled pointer reactions, or extra animated overlays.
- Separate motion state (`ambient`, `weaving`, `assembled`, `deconstructing`) from actual Loom run state. Graphic labels are brand presentation, not proof of background execution or commit activity.
- Handle missing Canvas/observers and reduced-motion support gracefully on the target platform. Prefer simple static fallback over broken interactions. Measure frame cost on real target devices before claiming performance.

## Future motion language (proposed)

Adapt the brand's horizontal packet, assembly, and restrained state transition language to product contexts without reproducing the expensive Hero everywhere. Examples: a short startup brand assembly; subtle loading indicator; stable execution events or progress rows; restrained outcome arrival. Keep transitions brief and optional for utility interactions; never delay user actions solely for an animation. For actual run progress, derive movement/state from real runtime events where possible; never animate simulated success. Keep outcome display stable while execution events update separately. A new signature animation should first be explored in an isolated preview, tested for readability and performance, and approved before replacing the Hero.
