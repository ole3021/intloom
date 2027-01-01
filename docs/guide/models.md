# Connecting and Choosing AI Models {#models}

You can skip this step for Hello Loom. For your first Meeting Notes run, tell Intloom which AI account to use and which models should draft and review the minutes.

## Start in Run Setup {#start}

In Run Setup for Meeting Notes, press `m`. If models are missing, you can also use `Tab` to select **Configure models** and press `Enter`.

If the form isn't open yet, press `n` in Runs and search for `Meeting Notes`. Press `↓` to select it, then `Enter` to open the form.

Check that you're allowed to send the meeting content to the service and that you understand any costs. Try fictional meeting notes first.

## Connect Your Account {#connect}

If you already have a working connection, you can go straight to choosing a model. For your first connection, select the service that matches your account. For the first connection to a preset service, Intloom supplies the address and creates an ID. Expand **Advanced** only to customize the name, ID or service options. Check the destination and account, then press `y` to save and continue.

- **ChatGPT sign-in**: Sign in through your browser, return to the workspace, and let Intloom sync the models available to your account.
- **API key**. Choose **MiniMax China**, **OpenCode Zen** or **OpenAI · API Key** for the corresponding account. The workspace pauses during authorization. Wait for `API key (hidden):` in the terminal, enter your key, and press `Enter`. Nothing appears as you type. Keep the key out of the meeting notes.
- **Other compatible service**: Ask the provider for the service address and exact model ID. Choose **No authentication** only if the service explicitly allows it.

If Intloom can't save your login or API key, [check the system credential store](faq.md#credentials).

## Choose Models for Two Purposes {#choose}

Press `.` on a model for its JSON, tool calling, combined tool and JSON, and reasoning capabilities. Unknown means the catalog has no answer. Check tool and JSON support together if the operation needs both.

1. In the model list, press `/`, enter a name, and press `Enter` to finish searching. Highlight the model, check the account, and press `Enter` again to select it. If you're already on the **Apply** step, go straight to checking the purposes.
2. If both Default and Reasoning are unset, both start checked. Default handles drafting and revision; Reasoning handles analysis and review. You can start with one compatible model for both.
3. Check **Save to**. Keep **This Loom** to apply your choice only to Meeting Notes. Press `s` to apply, then `y` if prompted to confirm.
4. Back in Run Setup, check that both purposes are set. Saving your model choices leaves the run waiting for you to start it.

To use different models, press `Enter` to uncheck one purpose, save the first choice, then select a model for the remaining purpose.

## What If the Model Is Missing? {#missing}

Check that you've selected the right account and enabled the model. If account sync failed, refresh the account's model list separately. A model listed in a built-in catalog may still be unavailable to your account.

Next: [Running a Loom](run.md). To switch accounts or adjust an individual step, see [Managing Connections](../cli/workspace/providers.md) and [Configuring Models](../cli/workspace/models.md).
