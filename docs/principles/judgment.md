# When Should AI Use Judgment, and When Should Rules Apply? {#judgment}

Checking a percentage and deciding whether a sentence might mislead readers call for different methods. A developer can include both in one Loom.

## Check Figures with a Rule {#calculate}

In the [editorial review example](../loom/parts.md#together), eight of ten people who tried a product would keep using it. With both counts in hand, the same formula gives you the percentage every time:

> 8 ÷ 10 × 100% = 80%

The developer can have a tool apply this formula consistently. If nobody took part, it should explain why it can't calculate a percentage.

## Read the Wording in Context {#meaning}

Whether “80% of users would continue using this product” is fair depends in part on where the sentence appears.

If the previous sentence explains that only ten trial participants took the survey, readers may already know who the figure refers to. On its own in a headline, the claim could suggest that the survey covered all users.

AI can assess this distinction in light of the surrounding text and editorial guidelines. You can compare its suggestion with the original to decide whether the change makes sense.

## Specify Which Checks Must Take Place {#required}

The developer can require both checks before the report is prepared. Even if the math is correct, the wording still needs attention.

A workflow can set the order of the steps, while AI can assess the material at a particular step. This ensures that required checks take place. You still need to judge whether the review caught everything that matters.

[Meeting Notes](../../examples/meeting-notes/README.md) uses a similar division of work. AI assesses whether a draft is faithful to the source. Rules in the Loom determine whether to save the file, revise it once, or explain the remaining issues.
