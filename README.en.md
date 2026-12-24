<h1 align="center"><img src="./src-tauri/icons/128x128.png" width="34" alt="Xiaohui icon"> Xiaohui 小回</h1>

<p align="center">
  A WeChat AI assistant for Apple silicon Macs. Review drafts or let Xiaohui send text and voice replies in the private and group chats you choose.
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong> · <a href="#try-it-out">Try it out</a> · <a href="#build-from-source">Build from source</a> · <a href="./assets/readme/demo.png">View screenshot</a>
</p>

<p align="center">
  <strong><a href="https://github.com/Jerrie425/xiaohui/releases/download/v0.4.0/Xiaohui-0.4.0-arm64.dmg">Download for Mac · 0.4.0 (DMG)</a></strong> · <a href="https://github.com/Jerrie425/xiaohui/releases/tag/v0.4.0">Release notes &amp; checksums</a>
</p>

Requires Apple silicon and macOS 15 or later. Open the DMG and drag Xiaohui into Applications. This build is ad hoc signed and has not been notarized by Apple.

<img src="./assets/readme/demo.gif" width="100%" alt="Import a recording, fine-tune locally, preview a comforting reply, then choose a simulated WeChat group and send a voice clip">

<p align="center">From a recording to a WeChat voice message. This silent capture uses the real interface, fictional chats and accelerated training.</p>

[First launch](./assets/readme/welcome.png) · [Two chats running](./assets/readme/chats.en.png) · [Search a chat’s memory](./assets/readme/memory.png)

## What’s new in 0.4.0

**Send one voice message straight from Home.** Choose **Quick voice**, verify the WeChat recipient and group size, select a voice and type a line. Send it directly or listen first and send the exact take you heard. Synthesis runs on your Mac. You can use Quick voice without a chat model and it leaves auto-reply settings alone.

| What you want to do | Where to start |
| --- | --- |
| Hear how a question differs from a joke or a reassuring reply | Select a voice card in **Voice**. Enter an incoming message to guide emphasis, a hesitation, a soft laugh or the end of a question. |
| Give each voice its own delivery | In **Delivery and pronunciation**, adjust personality, mood, pauses, speed, expression and pronunciations. Automatic choices use the current context. |
| Improve the next take | Rate previews and confirmed messages with **Like this take**, **Slower** or **More feeling**. Review or clear ratings in **Voice preferences**. |
| Spend less time waiting | **Warm up** loads the local models in advance. Balanced mode can accept a strong first take after audio and transcription checks. Training shows the current stage, step and progress. |
| Pick a reason to start a conversation | Enable proactive messages per chat. Check in on plans or share an idea about an interest. With memory, Xiaohui can skip an opener when there’s no good topic. It waits for a reply before reaching out again. |
| Bring a video, recording or sticker into a draft | In **AI Chat**, add a file. Review the text, visual cues and time-coded speech before approving one request. |

[Chat settings, proactive messages and delivery review](./docs/CHATS.en.md) · [Recording, fine-tuning and listening](./docs/TRAINING.md#english-guide)

## Try it out

Switch between English and Simplified Chinese from the toolbar. The speech examples use Mandarin.

### Listen to a voice on your Mac

Open **Voice Studio** and click **Install voice pack**. Allow 6 GB of free space for the runtime and models. The models account for about 2.8 GB of the download. Once installed, Voice Studio works offline without WeChat or an API key.

Select **Qingyu**, enter “我快到了，帮我留个靠窗的位置吧” and click **Generate preview**. The audio plays locally and nothing is sent to WeChat. Qingyu uses a [CC0 reference recording](./scripts/voice/VOICE.md) from Kyutai’s voice donation project.

For voice cloning, use only your own voice or one you have permission to use. VoxCPM2 runs locally with MLX, so your recordings stay on your Mac.

- **Quick preview** uses a reference clip without training. Aim for 5–12 seconds of clear speech.
- **Local fine-tuning** trains a LoRA adapter. Aim for 1–5 minutes of audio, with at least 30 seconds of usable speech and four distinct segments. Compare the same line using **Reference only** and **Fine-tuned**.

### Compare two readings without labels

Select a voice and enter a line of 4–48 characters. Open **Blind comparison** and choose speed, expression or pauses. Click **Create pair**, play both samples and pick your favorite. The order is random. Choose **No preference** for a tie, or click a choice again to undo.

Each voice learns separately. Speed votes can include an estimate of Mandarin characters per second. Set the matching control to **Automatic** to use that preference in later recordings. Changing the voice or line clears the current pair. [How calibration works](./docs/TRAINING.md#english-guide)

### Send a single voice message

Log into WeChat for Mac and allow Accessibility access. Set **BlackHole 2ch** as the microphone and leave output on your speakers. Allow WeChat to use its microphone. Direct chats also need Screen Recording access for message direction. **Preview** works without the virtual input.

Open **Quick voice** in Home or Voice Studio. Choose a recent chat, check the recipient and enter up to 90 characters. The preview stays in memory for 90 seconds. Editing the line or changing the recipient or voice invalidates it. A draft, a changed conversation or an occupied input stops delivery. Check WeChat if the result is uncertain. Xiaohui will not automatically resend.

### Draft a reply

1. Click **Choose provider** on the welcome screen. Save your API key and model ID. You can [add more models](./docs/PROVIDERS.md) in **Models**.
2. Open **AI 聊天** (Chat). Enter “Coffee on Saturday afternoon?” under **Incoming message**. In the optional instructions, try “I’m busy then. Ask if Sunday morning works.”
3. Check **Preview context**, then click **Generate reply**. Edit the draft and copy it into WeChat to send it yourself.

Choose from DeepSeek, OpenAI GPT, Claude, Doubao, Qwen via Alibaba Cloud Model Studio, Grok and Gemini. Manual drafts also support custom OpenAI-compatible HTTPS endpoints. Automatic replies require an official endpoint from one of the listed providers.

## Turn on automatic replies

**Once enabled, Xiaohui sends messages directly in WeChat.** Get everyone’s consent and check the recipient, reply mode and context first.

1. Sign in to WeChat for Mac. The native controls are tested with WeChat’s Chinese interface. Open **Auto-reply** and grant Xiaohui Accessibility access when prompted. Private chats also require Screen Recording access so Xiaohui can tell incoming and outgoing messages apart on your Mac.
2. Choose a chat, model, reply style and memory range. Confirm access and click **Start auto-reply**. To run multiple chats at once, use **Add chat** and authorize each separately.
3. Keep your Mac awake and unlocked, with WeChat and the separate chat windows open. Click **Pause now** to pause the current chat or **Pause all** to pause all active chats.

You can switch between text and voice in each chat. Sending voice messages requires the **BlackHole 2ch** virtual microphone and microphone access for WeChat.

## Working with attachments

Choose a local file up to 250 MB. Xiaohui extracts up to 4,000 characters on your Mac. Xiaohui reads up to 12 PDF pages and selects up to six frames from an animated sticker or nine from a video. It favors changing frames and merges repeated captions. The first minute of a recording or video soundtrack can include timing, pauses and an approximate local transcript when the voice pack is available. Check names, dates and numbers before you use the result.

A separate experimental option in Chats reads visible images and stickers in new WeChat messages. It starts off, needs Screen Recording permission and skips ambiguous messages. Recognition can miss images or misread text. The original image stays on your Mac. Extracted text or labels can reach your model and appear in history.

## Where your data goes

- **On your Mac**, Voice Studio keeps reference clips, voice profiles and tuning weights. Imported originals remain where you selected them. API keys go in macOS Keychain. Chat history is stored in an unencrypted SQLite database.
- **Voice feedback** keeps up to 64 ratings per voice locally, including paired choices and pace estimates when available. The review list holds up to 60 recent lines in memory across voices and clears on exit. Existing chat history is managed separately.
- **Your model provider** receives the message and selected context. That can include WeChat voice transcripts, selected examples, an optional style summary, relevant notes and conversation memory. API charges may apply.
- **Attachments** stay local. Only the approved extract is sent with a manual request. Changing the text or model requires approval again. A reply may quote content from the extract.
- **Conversation memory** can cover the last 10, 100 or 1,000 messages, or you can turn it off. “All” makes every saved message in that chat eligible for retrieval. Recent and relevant messages take priority within the model’s context window.
- **Web search** sends queries to DuckDuckGo and Wikipedia when enabled. Keep personal details out of queries.

## Personalize your replies

Follow the [style and voice guide](./docs/TRAINING.md) or give one of these prompts to your preferred AI assistant. The guide includes an English walkthrough. The prompt templates are in Chinese.

[Create a style card](./docs/prompts/style.md) · [Write a recording script](./docs/prompts/record.md) · [Review replies and voice samples](./docs/prompts/review.md)

To use a style card, select a chat in **Auto-reply**, expand **My writing style** and paste the JSON. Preview the changes before applying them to that chat. Your examples guide the model through context without retraining it.

## Build from source

You’ll need an **Apple silicon Mac running macOS 15 or later**, Xcode Command Line Tools, Python 3.12, Node.js 24, pnpm 11 and stable Rust.

From the repository root, build and open the app.

```bash
bash scripts/build-mac.sh &&
  cd src-tauri/target/release/bundle &&
  open macos/Xiaohui.app
```

The build also creates a locally signed DMG in `src-tauri/target/release/`. The app has not been notarized by Apple.

---

Xiaohui is built with Tauri 2, React, Swift and FastAPI. It’s an independent project with no affiliation with WeChat.

[Contributing](./CONTRIBUTING.md) · [Report a security issue](./SECURITY.md) · [Apache-2.0 license](./LICENSE)
