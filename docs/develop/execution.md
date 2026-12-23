# Choosing Code, Agent, or Workflow {#execution}

Start with Code when explicit rules can handle the whole task. Use an Agent when the work needs a model to interpret material or make a judgment. Consider a Workflow when steps must happen in order or a decision controls what happens next.

## What Must the Program Guarantee? {#code}

Meeting Notes must preserve an existing file and try another name on a conflict. That's a testable rule. Use [Code](code.md) to call the save API and act on the actual error instead of guessing whether the filename is free.

A fixed-format greeting needs only one Code component. Ordinary helper functions can format dates or clean up filenames inside it.

## What Requires Judgment? {#agent}

Telling a proposal from a commitment takes context. Give an [Agent](agent.md) the original notes, decision criteria, and expected result shape. If it needs to look something up, offer a narrowly defined Code tool.

Let the model decide whether to call a tool when that choice doesn't affect acceptance. When every set of minutes must pass review, make review a required step.

## Which Decisions Control the Sequence? {#workflow}

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/develop-execution-compact.svg" width="336" height="492" />
    <img src="../diagrams/develop-execution.svg" width="720" height="318" alt="Code reads the meeting text. Agents analyze, draft and review it. Code saves the minutes if either review passes. If the draft still fails after one revision, the Workflow returns feedback without saving a file." />
  </picture>
</figure>

A [Workflow](workflow.md) makes the order and stopping conditions explicit. You can reuse one Agent definition for both reviews. Each invocation has its own input and record.

Give users a separate [public entry](entry.md#operations) for each operation they can start independently. Within one Run, combine Code, Agents, [questions](interaction.md) and child Workflows from the same Loom. Use Map for a synchronous calculation, `forEach` for a sequence of items and `repeat` for a bounded sequence of revisions. A child can return early to its caller. Calls across Looms are unavailable.
