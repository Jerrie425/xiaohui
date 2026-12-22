<h1 align="center"><img src="./src-tauri/icons/128x128.png" width="34" alt="小回图标"> 小回 Xiaohui</h1>

<p align="center">
  Apple 芯片 Mac 上的微信 AI 助手。帮你起草回复，也能在指定的单聊和群聊中自动回复文字或语音。
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.en.md">English</a> · <a href="#先试一句">先试一句</a> · <a href="#从源码构建">从源码构建</a> · <a href="./assets/readme/demo.png">查看静态图</a>
</p>

<p align="center">
  <strong><a href="https://github.com/Jerrie425/xiaohui/releases/download/v0.1.0/Xiaohui-0.1.0-arm64.dmg">下载 Mac 版 0.1.0（DMG）</a></strong> · <a href="https://github.com/Jerrie425/xiaohui/releases/tag/v0.1.0">版本说明与校验值</a>
</p>

适用于 Apple 芯片 Mac，需 macOS 15 或更高版本。打开 DMG，将 Xiaohui 拖入「应用程序」。此版本采用本地签名，尚未经过 Apple 公证。

<img src="./assets/readme/demo.gif" width="100%" alt="声音工作室里选择录音、确认授权并在本机微调，再用同一句话对比仅参考音和微调后的效果">

<p align="center">声音工作室 · 用同一句话对比微调前后的音色。演示采用真实界面和模拟数据，动图无声，进度仅作示意。</p>

[首次启动界面](./assets/readme/welcome.png) · [同时管理两个群聊](./assets/readme/chats.png)

## 先试一句

### 在本机试听声音

打开 **声音工作室**，点击 **安装语音包**。首次下载包括运行工具和约 2.8 GB 的模型，建议预留 6 GB 空间。安装后可以离线使用，无需微信或 API 密钥。

选中 **清语**，输入「我快到了，帮我留个靠窗的位置吧」，点击 **合成试听**。试听只在本机播放，不会发送到微信。清语的[参考录音](./scripts/voice/VOICE.md)来自 Kyutai 的 CC0 志愿者捐声项目。

也可以用自己的录音或已获授权的音色。小回通过 MLX 在本机运行 VoxCPM2，录音不会上传。

- **快速体验** · 建议录 5–12 秒清晰人声，直接作为合成参考，无需训练。
- **本机微调** · 建议录 1–5 分钟，至少要有 30 秒可用语音和 4 段不同内容。LoRA 训练结束后，用同一句台词依次试听 **仅参考音** 和 **微调后**。

### 生成一条回复草稿

1. 在欢迎页点击 **选择服务商**，填写 API 密钥和模型 ID 后保存。之后可在 **模型管理** 中[添加模型](./docs/PROVIDERS.md)。
2. 打开 **AI 聊天**，在「好友消息」中输入「周六下午一起喝咖啡吗？」，在补充要求里写「那天有事，问问周日上午行不行」。
3. 点击 **预览上下文**，核对要发给模型的内容，再点击 **生成回复**。编辑满意后，复制到微信手动发送。

支持 DeepSeek、OpenAI GPT、Claude、豆包、阿里云百炼千问、Grok 和 Gemini。手动生成还可使用兼容 OpenAI 的自定义 HTTPS 接口。自动回复仅使用上述服务商的官方接口。

## 让指定会话自动回复

**开启后，小回会直接在微信里发送消息。** 请先征得会话参与者同意，核对发送对象、回复方式和允许使用的上下文。

1. 登录 Mac 版微信，打开 **微信自动回复**，按提示授予小回「辅助功能」权限。单聊还需要「屏幕录制」权限，用于在本机判断消息方向。
2. 选择单聊或群聊，设置回复模型、口吻和记忆。确认授权后点击 **开启自动回复**。用 **添加会话** 可同时管理多个会话，逐个授权。
3. 让 Mac 保持唤醒和解锁，保留微信及独立会话窗口。点击 **立即暂停** 可停止当前会话。多个会话运行时，也可以 **全部暂停**。

每个会话都能单独切换文字或语音。发送微信语音还需安装 **BlackHole 2ch** 虚拟麦克风，并允许微信使用麦克风。

## 消息和录音去了哪里

- **本机存储** · 录音和音色文件留在 Mac 上。API 密钥存入 macOS 钥匙串。聊天记录保存在本机未加密的 SQLite 数据库中。
- **模型服务商** · 生成回复时，消息和所选上下文会发给服务商，可能包括微信语音转写、口吻样例和会话记忆。调用可能计费。
- **会话记忆** · 可关闭，或选择最近 10、100、1000 条或全部。「全部」指检索范围，实际发送的内容仍受模型上下文长度限制，优先选取近期和相关消息。
- **联网搜索** · 启用后，主题词会发给 DuckDuckGo 和维基百科。请避免包含私人信息。

## 调整说话方式

把下面的提示词交给你常用的 AI，或按[口吻与声音指南](./docs/TRAINING.md)练习。

[制作口吻卡](./docs/prompts/style.md) · [准备录音稿](./docs/prompts/record.md) · [复盘回复和试听效果](./docs/prompts/review.md)

拿到口吻卡 JSON 后，在 **微信自动回复** 里选中会话，展开 **我的聊天方式**。粘贴 JSON，检查并预览后应用到该会话。口吻样例只用于生成回复时的上下文，不会重新训练聊天模型。

## 从源码构建

需要 **Apple 芯片 Mac 和 macOS 15 或更高版本**，以及 Xcode 命令行工具、Python 3.12、Node.js 24、pnpm 11 和 Rust 稳定版。

在项目根目录构建并打开应用。

```bash
bash scripts/build-mac.sh &&
  cd src-tauri/target/release/bundle &&
  open macos/Xiaohui.app
```

构建后也会在 `src-tauri/target/release/` 生成本地签名的 DMG。应用尚未经过 Apple 公证。

---

小回使用 Tauri 2、React、Swift 和 FastAPI 构建。项目独立开发，与微信官方无关。

[参与贡献](./CONTRIBUTING.md) · [报告安全问题](./SECURITY.md) · [Apache-2.0 许可证](./LICENSE)
