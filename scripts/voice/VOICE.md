# 清语的录音与模型

清语是小回使用的一种合成音色。每次回复由本机模型按照新的文字生成。提供参考录音的志愿者没有说过这些新句子，也不代表其本人或观点。

## 录音来源

[Kyutai Unmute Voice Donation Project](https://huggingface.co/kyutai/tts-voices#voice-donations) 的志愿者捐声目录以 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 公开。项目的[捐声说明](https://kyutai.org/next/legal/Terms%20of%20Use%20-%20Unmute%20Voice%20Donation%20Project%20v1.pdf)说明了参与条件和合成用途。

- [3973.wav 原录音的固定版本](https://huggingface.co/kyutai/tts-voices/blob/323332d33f997de8394f24a193e1a76df720e01a/voice-donations/3973.wav)
- 文件 SHA-256 为 `13e481b8382fea920fb3757f3b972b95205f3c9664e3425f4cbac9a0c03396ad`
- 只保留原始英文朗读的第 4.47 至 9.96 秒，去掉录音前段的授权声明，首尾淡化、调整电平。文件为单声道 24 kHz PCM。没有在录音中拼入合成片段。
- 应用内 `qingyu.wav` 的 SHA-256 为 `029fac0dbefa89b0282d7252ec4f60abd15dceac530e523b872aa5f615f7f9c0`

## 语音合成

[OpenBMB VoxCPM2](https://github.com/OpenBMB/VoxCPM) 的 [MLX 4 位版本](https://huggingface.co/mlx-community/VoxCPM2-4bit/tree/dc9e5c187858da5f4a13dc4c247e297339216381) 在本机运行。按原项目的 Apache 2.0 许可提供。安装程序按固定版本下载模型，再依据 `qingyu.json` 校验。语气指令来自本机预置列表。微信语音、联系人和试听文字均不会作为音色样本，也不上传到语音服务。

## 语气示范与本机校对

清语是内置音色。你也可以在声音工作室导入本人或已获授权的录音。自定义音色不使用清语的语气示范。`qingyu-calm.wav`、`qingyu-bright.wav`、`qingyu-ask.wav`、`qingyu-reflect.wav` 是使用上述录音和 VoxCPM2 生成的普通话示范，分别供安慰、调侃、反问和思考时参考。脚本固定了每段示范的文字和 SHA-256。合成时只选一种语气控制方式，避免续读时把提示词念出。聊天文本与微信语音不会自动加入训练集。

[Qwen3 ASR 的 MLX 4 位版](https://huggingface.co/mlx-community/Qwen3-ASR-0.6B-4bit/tree/313d850181767edf09f00a9c289becca70e58cd0) 将合成结果在本机转回文字。安装时按 `proofread.json` 校验。这个模型也在本机为主动导入的样本生成临时转写。合成时的校对用于挑选更合适的结果，不替换原回复或接管微信来信的转写。声音有语气和停顿的变化，仍属合成语音。
