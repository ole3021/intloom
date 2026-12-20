# Meeting Notes

Turn one meeting transcript or set of notes into reviewed Markdown minutes and a short list of highlights.

- **Input:** Paste the original meeting text or select a single UTF-8 text file. A blank file stops the run before any model call. You do not need to supply instructions or choose a minutes format.
- **Models** — Choose a `default` model for drafting and revisions and a `reasoning` model for analysis and review. You can assign the same model to both purposes. Only use models you trust with the original transcript.
- **Reasoning effort** — With automatic settings and compatible models, analysis uses low effort, the first review and any revision use medium, and a final check after revision uses high. The initial draft uses the service default. You can change these choices for a single run.
- **Result:** If the draft passes review, you get the highlights and the location of the saved Markdown minutes. Non-meeting material produces an explanation instead of a file. If the first review finds problems, Meeting Notes revises the draft once. If the revised draft still fails review, you receive the remaining issues and suggested corrections.
- **Check delivery:** A completed task can return an explanation without a document. Read the summary and check the file list with `intloom result RUN_ID`. Use `intloom result RUN_ID --files` to see just the recorded files.
- **Save location:** Choose an output folder for this meeting, or keep your saved Meeting Notes folder. If neither is set, each meeting gets its own folder. The filename uses the Run's start date and the reviewed title. If that name is taken, Meeting Notes keeps the existing file and adds `-2`, `-3`, and so on to the new filename.
- **After an interruption:** If the minutes were written but the save step hadn't finished, continuing the same Run can save a second copy. Both files are listed in the result.

Provide either the original text:

```json
{ "prompt": "Lee: Start with a 10% rollout. Maya: Agreed. I will check the results on Friday." }
```

Or one file on the computer running Intloom:

```json
{ "files": ["/absolute/path/meeting.txt"] }
```

Use one of these inputs at a time. Keep your original transcript or notes in the input; Meeting Notes chooses the minutes format.
