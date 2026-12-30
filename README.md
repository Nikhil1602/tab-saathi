<div align="center">

<img src="icons/128.png" width="88" alt="Tab Saathi logo">

# Tab Saathi

**Tell your browser what to do, by voice or text, and watch it get done.**

![Version](https://img.shields.io/badge/version-0.5.0-1f6bff?style=flat-square)
![Status](https://img.shields.io/badge/status-prototype-f59e0b?style=flat-square)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-0b1840?style=flat-square)
![Chrome 123+](https://img.shields.io/badge/Chrome-123%2B-1f6bff?style=flat-square&logo=googlechrome&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-no%20build%20step-f7df1e?style=flat-square&logo=javascript&logoColor=black)
![AI providers](https://img.shields.io/badge/AI%20providers-10-0f9cc4?style=flat-square)
![Voice providers](https://img.shields.io/badge/voice%20providers-9-0f9cc4?style=flat-square)

<a href="https://www.producthunt.com/products/tab-saathi" target="_blank" rel="noopener noreferrer">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1383649&amp;theme=dark">
    <img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1383649&amp;theme=light" width="250" height="54" alt="Tab Saathi on Product Hunt">
  </picture>
</a>

[Features](#features) · [Install](#install) · [Voice](#voice-control) · [Safety](#safety) · [Privacy](#privacy) · [Project layout](#project-layout)

<img src="docs/tab-saathi-product-demo.gif" width="720" alt="Demo of Tab Saathi: choosing an AI, speaking a task, filling in a lead form, and asking for approval before saving">

<sub>Demo with sample data. The form filling is slowed down so you can follow it.</sub>

</div>

Tab Saathi is an AI agent that lives in the browser's side panel. Give it a task and it reads the page, clicks, types and scrolls in your own tab, with a visible cursor so you can follow along. You bring your own AI key, so you choose the model and pay the provider directly.

> **Early version.** It is tested on sample pages and still being tried on real websites. Watch it while it works.

## Features

<img src="docs/images/hero.png" alt="Tab Saathi filling in a sales lead form and asking for approval before saving it">

- **Voice or text.** Speak in English, Hindi, mixed Hindi and English, or 10 other Indian languages. Coverage depends on the voice provider.
- **Works where you're signed in.** It uses your own tab, so there's no separate browser or login.
- **You stay in control.** Pause, stop or redirect it at any time. It asks before it sends, pays or deletes.
- **Full access mode.** Turn the questions off when you trust the task.
- **Clear usage.** Tokens, speed, voice time and a daily limit in one place.
- **Plain messages.** Provider limits are waited out where possible, and errors are explained in everyday words.
- **Light, dark and system themes.**

<img src="docs/images/welcome-voice-usage.png" alt="The welcome screen, voice control with a sound wave, and the usage page">

### Supported providers

| AI | Voice |
|---|---|
| Anthropic, OpenAI, Google, Groq, DeepSeek, Mistral, Hugging Face, OpenRouter | Deepgram, ElevenLabs, Sarvam, Soniox, Azure Speech, Google Speech-to-Text, Groq Whisper |
| Ollama and any OpenAI-compatible server | SonicDiar (local) and any OpenAI-compatible speech server |

The AI model must support tool calling.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the project folder.
4. Click the Tab Saathi icon and press **Let's Start**.
5. Choose an AI provider, paste your key, and press **Check key and load models**.

It should also load in Microsoft Edge from `edge://extensions`, but that hasn't been tested yet. Firefox and Safari aren't supported.

### Try these first

- `Summarise this page in five points`
- `Open YouTube and search for lofi music`
- `Fill in this form with sample details, but don't submit it`

## Voice control

Choose a provider in **Settings > Voice**, then press the microphone. The first time, a tab opens to ask for permission.

| Provider | When text appears |
|---|---|
| Deepgram, ElevenLabs, Sarvam, Soniox, SonicDiar | While you speak |
| Azure, Google, Groq Whisper, custom server | After each sentence |

Say **"pause"**, **"continue"** or **"stop"** while it works. Approvals always need a click.

<details>
<summary><b>Use SonicDiar on your own computer</b></summary>

1. Install the SonicDiar Python wheel: `pip install <wheel file>`
2. Start the bridge:

   ```bash
   python own-stt/bridge.py --models path/to/audio-pipeline/models
   ```

3. Choose **SonicDiar** in **Settings > Voice**.

Add `--no-indic` on computers with little memory. Audio stays on your computer, and each recording is deleted when you stop.

</details>

## Safety

| | Default | Full access |
|---|:---:|:---:|
| Search, scroll and fill in fields | Yes | Yes |
| Open a site you didn't name | Asks | Yes |
| Submit forms, send or post | Asks | Yes |
| Pay or delete | Asks | Asks, unless you turn this off |
| Type into password, card or one-time code fields | No | No |

- **Stop** with the button or <kbd>Esc</kbd>. Closing the panel also stops it.
- **Pause** by clicking or typing in the page.

The rules recognise buttons and fields by their names, so an unusual one can be missed. Web pages can also contain text that tries to mislead an AI. Don't use Tab Saathi on banking or other critical accounts.

<img src="docs/images/settings.png" alt="Settings for AI providers, control and themes">

## Privacy

- The page's text, and sometimes a picture of it, goes to the AI provider you choose while a task runs.
- Your voice goes to the voice provider you choose, only while the microphone is on.
- The project has no server of its own. Settings and usage history stay in your browser.
- With **Remember my keys** on, keys are stored unencrypted in your Chrome profile. With it off, they're forgotten when Chrome closes.

## Known limits

- Chrome shows a "started debugging this browser" bar while a task runs.
- It can't work on Chrome's own pages, the Web Store, or frames from other sites.
- Google Sheets, Figma, maps and games give slow or poor results.
- No file uploads yet.

Something not working? **Settings > Control > Copy task report** copies the steps of your last task, without page contents or keys. Read it before you share it.

## Project layout

```text
manifest.json        Extension settings and permissions
background.js        Opens the side panel
sidepanel.*          The interface
mic.*                Asks for microphone permission
lib/
  agent.js           The task loop and the checks before each step
  page.js            Reads the page and draws the cursor
  browser.js         Mouse, keyboard, tabs and screenshots
  risk.js            Rules for what needs approval
  models.js          AI providers
  voice.js           Microphone and voice providers
  errors.js          Plain-language error messages
  store.js           Settings, keys and usage
  visual.js          The globe and sound wave
  picker.js          Themed dropdowns
  worklet.js         Prepares microphone audio
own-stt/bridge.py    Connects SonicDiar
```

There's no build step. After editing, press the reload arrow on `chrome://extensions` and reopen the panel.

## Credits

[Poppins](https://github.com/itfoundry/Poppins) is used under the [SIL Open Font License](fonts/OFL.txt). Google Chrome is a trademark of Google LLC. This project isn't affiliated with or endorsed by Google. The demo and screenshots use sample data.

<div align="center">

Made with ❤️ by **Nikhil**

</div>
