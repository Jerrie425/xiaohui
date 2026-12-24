# 调整口吻和声音 · Style and voice

[中文首页](../README.md) · [English guide](#english-guide) · [录音来源](../scripts/voice/VOICE.md)

想改「说什么」，先做口吻卡。想改「听起来像谁」，再试声音工作室。两项可以分开使用，试听不需要配置聊天模型。

## 做一张自己的口吻卡

1. 选 6 到 12 句自己会说的话。挑几种不同场景，例如临时改时间、接一个玩笑、安慰朋友和结束聊天。把真实姓名、账号、地址和具体行程换成虚构内容。
2. 打开 **声音工作室 → AI 练习提示词**，复制[制作口吻卡](prompts/style.md)的提示词。把它和改写过的例句交给自己的 AI。只粘贴愿意发给该服务的内容。小回不会自动导出微信记录。
3. 复制 AI 返回的 JSON，在 **微信自动回复 → 我的聊天方式** 中检查预览。核对规则和示例后再应用。应用会替换当前会话的口吻说明和短句，同一条来信的新示范覆盖旧示范，最多保留 30 组。选择熟人模式来使用这些示范。
4. 用三条没出现在示范里的来信试试。每次只改一个问题，例如句子太长、总在反问或每句都加语气词。可以用[复盘提示词](prompts/review.md)整理反馈。

这是一个可导入的虚构示例。

```json
{
  "version": 1,
  "guide": "先接对方说的事。能一句讲清就用一句，约时间时直接说自己的空档。",
  "examples": ["我刚下车，走过来五分钟", "好呀，靠窗那桌见", "等下，咖啡我顺路带"],
  "corrections": [
    {"incoming": "明天还是老地方？", "reply": "嗯，还是那家。下午三点行吗？"}
  ]
}
```

口吻卡作为生成时的上下文使用。它不会修改聊天模型的权重，也不能更换服务商、设定收件人或开启自动发送。格式校验只能拦截部分敏感内容，请自行检查每一句。

## 用自己的录音合成

请只用自己的声音，或已获得明确授权用于训练、合成及预期用途的录音。向收件人说明自动回复和合成语音的使用方式。撤回授权后，先暂停使用该音色的会话，再在声音工作室删除音色。

1. 在 **声音工作室** 安装语音包。下载时需要联网和约 6 GB 可用空间。安装后可以断网完成导入、微调和试听。遇到中断，重新点击安装或 **校验或修复语音包**。
2. 在安静房间保持麦克风位置稳定。用正常语速说几句完整的话，句间自然停顿。录音稿可以用[这个提示词](prompts/record.md)生成。去掉背景音乐、回声和其他人的声音。
3. 点 **创建音色**，选择方式、文件和名称，确认授权后开始。支持 WAV、M4A、MP3、AIFF、FLAC、CAF，一次 1 至 24 个文件，合计最多 12 分钟、350 MB。优先用未压缩的单声道 PCM WAV。
4. 保存后试听一句录音里没有的话。微调音色可对比 **仅参考音** 和 **微调后**。换一个疑问句和一个带数字的长句再听，注意吞字、错读、语速和尾音。觉得参考音更自然，就用原录音另存快速音色。
5. 在 **微信自动回复 → 小回的语音** 中为目标会话选定音色。试听只在本机播放，发送微信语音还要配置虚拟麦克风。训练与合成共用引擎，训练前先暂停需要语音的会话。

| 模式 | 录音建议 | 实际处理 | 保存内容 |
| --- | --- | --- | --- |
| 快速体验 | 建议 5–12 秒，选择时至少 3 秒 | 从可辨认人声中选取参考片段，合成新句子 | 参考音和音色信息 |
| 本机微调 | 建议 1–5 分钟，清理后至少 30 秒且至少 4 段 | 自动切分、去重、本地转写、训练、验证并选择权重 | 参考音、音色信息和 LoRA 适配器 |

如果提示可用时长不足，请补录不同内容。把同一段重复多次可能会被去重。音色不是身份凭证，模型无法保证还原每个发音、方言或情绪。

### 把声音调到适合日常聊天

选中音色，展开 **说话方式与读音**。建议先保持「随内容」和「平衡」，用同一条消息反复试听，每次只改一项。

- 语速与情绪是合成偏好。「舒缓」适合安慰，「轻快」可以试问候。音色支持从录音估计音高范围、语速与停顿，供候选筛选参考。短样本可能无法可靠估计。
- 「优先速度」会尽早采用通过检查的候选。「多挑一遍」在时间允许时最多对比四次。模型仍可能读错字或错过一句话的语气。
- 每个音色最多保存 16 条读音。用容易读对的同音字替换读音，在试听里先检查多音字和人名。替换只作用于语音，文字记录保持原样。
- 设置对使用该音色的所有会话生效。用同一句没录过的内容对比仅参考音和微调后，再换一条语速不同的句子复查。先核对有没有漏词，再听音色与停顿。

## English guide

**Writing style.** Use [the style prompt](prompts/style.md) with your own AI and a few anonymized examples that cover different situations. The templates and app labels are in Chinese. Ask for a version 1 JSON card like the example above. In **微信自动回复 → 我的聊天方式**, preview each field before applying. This replaces the selected chat’s guide and short phrases, merges example pairs by incoming text and retains up to 30 pairs. Use 熟人 mode for examples. Matching examples can go to the chat provider. No LLM weights are updated.

**Voice.** Only import your own recordings or recordings licensed for training, synthesis and your intended use. Let recipients know that the voice is synthetic. Install the voice pack in **声音工作室**. Select **创建音色**, choose files, name the voice and confirm permission. Use 5–12 seconds of clear, single-speaker audio for a reference voice, or 1–5 minutes for on-device tuning. Tuning needs at least 30 usable seconds across at least four clips after filtering. Select up to 24 WAV, M4A, MP3, AIFF, FLAC or CAF files totalling no more than 12 minutes and 350 MB.

**Listen before sending.** Use the same new line for **仅参考音** (reference only) and **微调后** (with adapter). Try a question and a longer line with numbers. A lower loss cannot guarantee a more natural delivery. Save a quick voice separately if you prefer the reference. Preview works offline without WeChat. Select a voice per conversation in **小回的语音**. Pause automatic voice replies before training. Remove a voice from Voice Studio when permission ends. Deletion does not erase the original recordings or any copies.

**Delivery and pronunciation.** Choose a voice and start with automatic pace and expression. Change one setting per listen. Candidate selection can favor speed or compare up to four takes if time permits. When enough clean audio is available, the app estimates pacing, pauses and pitch range to help select takes. Each voice can store up to 16 pronunciation substitutions. They affect speech only and apply to previews and all chats using that voice. Test short and long lines that were absent from the recordings.

## Implementation notes

- [Import](../scripts/voice/studio.py) uses the system audio converter to decode mono 24 kHz PCM. It trims quiet edges, filters near-silence and excessive clipping, and deduplicates identical processed clips. [Qwen3 ASR](https://huggingface.co/mlx-community/Qwen3-ASR-0.6B-4bit) runs on the Mac. Training transcripts stay in memory. Temporary clips are cleaned on exit. The next import removes abandoned staging directories after interrupted runs.
- [Training](../scripts/voice/adapt.py) freezes the pinned [VoxCPM2 base model](https://huggingface.co/mlx-community/VoxCPM2-4bit). Rank-8 LoRA layers update the query, value and output projections in the final three diffusion transformer attention blocks. This trains 178,176 scalar parameters on the pinned model. The base weights remain unchanged.
- A separate validation split takes the fourth clip and every fifth clip thereafter. The first clip is the reference and stays in training. With target features `x` and Gaussian noise `z`, the estimator sees `x + t · (z − x)` and learns the velocity `z − x` with mean squared error. See the [upstream flow implementation](https://github.com/OpenBMB/VoxCPM/blob/main/src/voxcpm/modules/locdit/unified_cfm.py).
- AdamW uses a learning rate of 0.00035, batch size 16, gradient norm limit 1 and 48–480 updates. The trainer evaluates a fixed validation batch every eight steps and at the end. It saves the best trained checkpoint. A score measures a reconstruction objective on a small sample. Listen to decide which voice to use.
- [Loading](../scripts/voice/profiles.py) checks profile identifiers, file sizes and hashes. [Rendering](../scripts/voice/render.py) applies the chosen adapter in a fresh process. The reference-only comparison skips that adapter. Custom voices never use the built-in speaker’s continuation clips. See [data handling](../SECURITY.md) for storage locations.
