# Hello Loom

Hello Loom is Intloom's welcome Loom. Tell it what to call you, and it gives you a friendly greeting with the current local time and weather, followed by a short introduction to Intloom.

## What you provide

Enter a nickname such as **Ada** on one line. After trimming surrounding whitespace, it must contain 1–50 Unicode code points. For example, 😀 counts as one, while a flag made from two regional indicators counts as two. You do not need to provide a file, select a folder or configure an AI model.

## What you receive

- A personalized morning, afternoon or evening greeting in your computer's language.
- The current time and time zone of the computer running Intloom.
- The nearby city and weather, when available.
- A brief explanation of Intloom and how Looms help you complete tasks.
- The Hello Loom version and Loom protocol version.

The result is a text response. Hello Loom does not create or modify files.

## Language and weather

The greeting follows the language of the computer running Intloom. English, simplified and traditional Chinese, Japanese, Korean, Spanish, French, German, Portuguese and Arabic are supported. Other languages use English. The Intloom introduction uses simplified or traditional Chinese to match Chinese-language settings, and English otherwise.

Hello Loom requests nearby weather from wttr.in over HTTPS. The service sees the public IP address of the computer running Intloom. Your nickname stays out of the request. If the service is unavailable or takes longer than five seconds, you still receive the greeting, local time and introduction.

## Availability

Once installed, open the Intloom workspace, press `n` and search for **Hello Loom**. You can use it without a model account.
