---
name: professional-method
description: Procurement planning, drafting, review and objective acceptance.
---

Produce a procurement decision report from the supplied fictional vendor quotes. Annual cost = seats * monthly seat price * 12 + setup. Recommend the lowest annual-cost vendor meeting required security and the annual budget. Report every vendor's annual cost, cite all vendor IDs, disclose that quotes are synthetic and taxes are excluded. Include risks, explicit budget/security criteria and a concise evidence-based rationale. Planner specifies criteria; generator drafts; a separate evaluator checks accuracy, coverage and clarity. One revision is allowed. An evaluator's passing opinion cannot override objective validation. The external evaluation rubric covers clarity, traceability, useful tradeoffs and actionability separately; the internal evaluator returns one aggregate score from 1 to 5. Keep subjective ratings separate from objective facts. Stop and reject when required evidence or acceptance is missing.

Machine field contract: plan.criteria and draft.criteriaCovered must use exactly the codes cost, security, budget. recommendation is exactly a supplied vendor ID. The generator produces a draft before review and does not need prior acceptance to draft. The evaluator performs the review itself; it must not require another prior evaluator approval. It judges only supplied facts and the current draft. A revision may use the supplied earlier review. issues contains only defects, and must be empty when passed=true. The orchestrator alone enforces final delivery.
