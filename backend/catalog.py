"""The native UI and the sending policy share the same provider endpoints."""

import re

# Values are HTTPS API roots, never URLs supplied by a model or a message.
CATALOG = {
    "OpenAI": (
        "GPT · OpenAI",
        ["https://api.openai.com/v1"],
        "请选择支持 Responses 的文本模型。",
    ),
    "Anthropic": (
        "Claude · Anthropic",
        ["https://api.anthropic.com/v1"],
        "使用 Anthropic API 密钥，调用 Messages 接口。",
    ),
    "Doubao": (
        "豆包 · 火山方舟",
        ["https://ark.cn-beijing.volces.com/api/v3"],
        "可以填可用的模型 ID 或已开通的推理接入点 ID。",
    ),
    "Qwen": (
        "千问 · 阿里云百炼",
        [
            "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
            "https://dashscope-us.aliyuncs.com/compatible-mode/v1",
        ],
        "密钥、工作空间与地域必须匹配。可用工作空间专属地址。",
    ),
    "xAI": (
        "Grok · xAI",
        ["https://api.x.ai/v1"],
        "请选择支持 Responses 的 Grok 文本模型。",
    ),
    "Gemini": (
        "Gemini · Google",
        ["https://generativelanguage.googleapis.com/v1beta/openai"],
        "使用 Gemini API 密钥，走 Google 的 OpenAI 兼容接口。",
    ),
    "DeepSeek": (
        "DeepSeek",
        ["https://api.deepseek.com", "https://api.deepseek.com/v1"],
        "使用 DeepSeek 开放平台的聊天模型。",
    ),
    "Custom": (
        "自定义兼容接口",
        [],
        "仅限手动生成。请核对接收消息和密钥的 HTTPS 地址。",
    ),
}

REGIONS = [
    "cn-beijing",
    "ap-southeast-1",
    "cn-hongkong",
    "ap-northeast-1",
    "eu-central-1",
    "us-east-1",
]
WORKSPACE = re.compile(
    r"https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:"
    + "|".join(REGIONS)
    + r")\.maas\.aliyuncs\.com/compatible-mode/v1"
)


def official(provider, url):
    if provider not in CATALOG or provider == "Custom":
        return False
    return url in CATALOG[provider][1] or (
        provider == "Qwen" and bool(WORKSPACE.fullmatch(url))
    )


def catalog():
    return [
        {
            "id": key,
            "title": name,
            "urls": urls,
            "help": note,
            "auto": key != "Custom",
            "regions": REGIONS if key == "Qwen" else [],
        }
        for key, (name, urls, note) in CATALOG.items()
    ]
