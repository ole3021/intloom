# Meeting Notes

Turn one meeting transcript or set of notes into reviewed Markdown minutes and a short list of highlights.

- **Input:** Paste the original meeting text or select a single UTF-8 text file. You do not need to supply instructions or choose a minutes format. A configured model is required.
- **Result:** If the draft passes review, you get a few bullets and a link to the complete Markdown minutes. Meeting Notes revises and reviews a draft at most once if the first review finds problems. Non-meeting material and drafts that do not pass review do not produce a minutes file.
- **Save location:** Optionally select an output folder. Otherwise the file is saved in Meeting Notes' own workspace. The filename uses the Run's start date and the reviewed title; an existing file is never overwritten.

This example uses the IntLoom 0.6 Kernel Workflow runtime. The current CLI author commands check and build the package but do not offer a `run` command.
