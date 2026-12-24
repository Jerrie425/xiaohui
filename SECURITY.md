# 隐私和安全 · Security and privacy

[简体中文](README.md) · [English overview](#english-overview)

## 先确认用途

小回在已登录的 Mac 上操作微信桌面界面。它能代表当前账号直接发送消息，包含会话单独启用的定时开场和空闲续聊。请让参与者知道哪些回复由 AI 生成，并先取得使用聊天内容和声音的许可。对重要决定、转账、身份验证和私人信息，请暂停自动发送并人工核对。模型可能误解上下文，界面自动化也可能受微信版本、窗口和锁屏影响。

- **开启前**　核对会话名称、群人数、选中的模型、记忆范围、回复方式和授权。先用虚构内容测试。请勿同时运行另一个接管相同聊天的助手实例。
- **使用中**　微信的辅助功能权限用于识别窗口和操作输入框。单聊的屏幕录制权限用于本地判断消息方向。微信语音只用微信界面能提供的文字转写。小回不会把屏幕截图发给聊天模型。
- **语音发送**　需要微信的麦克风权限和 BlackHole 2ch 输入。该输入也可能影响其他通话应用。把常用扬声器保留为输出，检查虚拟设备上没有其他音源。训练前先暂停自动语音。
- **不确定时**　点击 **立即暂停** 或 **全部暂停**，到微信原窗口核对最后一条消息。已经发出的内容或提交给服务商的请求无法靠暂停撤回。退出应用后需要时可在 macOS 系统设置中撤销相关权限。

## 数据流和删除

| 数据 | 位置与处理 |
| --- | --- |
| 模型密钥 | macOS 钥匙串的 `org.xiaohui.desktop` 服务。本地服务进程可能在运行期间缓存已授权的密钥。更换服务商、地址或删除配置时清除相应凭据。泄露时请立即到服务商控制台吊销并换新。 |
| 消息、好友、模型配置、用量和导入记忆 | 默认保存在 `~/Library/Application Support/XiaohuiOpen/assistant.db`。SQLite 文件本身未加密。应用内网页存储另有会话设置、口吻样例、记忆引用和发送状态。请保护好本机账户和备份。 |
| 录音和权重 | `~/Library/Application Support/XiaohuiOpen/voice/1/voices/` 下每个音色有独立目录。参考音、授权标记、元数据和微调权重没有单独加密。临时片段仅用于本机处理。删除音色不会删除你选择的原文件或系统备份。 |
| 快捷语音 | 标题和群人数在本机核对。台词由本机语音引擎处理，试听音频仅在内存中短暂保留，最长 90 秒。点击发送会向对应的微信会话提交语音。 |
| 语音评价 | 每个音色最多存 64 次选择、粗略语境和可用的语速估计，偏好记录不含台词、录音或会话标识。盲听的两段音频仅在内存中保留最长 5 分钟，不能作为快捷发送的试听凭证。最近台词最多 60 条，退出时清除。可在「声音偏好」清空。聊天数据库和微信历史另行管理。 |
| 手动添加的资料 | 文件在 Mac 上读取，内容预览可编辑。核对后授权的提取文字和画面标签会随本次请求发给当前模型，回复可能引用其中的片段。PDF、视频和长录音只提取一部分。 |
| 图片与表情 | 微信自动识别为实验功能，默认关闭。需要屏幕录制权限。仅在本机分析可见区域，识别结果可能发给所选模型并写入本地聊天历史。确认来源或边界失败会跳过，误识别仍有可能。 |
| 模型请求 | 消息文本、选择的资料、口吻示例、纠正样例、记忆、微信语音转写和检索片段可能发送到所选服务商。具体以启用的功能为准。自动发送支持[应用列出的官方接口](docs/PROVIDERS.md)，手动模式也可使用你填写的自定义地址。 |
| 外部连接 | 语音包安装和修复需要访问 GitHub、Python 包下载源与 Hugging Face。声音工作室不上传录音。开启联网检索后，提取的主题可能会发给 DuckDuckGo 和维基百科。生成语音回复时，聊天模型仍会收到用于生成文字的上下文。 |

**清空数据** 会移除应用里的聊天、模型配置、钥匙串密钥和会话设置。声音工作室里的音色、原始音频和另存的备份需要单独处理。备份不含密钥、本机音色和 WebView 会话设置。明文导出可能包含完整消息，请优先使用有密码的备份。清除本机数据不会删除微信原记录、收件人已收到的消息或服务商已处理的请求。

## 报告问题

发现可能导致误发或数据泄露的问题时，先停止自动回复并保留脱敏的复现步骤。若仓库 **Security → Report a vulnerability** 可用，请私下提交影响版本、预期行为、实际结果和虚构样本。如果未启用私密报告，可在公开 issue 中仅请求维护者提供私密联系渠道。请勿在公开 issue 或 PR 里提交漏洞细节、密钥、聊天记录、音色权重、真实录音、个人截图或完整日志。

## English overview

Xiaohui drives WeChat’s desktop interface on a signed-in Mac. Auto-replies and optional proactive messages can be sent directly. Obtain permission from participants and speakers first. Disclose use of generated replies and synthetic voices. Verify the selected chat, model, memory scope and output mode. Pause all sessions if delivery is uncertain. Inspect WeChat before sending anything again.

Quick voice synthesizes the line on your Mac. A preview can be reused once within 90 seconds. Only a send action submits a voice message to the selected WeChat conversation. Voice preferences keep up to 64 local ratings per voice, including approximate pace where available, without message text, audio or conversation IDs. Blind comparison clips stay in memory for up to five minutes and cannot be used as send tickets. The session review keeps up to 60 recent lines in memory. Clear ratings per voice or quit to discard the review text. Chat history is managed separately.

Manual attachments are processed on your Mac. Only the reviewed extract is provided for a single model request. The resulting reply can quote it. Experimental automatic image recognition in WeChat is off by default and needs Screen Recording permission. When enabled, extracted text or visual labels from a visible image can be shared with your model and saved in history. Treat recognized content as untrusted. Check names, dates and numbers before sending.

API keys use macOS Keychain. The local database, WebView data and voice files are not individually encrypted. The table above gives their locations. Selected context can go to your provider. Optional search can send topics to DuckDuckGo and Wikipedia. Installing the voice pack contacts download hosts. Voice import, fine-tuning and synthesis run locally. Sending a voice message delivers synthesized audio through WeChat. Clearing chat data leaves voice profiles, original audio and external backups in place. Remove these separately.

If a key is exposed, revoke it at the provider. For suspected vulnerabilities, use **Security → Report a vulnerability** if available, or open a minimal issue requesting a private channel. Keep private data, exploit details, recordings and credentials out of public reports. Include the app and macOS versions and a minimal reproduction using synthetic data in the private report.
