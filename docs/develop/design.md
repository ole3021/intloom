# Designing a Loom {#design}

Write down [what users provide and what you intend to deliver](../principles/design.md#roles). Identify when to stop, which decisions need AI, and which rules a program can check. These decisions define the scope of your Loom.

## Work Backward from Acceptable Minutes {#acceptance}

Suppose someone proposes a Friday deadline. Chen agrees to contact the client and report back by Wednesday. The minutes should record Chen's commitment while keeping Friday tentative. A polished draft that turns Friday into a promise still fails review.

Break that requirement into decisions you can implement and check:

| Decision | Evidence | Approach |
| --- | --- | --- |
| Is the input acceptable? | One text passage or one text file | Validate at entry and check for blank content after reading |
| Is there a substantive meeting? | Discussion, decisions, or actions beyond an agenda | Ask an Agent to classify it and explain why |
| Is the draft faithful? | Commitments and proposals are distinct; names, numbers, and dates agree | Give the reviewer both the full source and the draft |
| Can the minutes be saved? | The original or revised draft passed review | Let the Workflow control access to the save step |

## Specify Each Ending {#endings}

In [Meeting Notes](../../examples/meeting-notes/README.md), a passing review produces highlights and a Markdown file. Insufficient material yields an explanation. A failed first review triggers one revision with specific feedback. If the second review fails, the Loom lists the remaining issues.

Each is a normal business outcome. Keep service outages, unreadable files, and failed disk writes visible as technical errors so users know what remains unfinished. See [Errors and Recovery](errors.md).

## Check the Paths to Delivery {#paths}

Declare what the [Workflow](workflow.md) accepts and returns before connecting the steps. Meeting Notes accepts one source. Every successful path returns a summary and a decision. Only `save` writes a file. The other paths meet at `explain`, a Map that turns the decision into a message.

Follow two inputs through [dev inspect](../cli/dev/inspect.md). A blank file should go from `prepare` to `explain` without invoking a model. A draft that passes its first review should go straight from `review` to `save`. Then run both cases and check the decision and the file receipts separately.

When the same review process is useful in several places, give it its own input and output and call it as a child Workflow. Each call starts with its own results. Use a sequential loop for a batch and keep a stable document ID for any write that may need to be retried.

## Decide What Users Need to Choose {#choices}

If the source establishes the meeting type, you can spare users a form field. If publishing the minutes genuinely requires a human decision, design an explicit [question](interaction.md). The current Meeting Notes saves a local file and leaves distribution to its user.

Once you've written down the criteria, steps, and deliverables, plan the [project structure](structure.md) and [execution approach](execution.md).
