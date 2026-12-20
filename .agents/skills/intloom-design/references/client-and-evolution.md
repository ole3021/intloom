# Client design and future evolution

This reference describes recommended extensions of the approved identity. It is a design direction, not an existing Studio, desktop, mobile, SDK or runtime implementation. Check actual capabilities and platform conventions before designing new features.

## One brand, different surfaces

| Surface | Primary job | Adaptation |
|---|---|---|
| Website | Explain value, demonstrate, orient | Large editorial typography, framed sections, Packet Loom hero, symbolic links and capability examples. |
| Docs | Find, read, learn, implement | Readable body text, stable information hierarchy, precise sidebar/index, code/command treatment, accessible cross-links; minimal motion. |
| Loom directory | Find and choose capabilities | Clear searchable/filterable structured items, purpose, inputs/outcomes, actual availability and install/run actions. Do not over-decorate listings. |
| Studio / desktop | Work with capabilities and runs | Dense but breathable panes, clear hierarchy, predictable keyboard navigation, contextual actions, Tabler, explicit runtime states. No mandatory website-scale Hero or decorative ticker. |
| Mobile | Quick selection, input, interaction, results | Platform-native navigation and touch targets, responsive disclosure, single-column task flow, readable outcomes, reduced decorative motion. |
| CLI | Execute and inspect | Consistent textual semantics, status indicators, command syntax, readable output; respect terminal capabilities and no-color modes. |

Keep the brand colors, original logo, typography character, line structure, shared symbols and functional icon family. Adapt spacing, control size, border/radius, navigation and focus behavior to context. A desktop app can be more compact; a mobile view needs larger interaction targets and readable text. A light mode is not currently approved; if needed, explore a token-based variant rather than casually inverting the brand or forcing dark mode onto a platform accessibility requirement.

## Outcome-first experience

Design around the user's task, not the framework internals. Where supported by actual product contracts, prioritize:

1. **Choose capability:** recognizable Loom name, clear purpose and expected result, requirements and availability.
2. **Provide input:** relevant fields/files, meaningful defaults, explicit validation; avoid exposing unnecessary internal agent configuration to ordinary users.
3. **Execute:** observable, accurate run status with understandable actions. Distinguish queued/running/waiting/failed/cancelled/completed only where supported by real lifecycle semantics.
4. **Interact:** questions, choices and approvals surfaced in context, with a clear impact on the task. Do not invent execution controls that the Kernel cannot perform.
5. **Inspect outcome:** result first; previews, artifacts and acceptance evidence when available. Completed execution is not necessarily verified quality. Preserve provenance and inspectable history.

Present execution events separately from the outcome, or progressively within the outcome only when the actual protocol supports it. Keep transient updates from reordering or jumping the stable result content. For long runs, make waiting/interaction states useful. Never fabricate progress percentages, success or completed artifacts. Do not expose stack traces as the only error explanation, and avoid animations that imply real execution when none exists.

## Components to evolve

Suggested portable primitives: BrandMark, SemanticLink, SectionLabel, CommandBlock, IconButton, StatusLabel, KeyValue, Disclosure, DataList, TabControl, InputPanel, RunTimeline, InteractionPrompt, OutcomeView. Use names and implementation patterns compatible with the existing project rather than enforcing these example names. Share semantic tokens and accessibility rules; keep surface-specific layout and motion separate. A component's API, state handling and purpose matter more than its appearance.

- Use a component system rather than repetitive handwritten styles. Document default/hover/focus/disabled/loading/empty/error states.
- Prefer functional grouping, consistent headings, thin divisions and meaningful whitespace. Use panels for actual task boundaries rather than for every piece of text.
- Use conventional Tabler icons for known operations, with labels when needed. Keep terminal symbols for semantic navigation, commands, status and brand decoration. Do not make unfamiliar symbols the sole method of navigation.
- Data visualization: default to legible text, lists, tables, line/bar charts or genuine execution diagrams that communicate information; use dark neutral surfaces and restrained green emphasis. Add series colors only when necessary and use labels/patterns, not color alone. Avoid charts or fake telemetry for decoration.
- Use skeletons or explicit pending state only when actually loading. Do not reuse the Hero as a perpetual loader for ordinary controls. Treat destructive actions and errors with explicit text, confirmation or undo where appropriate.

## How to improve without losing the identity

- **Stable brand rules:** approved palette, mark, symbol semantics, Tabler choice, overall minimal modern terminal direction. Change only through explicit design decision.
- **Website-specific commitments:** currently approved homepage text and Packet Loom behavior. Keep them when doing unrelated work; do not require them on other pages.
- **Adaptable foundations:** typeface choice, body type scale, spacing, responsive patterns, neutral tokens, component sizes, table density and focus treatment. Improve when evidence warrants it, while keeping the same visual character.
- **Experimental:** new brand illustrations, new light/dark variants, substantial navigation changes, major animation systems. Prototype separately; compare against the baseline with real content, desktop/mobile sizes and keyboard/touch operation. Ask for approval before making a new canonical direction.

For each new design, identify the functional goal, the role of the user, the surface, the current source and the most distinctive necessary element. Review accessibility, task completion and performance before considering aesthetic polish complete. Avoid introducing new visual styles simply because a generic design skill suggests them. Keep the next design recognizably Intloom even with the logo removed: color restraint, editorial hierarchy, semantic punctuation, aligned structure and purposeful motion should remain visible.
