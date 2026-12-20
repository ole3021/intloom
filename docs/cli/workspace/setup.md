# Filling Out Run Setup {#setup}

Select Meeting Notes in Loom Explorer and press `Enter`. Run Setup shows inputs, the working directory, and model settings. The primary action changes according to what's still required.

## Enter and Edit Values {#fields}

| Task | Action |
| --- | --- |
| Choose an input method | Outside the editor, use `←` and `→` to switch, for example from `prompt` to `files` |
| Edit a field | Move with `↑` and `↓`, then press `Enter`. In multiline fields, `Enter` adds a line |
| Return to the fields | Press `Esc` while editing to keep what you've typed |
| Clear a field | Leave the editor, then press `Delete` or Backspace |
| Choose a path | Press `p` on a path field or enter the path manually. The system picker currently supports macOS |
| Move to the primary action | Press `Tab`, then `Tab` again to return to the form |

Meeting Notes accepts one source at a time. Enter one path under `files`. For Looms that accept several files, put one path on each line. Separate file and folder attachments don't populate these fields.

The `1/3` at the top means the first of three input modes is selected. In addition to `prompt` and `files`, you can switch to **Full JSON input** and enter `{"prompt":"Chen will reply by Wednesday."}` directly. Only the selected mode supplies the Loom's input when you start the run.

## Review Before Starting {#review}

Check that your working directory exists and the selected model account is correct. Press `m` to [configure models](models.md) or `f` to adjust reasoning effort for this run. If environment variables are needed, enter names separated by spaces or commas. Keep secret values out of the form.

If the primary action asks you to configure models, authorize an account, or adjust effort, complete that action first. When **Start Run** appears, select it with `Tab` and press `Enter`. A successful submission opens [run details](details.md).

## Leave or Discard a Draft {#draft}

Use `Esc` to back out, then Space to find the draft later in this session. To discard a saved draft, leave the field editor in Run Setup, press `x`, check the prompt, and press `y`.

If the submission is unconfirmed, check Run Session before deciding whether to try again.
