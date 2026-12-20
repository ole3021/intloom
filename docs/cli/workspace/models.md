# Configuring Models {#models}

To change the model used for future minutes, select Meeting Notes in the explorer list and press `m`. To adjust reasoning effort for this review only, press `f` in Run Setup.

## Fill Missing Selections {#required}

If Run Setup reports missing models, press `m` for guided setup. Follow [the first connection instructions](../../guide/models.md), toggle purposes with `Enter`, and press `s` to save. Only missing purposes start checked. You'll return to the draft and can start it when ready.

With models in place, `m` opens the list of purposes. An asterisk marks each required purpose. Move the cursor to see the effective selection, its source, and the steps that use it. Press `.` for more details.

## Change the Model Used for Analysis and Review {#change}

1. Select **Reasoning** for Meeting Notes. Check the scope and use `v` to switch from Global to the standalone Loom if needed.
2. Press `Enter` to see candidates. Search with `/`, then press `Enter` to finish searching. Use `c` to limit results to one connection. `Esc` clears the search and then the connection filter.
3. Select a model, check the account, scope, and effort, and press `y` to confirm. `Enter` on the confirmation screen keeps the previous settings.

Reasoning affects both analysis and review. Default still handles drafting and revision. Use `g` to assign a model to several purposes at once.

## Which Runs Will Use This Choice? {#scope}

Global choices apply where no local selection exists. A standalone Loom or a project can save its own choices. A project change writes to `intloom.json` and affects Looms in that project.

A local choice stays in effect even if the global setting later matches it. Press `r` to preview the inherited choice and `y` to restore it. At Global, this clears the selection for that purpose.

## Adjust Reasoning Effort {#effort}

Press `e` on a purpose to save an effort setting. If the choice was inherited, saving just the effort also pins the model and connection locally.

In Run Setup, use `f` to adjust all or individual steps for this run only. A step choice takes precedence. Clear it to return to the run-wide choice. An adjustment for `recheck`, for instance, applies only if the minutes need a second review.

The author option uses a supported suggestion. The service default lets the provider decide. The preview shows what Intloom plans to request. For reported values, see [History](history.md#usage).
