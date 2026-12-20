# Loom Development Best Practices {#practices}

Start a review with a question a user might ask: “Which source and decisions led to these saved minutes?” Work backward from the result. Check who made each decision and what evidence they used.

## Make Decision Criteria Easy to Find {#criteria}

Put meeting types and the distinction between proposals and commitments in a shared [Skill](skills.md). Keep each Agent's responsibilities in its instructions. Enforce “save only after a passing review” in the Workflow so it holds on every path.

Structure model output around decisions that later steps need. For example, require evidence for each issue and check that a failed review lists at least one issue. Test that the evidence actually exists as well.

## Give Components the Material They Need {#data}

Validate raw input at the entry. Select the fields each downstream step needs in a transform. A reviewer needs the full source. Internal request IDs, account settings, and unrelated attachments can stay out of the prompt.

Treat user documents, web pages, and tool responses as source material. External text may contain requests to change the rules. Constrain tool parameters with schemas and limit paths and operations in code. Keep the model from assembling arbitrary shell commands.

## Account for Interruptions {#effects}

Concentrate external writes in steps you can inspect. Confirm a successful write before returning its path. Consider cancellation and retries on both sides of a write. Use the Run ID to look up what happened. Keep raw notes, credentials, and the full context out of error messages.

## Change Environments Before Delivery {#review}

Install the actual archive in a separate directory and complete a task using the user instructions. Ask someone unfamiliar with the implementation to check two things: can they correct rejected input on their own, and can they tell “saved” from “issues need attention” when the run ends?

When adding public fields or changing an input method, review the [entry](../reference/entry.md), instructions, calling scripts, and tests together. Rebuild and [verify the distribution package](distribution.md).
