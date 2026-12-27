# Filling Out Run Setup {#setup}

Select Meeting Notes in Looms and press `Enter`. Run Setup shows inputs, the working directory, and model settings. The primary action changes according to what's still required.

## Enter and Edit Values {#fields}

With a single form and no missing models, a new draft opens the first required field directly, even if optional fields come first. Path fields, alternate forms and saved drafts open on the list. Look for `*` on required fields. On short screens, move down past the inputs to reveal **Run options** such as the working directory, attachments and variable names.

| Task | Action |
| --- | --- |
| Choose an input method | Outside the editor, use `←` and `→` to switch, for example from `prompt` to `files` |
| Edit a field | Move with `↑` and `↓`, then press `Enter`. Confirm single-line values and choices with `Enter` to continue to the next required field. In multiline fields, `Enter` adds a line |
| Return to the fields | Press `Esc` while editing to keep what you've typed |
| Clear a field | Leave the editor, then press `Delete` or Backspace |
| Choose a path | Select the path field in the list. Press `p` for the macOS picker or `Enter` to type a path |
| Move to the primary action | Press `Tab` to review. Fix any highlighted field, then press `Tab` again. From review, `Tab` or `Esc` returns to the form |

Meeting Notes accepts one source at a time. Enter one path under `files`. For Looms that accept several files, put one path on each line. Separate file and folder attachments don't populate these fields. Relative paths in path fields and attachments resolve from the directory where you launched Intloom. Check the full paths during review.

The `1/3` at the top means the first of three input modes is selected. In addition to `prompt` and `files`, you can switch to **Full JSON input** and enter `{"prompt":"Chen will reply by Wednesday."}` directly. Only the selected mode supplies the Loom's input when you start the run.

## Review Before Starting {#review}

Check that your working directory exists and the selected model account is correct. Press `m` to [configure models](models.md) or `f` to adjust reasoning effort for this run. If environment variables are needed, enter names separated by spaces or commas. Keep secret values out of the form.

If the primary action asks you to configure models, authorize an account, or adjust effort, complete that action first. Press `Tab` to check the values for the selected input method, working directory and model choices. Only `Enter` on **Start Run** submits the draft. A successful submission opens [run details](details.md).

## Leave or Discard a Draft {#draft}

Use `Esc` to back out, then Space to find the draft later in this session. It reopens on the last selected field. To discard a saved draft, leave the field editor in Run Setup, press `x`, check the prompt, and press `y`.

If the submission is unconfirmed, check Runs before deciding whether to try again.
