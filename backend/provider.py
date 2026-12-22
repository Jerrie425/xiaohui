"""Text-only adapters. No tools, assistant history, uploads or remote file access."""

import asyncio
import json
from typing import Protocol

import httpx

from catalog import official


class Provider(Protocol):
    async def models(self): ...
    def generate(self, payload): ...


class Incomplete(Exception):
    pass


def usage(raw):
    if not raw:
        return None
    return {
        "prompt_tokens": raw.get("input_tokens", raw.get("prompt_tokens")),
        "completion_tokens": raw.get("output_tokens", raw.get("completion_tokens")),
    }


async def events(response):
    """Providers used here send a complete JSON object on each data line."""
    async for line in response.aiter_lines():
        if not line.startswith("data:"):
            continue
        value = line[5:].strip()
        if value == "[DONE]":
            yield None
            return
        if value:
            data = json.loads(value)
            if (
                not isinstance(data, dict)
                or data.get("error")
                or data.get("type") == "error"
            ):
                raise Incomplete()
            yield data


def check_finish(reason):
    if reason not in (None, "", "stop", "end_turn", "stop_sequence", "STOP"):
        raise Incomplete()


def safe_ids(items, name):
    return list(
        dict.fromkeys(
            row[name]
            for row in items
            if isinstance(row, dict)
            and isinstance(row.get(name), str)
            and 0 < len(row[name]) <= 150
            and row[name].isprintable()
            and not any(c.isspace() for c in row[name])
        )
    )


class TextAPI:
    def __init__(self, url, key, timeout, vendor):
        if vendor != "Custom" and not official(vendor, url):
            raise ValueError("provider endpoint")
        self.vendor = vendor
        self.url = url
        headers = {"Authorization": "Bearer " + key}
        if vendor == "Anthropic":
            headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
        self.options = dict(
            base_url=url + "/",
            headers=headers,
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
        )

    async def models(self):
        async with httpx.AsyncClient(**self.options) as client:
            for attempt in range(2):
                try:
                    return await self.list_models(client)
                except httpx.ConnectError:
                    if attempt:
                        raise
                    await asyncio.sleep(0.4)

    async def list_models(self, client):
        if self.vendor == "Qwen":
            # The native catalog uses a different path on the SAME host.
            url = self.url.removesuffix("/compatible-mode/v1") + "/api/v1/models"
            ids = []
            for page in range(1, 11):
                r = await client.get(url, params={"page_no": page, "page_size": 50})
                r.raise_for_status()
                output = r.json()["output"]
                batch = safe_ids(output["models"], "model")
                ids.extend(batch)
                if not batch or len(ids) >= int(output.get("total", len(ids))):
                    break
            return list(dict.fromkeys(ids))
        r = await client.get("models")
        r.raise_for_status()
        data = r.json()
        ids = safe_ids(data["data"], "id")
        if self.vendor == "Gemini":
            ids = [model.removeprefix("models/") for model in ids]
        if self.vendor == "Anthropic":
            for _ in range(9):
                if not data.get("has_more") or not data.get("last_id"):
                    break
                r = await client.get("models", params={"after_id": data["last_id"]})
                r.raise_for_status()
                data = r.json()
                ids.extend(safe_ids(data["data"], "id"))
        return list(dict.fromkeys(ids))

    def prepare(self, payload):
        result = dict(payload)
        if self.vendor not in ("DeepSeek", "Custom"):
            result.pop("thinking", None)
            result.pop("stream_options", None)
        if self.vendor == "Gemini":
            result["model"] = result["model"].removeprefix("models/")
        return "chat/completions", result

    async def generate(self, payload):
        path, body = self.prepare(payload)
        async with httpx.AsyncClient(**self.options) as client:
            async with client.stream("POST", path, json=body) as r:
                r.raise_for_status()
                if not body["stream"]:
                    yield self.read(json.loads(await r.aread()))
                    return
                async for pair in self.stream(r):
                    yield pair

    def read(self, data):
        first = data["choices"][0]
        check_finish(first.get("finish_reason"))
        content = first["message"].get("content")
        if not isinstance(content, str):
            raise Incomplete()
        return content, usage(data.get("usage"))

    async def stream(self, r):
        async for event in events(r):
            if event is None:
                return
            choices = event.get("choices") or []
            first = choices[0] if choices else {}
            check_finish(first.get("finish_reason"))
            text = (first.get("delta") or {}).get("content")
            # Native reasoning fields are intentionally never surfaced.
            if text or event.get("usage"):
                yield (text or ""), usage(event.get("usage"))
        raise Incomplete()


class DeepSeek(TextAPI):
    def __init__(self, url, key, timeout):
        super().__init__(url, key, timeout, "DeepSeek")


class Responses(TextAPI):
    """Use stateless text Responses for OpenAI and xAI."""

    def prepare(self, payload):
        return "responses", {
            "model": payload["model"],
            "input": payload["messages"],
            "store": False,
            "stream": payload["stream"],
            "max_output_tokens": payload["max_tokens"],
        }

    def read(self, data):
        if data.get("status") != "completed" or data.get("error"):
            raise Incomplete()
        text = "".join(
            part["text"]
            for item in data.get("output", [])
            if item.get("type") == "message"
            and item.get("role", "assistant") == "assistant"
            for part in item.get("content", [])
            if part.get("type") == "output_text"
        )
        return text, usage(data.get("usage"))

    async def stream(self, r):
        received = False
        async for event in events(r):
            if event is None:
                break
            kind = event.get("type")
            if kind == "response.output_text.delta":
                received = True
                yield event["delta"], None
            elif kind == "response.completed":
                final, cost = self.read(event["response"])
                if not received or cost:
                    yield ("" if received else final), cost
                return
            elif kind in (
                "response.failed",
                "response.incomplete",
                "response.refusal.delta",
            ):
                raise Incomplete()
        raise Incomplete()


class Messages(TextAPI):
    """Anthropic Messages uses top-level system text and separate usage events."""

    def prepare(self, payload):
        return "messages", {
            "model": payload["model"],
            "system": "\n".join(
                m["content"] for m in payload["messages"] if m["role"] == "system"
            ),
            "messages": [
                m for m in payload["messages"] if m["role"] in ("user", "assistant")
            ],
            "stream": payload["stream"],
            "max_tokens": payload["max_tokens"],
        }

    def read(self, data):
        check_finish(data.get("stop_reason"))
        text = "".join(b["text"] for b in data["content"] if b.get("type") == "text")
        return text, usage(data.get("usage"))

    async def stream(self, r):
        counts = {}
        async for event in events(r):
            if event is None:
                break
            kind = event.get("type")
            if kind == "message_start":
                counts.update(event["message"].get("usage") or {})
            elif (
                kind == "content_block_delta"
                and event["delta"].get("type") == "text_delta"
            ):
                yield event["delta"]["text"], None
            elif kind == "message_delta":
                check_finish(event["delta"].get("stop_reason"))
                counts.update(event.get("usage") or {})
            elif kind == "message_stop":
                if counts:
                    yield "", usage(counts)
                return
        raise Incomplete()


def client_for(vendor, url, key, timeout):
    if vendor == "DeepSeek":
        return DeepSeek(url, key, timeout)
    cls = (
        Messages
        if vendor == "Anthropic"
        else Responses if vendor in ("OpenAI", "xAI") else TextAPI
    )
    return cls(url, key, timeout, vendor)


def explain(e):
    if isinstance(e, Incomplete):
        return "模型未返回完整正文。请检查模型类型或提高输出上限。"
    if isinstance(e, httpx.HTTPStatusError):
        return {
            400: "模型参数不兼容，请确认所选模型支持文本对话",
            401: "密钥无效，请检查服务商和密钥是否匹配",
            402: "余额不足",
            403: "无权访问，请检查服务权限与地域",
            404: "请检查地址和模型 ID，部分平台需手动填写接入点 ID",
            429: "请求过于频繁或配额不足，请稍后重试",
        }.get(e.response.status_code, "服务异常，请稍后重试")
    if isinstance(e, (TimeoutError, httpx.TimeoutException)):
        return "请求超时"
    if isinstance(e, httpx.HTTPError):
        return "连接失败或流中断"
    return "响应异常，请检查配置"
