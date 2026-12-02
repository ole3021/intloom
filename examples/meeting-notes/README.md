# Meeting Notes

Turn one meeting transcript or set of notes into reviewed Markdown minutes and a short list of highlights.

- **Input:** Paste the original meeting text or select a single UTF-8 text file. A blank file stops the run before any model call. You do not need to supply instructions or choose a minutes format. A configured model is required to analyze the meeting.
- **Result:** If the draft passes review, you get a few bullets and a link to the complete Markdown minutes. Non-meeting material produces no minutes file. If the first review finds problems, Meeting Notes revises the draft once. If the revised draft still fails review, you receive the remaining issues and suggested corrections instead of a file.
- **Save location:** Choose an output folder for this meeting, or keep your saved Meeting Notes folder. If neither is set, each meeting gets its own folder. The filename uses the Run's start date and the reviewed title. If that name is taken, Meeting Notes keeps the existing file and adds `-2`, `-3`, and so on to the new filename.
- **After an interruption:** If the minutes were written but the save step hadn't finished, continuing the same Run can save a second copy. Both files are listed in the result.

This example uses the IntLoom 0.6 Kernel Workflow runtime. The current CLI author commands check and build the package but do not offer a `run` command.
