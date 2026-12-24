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

### 让试听结果影响下一条

先选一个音色，在试听来信里填「我终于通过了」，再换成「今天有点委屈」。即使回复都是「嗯，我在听」，上下文也会影响轻重和停顿。按钮中的安慰、调侃、撒娇和认真场景可用作练习。需要控制读音时先填词典，再试听人名、数字和结尾。情绪指导不会额外往原话里插入语气词，也不保证每次都能准确表达。

- **预热音色** 会加载合成和校对模型。选中快捷语音收件人或开启语音回复时也会尝试预热。工作进程空闲约两分钟后退出。换音色需要重新核对权重。
- **平衡模式** 先检查音量、停顿、音高变化、语速和转写。首版符合要求就用它，必要时再比较其他候选。偏好只影响筛选和合成指导，不直接修改录音音高。
- 试听后或在 **声音偏好** 里评价一条语音。比如连续给问句选「慢一点」，之后的问句会更偏向舒缓。每个音色有独立偏好，相似语境和近期评价权重更高。手动指定的语速、停顿和情绪表现优先。再次点击可撤销，换选项可修改。
- 评价在这台 Mac 上更新偏好，不会改写微调权重。每个音色最多保留 64 条评价。最近 60 条台词仅保存在本次运行的内存中。删除音色或清空本音色评价会移除这部分记录。只听「仅参考音」时不会记录评价。

### 盲听和语速校准

1. 选中音色，在「试听内容」填一句 4–48 字的日常对话。比如「窗外雨停了，要不要出去走走？」。比较停顿时最好用两个短句，中间加上逗号。
2. 展开 **盲听对比**，选语速、情绪起伏或停顿，生成两段。A 和 B 的顺序随机。可在五分钟内重复播放，听完两段才可以选择。没有可用差异时会提示换一句。安慰或严肃语境可能限制情绪起伏的比较。
3. 选更像自己的那段。选「差不多」会移除本组投票。再点已选项也能撤销。偏好只影响当前音色本次比较的维度。手动设置优先，需要启用学习结果时把相应控制设为「随内容」。
4. 建议分别用一句问话、一句日常陈述和一句长一点的解释来听。每次更新给近期和相似场景的反馈较高权重。音色相同、场景不同，参考语速也可能不同。

**速度怎么变**　比较语速时，两段来自同一次表演。系统以相似的波形片段交叠调整时长，检查音高和转写。校准使用每秒汉字数的粗略估计，太短或包含数字、拉丁字母的台词跳过这个估计。其他情况下仍会参考快慢方向。新结果若出现明显变调或转写变差，会尝试更小的改动，必要时保留原始语音。比较“慢一点”的效果时，请保持同一句台词、情绪和停顿不变。切换表演方式会改变原始时长。安慰或犹豫时可能保留较舒缓的语速。

**为什么有的句子比较慢**　「平衡」会根据句子长度、情绪和分句位置选择先试的读法。语音和内容检查都通过时可以提前结束。不确定的读字或异常噪声仍可能需要多次生成。「多挑一遍」保留更完整的比较。盲听的两段音频只在本机内存中使用，不会成为发送凭证。

## English guide

**Writing style.** Use [the style prompt](prompts/style.md) with your own AI and a few anonymized examples that cover different situations. The templates and app labels are in Chinese. Ask for a version 1 JSON card like the example above. In **微信自动回复 → 我的聊天方式**, preview each field before applying. This replaces the selected chat’s guide and short phrases, merges example pairs by incoming text and retains up to 30 pairs. Use 熟人 mode for examples. Matching examples can go to the chat provider. No LLM weights are updated.

**Voice.** Only import your own recordings or recordings licensed for training, synthesis and your intended use. Let recipients know that the voice is synthetic. Install the voice pack in **声音工作室**. Select **创建音色**, choose files, name the voice and confirm permission. Use 5–12 seconds of clear, single-speaker audio for a reference voice, or 1–5 minutes for on-device tuning. Tuning needs at least 30 usable seconds across at least four clips after filtering. Select up to 24 WAV, M4A, MP3, AIFF, FLAC or CAF files totalling no more than 12 minutes and 350 MB.

**Listen before sending.** Use the same new line for **仅参考音** (reference only) and **微调后** (with adapter). Try a question and a longer line with numbers. A lower loss cannot guarantee a more natural delivery. Save a quick voice separately if you prefer the reference. Preview works offline without WeChat. Select a voice per conversation in **小回的语音**. Pause automatic voice replies before training. Remove a voice from Voice Studio when permission ends. Deletion does not erase the original recordings or any copies.

**Delivery and pronunciation.** Choose a voice and start with automatic pace and expression. Change one setting per listen. Candidate selection can favor speed or compare up to four takes if time permits. When enough clean audio is available, the app estimates pacing, pauses and pitch range to help select takes. Each voice can store up to 16 pronunciation substitutions. They affect speech only and apply to previews and all chats using that voice. Test short and long lines that were absent from the recordings.

**Warm-up and ratings.** Use **Warm up** to load synthesis and transcription locally. A single worker is reused and exits after roughly two idle minutes. The **Balanced** setting accepts a strong first take or compares further candidates when the transcript, timing or dynamics need work. A voice personality guides delivery. Sensitive contexts can tone down a playful choice.

Use **Voice preferences** to review previews and confirmed sends. Ratings on similar lines and recent ratings have more influence. Click again to undo or choose another option to change a rating. Each voice keeps up to 64 ratings locally. The last 60 lines across voices live only in memory during the session. Ratings update preferences without retraining the LoRA adapter. Reference-only comparisons do not count.

**Blind comparison.** Enter 4–48 characters, select speed, expression or pauses, and create a pair. Use a comma between two phrases for a pause comparison. Both samples are available for five minutes, in random order, in memory only. Play both, choose a favorite or mark a tie. Selecting the same option again removes that vote. If the two readings are too similar or unclear, use a different sentence. A sensitive context may limit comparisons of expressiveness.

**Pacing.** Speed trials use one performance at two tempos. Waveform-similarity overlap-add adjusts the duration within a narrow range. The renderer checks the pitch and transcript before using the result. If they drift, it tries a smaller change or keeps the original. For suitable Mandarin lines, the app also estimates a pace in characters per second. Short lines, numbers and Latin characters do not contribute a measured rate. Ratings are scoped to one voice. Recent ratings and similar situations carry more weight. Manual settings override the learned preference. Keep the words, emotional setting and pauses fixed when checking a speed change. A new performance can have a different duration. Comforting and hesitant readings may keep a gentler pace.

**Latency.** Balanced mode selects the order of candidates from the delivery style, phrase length and punctuation. It can stop after one strong candidate or compare more readings if pronunciation or acoustic checks are inconclusive. A comparison pair cannot be submitted as a WeChat message.

## Implementation notes

- [Import](../scripts/voice/studio.py) uses the system audio converter to decode mono 24 kHz PCM. It trims quiet edges, filters near-silence and excessive clipping, and deduplicates identical processed clips. [Qwen3 ASR](https://huggingface.co/mlx-community/Qwen3-ASR-0.6B-4bit) runs on the Mac. Training transcripts stay in memory. Temporary clips are cleaned on exit. The next import removes abandoned staging directories after interrupted runs.
- [Training](../scripts/voice/adapt.py) freezes the pinned [VoxCPM2 base model](https://huggingface.co/mlx-community/VoxCPM2-4bit). Rank-8 LoRA layers update the query, value and output projections in the final three diffusion transformer attention blocks. This trains 178,176 scalar parameters on the pinned model. The base weights remain unchanged.
- A separate validation split takes the fourth clip and every fifth clip thereafter. The first clip is the reference and stays in training. With target features `x` and Gaussian noise `z`, the estimator sees `x + t · (z − x)` and learns the velocity `z − x` with mean squared error. See the [upstream flow implementation](https://github.com/OpenBMB/VoxCPM/blob/main/src/voxcpm/modules/locdit/unified_cfm.py).
- AdamW uses a learning rate of 0.00035, batch size 16, gradient norm limit 1 and 48–480 updates. The trainer evaluates a fixed validation batch every eight steps and at the end. It saves the best trained checkpoint. A score measures a reconstruction objective on a small sample. Listen to decide which voice to use.
- [Loading](../scripts/voice/profiles.py) checks profile identifiers, file sizes and hashes. [Rendering](../scripts/voice/render.py) loads the selected adapter in a local worker and reloads the base model when the adapter changes. The reference-only comparison skips that adapter. Custom voices never use the built-in speaker’s continuation clips. See [data handling](../SECURITY.md) for storage locations.
