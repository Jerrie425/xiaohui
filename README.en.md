<h1 align="center"><img src="./src-tauri/icons/128x128.png" width="34" alt="Xiaohui icon"> Xiaohui 小回</h1>

<p align="center">
  A WeChat AI assistant for Apple silicon Macs. Review drafts or let Xiaohui send text and voice replies in the private and group chats you choose.
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong> · <a href="#try-it-out">Try it out</a> · <a href="#build-from-source">Build from source</a> · <a href="./assets/readme/demo.png">View screenshot</a>
</p>

<p align="center">
  <strong><a href="https://github.com/Jerrie425/xiaohui/releases/download/v0.3.0/Xiaohui-0.3.0-arm64.dmg">Download for Mac · 0.3.0 (DMG)</a></strong> · <a href="https://github.com/Jerrie425/xiaohui/releases/tag/v0.3.0">Release notes &amp; checksums</a>
</p>

Requires Apple silicon and macOS 15 or later. Open the DMG and drag Xiaohui into Applications. This build is ad hoc signed and has not been notarized by Apple.

<img src="./assets/readme/demo.gif" width="100%" alt="Voice Studio shows how to select a recording, confirm consent, fine-tune locally and compare the same line with and without fine-tuning">

<p align="center">Voice Studio compares two takes of the same line. This silent demo shows the real interface with simulated data and timing.</p>

[First launch](./assets/readme/welcome.png) · [Two live chats](./assets/readme/chats.en.png) · [Search a chat’s memory](./assets/readme/memory.png)

## What’s new in 0.3.0

**Home, Chats, Memory, Voice and Settings** cover the main workflow. Home shows active conversations, today’s replies and any deliveries that need review. Use the chat bubble in the toolbar to draft a message without sending it.

| What you want to do | Where to start |
| --- | --- |
| Give each voice its own delivery | In Voice, select a profile and adjust pace, expression and take selection. Add pronunciations for tricky names. Previews and WeChat voice messages share the same settings. |
| Remember who said what | Search Memory by phrase or filter by nickname, preference, recent event or shared joke. Pin a note to one member, set an expiry, and edit or remove it later. |
| Get shorter or more thoughtful replies | Rate a recent reply or rewrite it as an example. Each chat has its own preferences. Undo up to three recent changes to statistics or ratings. |
| Leave room for people to finish typing | Choose a reply pace in Chats. Xiaohui groups short bursts from one sender. Smart participation checks whether someone else has stepped in before sending. |
| Draft a reply from a file | In AI Chat, attach a file and check the locally extracted text. Edit the excerpt and approve it for one generation with the selected model. |

[Chat settings, proactive messages and delivery review](./docs/CHATS.en.md) · [Recording, fine-tuning and listening](./docs/TRAINING.md#english-guide)

## Try it out

The interface is in Chinese. Look for the labels in bold.

### Listen to a voice on your Mac

Open **Voice Studio** and click **Install voice pack**. Allow 6 GB of free space for the runtime and models. The models account for about 2.8 GB of the download. Once installed, Voice Studio works offline without WeChat or an API key.

Select **Qingyu**, enter “我快到了，帮我留个靠窗的位置吧” and click **Generate preview**. The audio plays locally and nothing is sent to WeChat. Qingyu uses a [CC0 reference recording](./scripts/voice/VOICE.md) from Kyutai’s voice donation project.

For voice cloning, use only your own voice or one you have permission to use. VoxCPM2 runs locally with MLX, so your recordings stay on your Mac.

- **Quick preview** uses a reference clip without training. Aim for 5–12 seconds of clear speech.
- **Local fine-tuning** trains a LoRA adapter. Aim for 1–5 minutes of audio, with at least 30 seconds of usable speech and four distinct segments. Compare the same line using **Reference only** and **Fine-tuned**.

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

Choose a local file up to 250 MB. Xiaohui extracts up to 4,000 characters on your Mac. A PDF can contribute its first 12 pages, a GIF up to three frames and a video up to six frames. For recordings, the first minute is analyzed for volume and pauses. A transcript is included when local speech recognition is available. Check names, dates and numbers before you use the result.

A separate experimental option in Chats reads visible images and stickers in new WeChat messages. It starts off, needs Screen Recording permission and skips ambiguous messages. Recognition can miss images or misread text. The original image stays on your Mac. Extracted text or labels can reach your model and appear in history.

## Where your data goes

- **On your Mac**, Voice Studio keeps reference clips, voice profiles and tuning weights. Imported originals remain where you selected them. API keys go in macOS Keychain. Chat history is stored in an unencrypted SQLite database.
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
