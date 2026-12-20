# Opera fallback probe

Opera passed the first real capture attempt using the finalized installed C 1.0.1 capture function and the same independent fixture with asynchronous Web Locks persistence and save-button removal. The result was one target task, Alex load 30, overload true, one task after reload and no mobile horizontal overflow. There were no page crashes or interaction errors.

- Executable: `/Applications/Opera.app/Contents/MacOS/Opera`.
- Application version: 136.0.
- Reported Chromium engine: 152.0.7977.120.
- Launch options: the existing capture options, `executablePath` and `headless:true`; only the executable selection changed.
- Isolation: a new Playwright temporary profile, a local HTTP fixture and no persistent user profile or system configuration changes.

The probe invoked no model and made one browser launch attempt. Because Opera succeeded, Opera Neon and Safari were not attempted. The tested capture implementation is byte-identical in the subsequently archived C 1.0.2 revision; this probe is not a second execution of those packages.

[results.json](results.json) preserves versions, launch options, fixture identity, timing and observations. Screenshots are [initial](opera/initial.png), [desktop](opera/desktop.png) and [mobile](opera/mobile.png). Preserve this evidence rather than overwriting it on later runs.
