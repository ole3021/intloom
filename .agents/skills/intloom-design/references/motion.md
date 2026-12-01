# Motion — Packet Loom

## Approved behavior

The homepage motion was refined through multiple rejected variants and a selected Packet Loom implementation. Preserve it unless the user specifically requests a new motion direction. Do not revert to Matrix rain, Git graph lines, generic particle grids, neon glow, an independent logo overlay, or pointer-local brightness effects.

The artwork expresses independent signals organizing into a coherent capability. Every animated logo fragment is a real moving horizontal packet. Background and brand packets are visually one material, even if two logical collections are used by the implementation. Do not render a separate filled polygon behind/above them or reveal a fixed logo merely through a mask, opacity, or spotlight.

- **Ambient:** subdued background packets flow throughout the Hero, including behind the main title. Only the packets that form the logo are confined to the area from the actual subtitle top downward. Respect that boundary during assembly and release, including when text wraps or the language changes.
- **Assembling:** when a pointer enters the Hero (not just a dedicated art box), selected packets interpolate toward the logo's target positions, gradually, with slight stagger. Nonparticipating packets keep flowing uninterrupted. No increase in color/brightness on hover.
- **Assembled:** preserve the three independent logo silhouettes in the lower part of the Hero. All three, including the green left segment, consist of horizontal slices at 72% row-height fill. Small gaps between adjacent packets and slight horizontal/vertical micro-motion remain. The assembled logo gently follows horizontal pointer position, not vertical position. Background packets continue flowing.
- **Releasing:** when the pointer leaves, packets move smoothly back into the scattered field. Handle reentry or exit mid-transition continuously rather than jumping, restarting a one-shot sequence, or spawning new particles each time.
- **Accessible alternative:** provide deliberate assemble/release action for keyboard and touch if the interaction is offered. Honor reduced motion with static states or immediate state changes, no automatic subtitle/ticker motion, and a complete static subtitle. Keep a pause/resume mechanism discoverable; no essential information depends on the art.

## Current reference parameters

These values reproduce the accepted reference implementation and should be retained as the homepage baseline. They are not rules for every future app animation. Source: `../assets/homepage-reference/hero-motion.js` and `styles.css`.

| Parameter | Reference value |
|---|---|
| Rendering | Canvas 2D, one full-hero canvas; CSS veil beneath content |
| Logical width | 1000 units; logical height follows aspect ratio |
| Assembly duration | 3100ms |
| Release duration | 2300ms |
| Assembly interpolation | Smoothstep `x*x*(3-2*x)` with per-packet stagger up to 0.16 |
| Pointer target | `(clamp(normalizedX,0,1)-0.5)*62` logical units, ±3.1% width |
| Follow smoothing | `followX += (targetX-followX) * min(1,dt*0.0045)` with dt in ms |
| Assembled micro motion | Combined horizontal amplitudes 2.4 and 1.1 logical units; vertical 0.45 |
| Stripe count | 29 rows per logo segment |
| Stripe fill | 72% of each row pitch; 28% gap, for all three segments |
| Logo target width | `min(1000*0.82, logicalHeight*1.43)` |
| Logo target placement | Centered horizontally; target centered near 70% of logical Hero height, clamped above bottom controls |
| Background rows | 32–95, approximately logicalHeight / 9.5 |
| Background packets per row | 13–25; different lengths, heights, velocities |
| Background velocity | 14–89 logical units/sec before per-packet multiplier; occasional reversed lanes |
| Background palette | Neutral gray RGB(140,140,140); sparse theme green; subdued opacity |
| Logo packet palette | Green RGB(30,214,59) or neutral RGB(224,224,224), stable per-packet opacity |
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
