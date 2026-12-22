# 选择模型服务商 · Model providers

[简体中文](../README.md) · [English](../README.en.md) · [Data handling](../SECURITY.md)

## 添加第一个模型

在欢迎页点 **选择服务商**，或进入 **更多管理 → 模型管理** 添加配置。选择服务商，输入该平台的 API 密钥，点 **获取模型** 选择当前账号可用的文本模型。也可以直接粘贴对应平台提供的模型 ID。保存后，先在 **AI 聊天** 里预览上下文，再用一条虚构的消息试生成。

下表列出小回实际调用的接口。服务商名称链接到官方文档。可选地址由[本地目录](../backend/catalog.py)决定，模型 ID 不写死在应用里。

| 服务商 · Provider | API root | 接口与选择建议 · Method |
| --- | --- | --- |
| [OpenAI GPT](https://developers.openai.com/api/docs/guides/migrate-to-responses) | `https://api.openai.com/v1` | Responses · 选择支持文本输入和输出的模型 |
| [Claude](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1` | Messages · 使用 Anthropic API 密钥 |
| [豆包 Doubao](https://docs.volcengine.com/docs/ark/chat-api) | `https://ark.cn-beijing.volces.com/api/v3` | Chat Completions · 使用方舟模型 ID 或已开通的推理接入点 ID |
| [千问 Qwen](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope) | `https://dashscope.aliyuncs.com/compatible-mode/v1` | Chat Completions · 核对密钥所属地域和工作空间 |
| [Grok](https://docs.x.ai/developers/rest-api-reference/inference/responses) | `https://api.x.ai/v1` | Responses · 使用 xAI 的文本模型 |
| [Gemini](https://ai.google.dev/gemini-api/docs/openai) | `https://generativelanguage.googleapis.com/v1beta/openai` | Chat Completions · 使用 Gemini API 密钥 |
| [DeepSeek](https://api-docs.deepseek.com/) | `https://api.deepseek.com` 或 `https://api.deepseek.com/v1` | Chat Completions · 使用开放平台的模型 ID |
| 自定义 · Custom | 自行填写可信的 HTTPS 根地址 | OpenAI-compatible Chat Completions · 仅限手动生成 |

千问还支持 `dashscope-intl.aliyuncs.com`、`dashscope-us.aliyuncs.com` 和界面列出的工作空间专属地址。若[模型列表](https://help.aliyun.com/zh/model-studio/list-models)不完整，使用与账户地域、工作空间匹配的模型 ID。自定义接口填写 API 根地址即可，应用会追加 `/chat/completions`。请勿把密钥写入网址、显示名称或模型 ID。

## 给不同会话选择不同模型

每个会话可单独选择配置。例如把「读书分享」设为 Claude，把「周末出游」设为千问。逐个核对会话、模型、记忆、联网和回复方式，再分别授权。自动回复仅允许上表七家服务商在应用内列出的官方地址。切换服务商或地址时需要重新填写密钥。更换回复配置后请再次核对授权。

- **获取不到模型**　检查密钥的访问范围、地域和接入点。部分密钥可以调用指定模型，但没有列出模型的权限。
- **请求失败或返回不完整**　先在手动聊天里用一句短消息测试。核对模型支持的接口、可用额度和超时设置。小回不会把失败的请求自动转发给另一家服务商。
- **不确定发出了什么**　先暂停对应会话，再检查微信原窗口。不要直接重试可能已经送达的消息。
- **费用**　密钥由使用者提供。模型发现、生成和联网检索需要网络。服务商的用量记录与账单为准，应用不会为你办理订阅。

## English setup

Choose **选择服务商** on the welcome screen or open **更多管理 → 模型管理**. Select a provider, enter a matching API key and use **获取模型** to discover available models. A model list can include models unsuitable for chat. You can enter a supported text model ID directly, including an enabled Doubao endpoint ID. For Qwen, select the region or workspace that issued the key. Save the configuration, preview a fictional conversation in **AI 聊天** and test a draft before enabling delivery.

Each chat has its own model selection. Check the destination, memory and output mode before granting consent. Switching providers or API roots requires the corresponding key again. Custom HTTPS roots support manual drafts only. Enter the API root without the final `/chat/completions` suffix. Xiaohui does not redirect failed requests to another provider.

The [client code](../backend/provider.py) sends text through the protocols above. For Responses requests it sets `store` to `false`. Consult your provider for its own retention, access and billing terms. The [offline tests](../backend/test_providers.py) exercise mocked HTTP responses. Actual model access depends on your account.
