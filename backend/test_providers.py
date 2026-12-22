"""No network, real credentials, or live WeChat needed."""

import asyncio
import json
import httpx
import pytest
from fastapi.testclient import TestClient

import provider as providers
from catalog import CATALOG, official

VENDORS = [v for v in CATALOG if v != "Custom"]
COST = {"input_tokens": 9, "output_tokens": 3}
USAGE = {"prompt_tokens": 9, "completion_tokens": 3}


def sample(vendor, streaming, cut=False):
    def result(data, frames):
        if not streaming:
            return httpx.Response(200, json=data)
        return httpx.Response(
            200,
            text="".join(
                "data: " + (x if isinstance(x, str) else json.dumps(x)) + "\n\n"
                for x in (frames[:-1] if cut else frames)
            ),
        )

    if vendor in ("xAI", "OpenAI"):
        final = {
            "status": "completed",
            "usage": COST,
            "output": [
                {"type": "reasoning", "summary": [{"text": "hidden"}]},
                {
                    "type": "message",
                    "content": [{"type": "output_text", "text": "hello"}],
                },
            ],
        }
        return result(
            final,
            [
                {"type": "response.reasoning_text.delta", "delta": "hidden"},
                {"type": "response.output_text.delta", "delta": "hello"},
                {"type": "response.completed", "response": final},
            ],
        )
    if vendor == "Anthropic":
        return result(
            {
                "stop_reason": "end_turn",
                "usage": COST,
                "content": [
                    {"type": "thinking", "thinking": "hidden"},
                    {"type": "text", "text": "hello"},
                ],
            },
            [
                {"type": "message_start", "message": {"usage": {"input_tokens": 9}}},
                {
                    "type": "content_block_delta",
                    "delta": {"type": "thinking_delta", "thinking": "hidden"},
                },
                {
                    "type": "content_block_delta",
                    "delta": {"type": "text_delta", "text": "hello"},
                },
                {
                    "type": "message_delta",
                    "delta": {"stop_reason": "end_turn"},
                    "usage": {"output_tokens": 3},
                },
                {"type": "message_stop"},
            ],
        )
    return result(
        {
            "choices": [{"message": {"content": "hello"}, "finish_reason": "stop"}],
            "usage": USAGE,
        },
        [
            {"choices": [{"delta": {"reasoning_content": "hidden"}}]},
            {"choices": [{"delta": {"content": "hello"}, "finish_reason": "stop"}]},
            {"choices": [], "usage": USAGE},
            "[DONE]",
        ],
    )


def intercept(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(handler), **kw),
    )


@pytest.mark.parametrize("vendor", VENDORS)
@pytest.mark.parametrize("streaming", [False, True])
def test_text_and_discovery(monkeypatch, vendor, streaming):
    base = CATALOG[vendor][1][0]
    path = {"OpenAI": "responses", "xAI": "responses", "Anthropic": "messages"}.get(
        vendor, "chat/completions"
    )

    def handler(req):
        assert req.url.host == httpx.URL(base).host
        if vendor == "Anthropic":
            assert (
                "authorization" not in req.headers
                and req.headers["x-api-key"] == "unit"
            )
            assert req.headers["anthropic-version"]
        else:
            assert (
                req.headers["authorization"] == "Bearer unit"
                and "x-api-key" not in req.headers
            )
        if req.method == "GET":
            assert req.url.path.endswith("/models")
            if vendor == "Qwen":
                assert req.url.path == "/api/v1/models"
                return httpx.Response(
                    200,
                    json={"output": {"total": 1, "models": [{"model": "voice-free"}]}},
                )
            model = "models/voice-free" if vendor == "Gemini" else "voice-free"
            return httpx.Response(200, json={"data": [{"id": model}]})
        assert str(req.url) == f"{base}/{path}"
        body = json.loads(req.content)
        assert body["stream"] is streaming and body["model"] == "voice-free"
        if path == "responses":
            assert body["store"] is False
            assert (
                body["input"][0]["role"] == "system"
                and body["max_output_tokens"] == 512
            )
            assert "temperature" not in body
        elif path == "messages":
            assert body["system"] == "demo" and len(body["messages"]) == 1
        if vendor != "DeepSeek":
            assert "thinking" not in body and "stream_options" not in body
        return sample(vendor, streaming)

    intercept(monkeypatch, handler)

    async def run():
        api = providers.client_for(vendor, base, "unit", 20)
        assert await api.models() == ["voice-free"]
        body = {
            "model": "voice-free",
            "messages": [
                {"role": "system", "content": "demo"},
                {"role": "user", "content": "test"},
            ],
            "max_tokens": 512,
            "stream": streaming,
            "temperature": 0.7,
            "thinking": {"type": "disabled"},
            "stream_options": {"include_usage": True},
        }
        events = [x async for x in api.generate(body)]
        assert "".join(v for v, _ in events) == "hello"
        assert events[-1][1] == USAGE

    asyncio.run(run())


@pytest.fixture()
def client(monkeypatch, isolated_backend):
    a = isolated_backend

    class Store:
        keys = {}

        def get_password(self, service, account):
            return self.keys.get(account)

        def set_password(self, service, account, val):
            self.keys[account] = val

        def delete_password(self, service, account):
            self.keys.pop(account, None)

    monkeypatch.setattr(a, "vault", Store)
    with TestClient(a.app, headers={"Authorization": "Bearer " + a.token}) as h:
        h.base_url = "http://testserver/api/v1/"
        yield h


def setup(h, vendor):
    base = CATALOG[vendor][1][0] if vendor != "Custom" else "https://example.org/v1"
    item = {
        "provider": vendor,
        "base_url": base,
        "display_name": "test",
        "model_id": "test",
    }
    saved = h.post("models", json=item)
    assert saved.is_success
    ident = saved.json()["id"]
    assert h.put(f"models/{ident}/key", json={"key": "unit"}).is_success
    return {
        "model": ident,
        "profile": h.get("profiles").json()[0]["id"],
        "text": "今天天气怎么样",
        "auto": {
            "scope": "1" * 32,
            "direct": False,
            "turns": [],
            "destination": "\n".join([vendor, base, "test"]),
        },
    }


@pytest.mark.parametrize("vendor", VENDORS)
def test_partial_automatic_output_is_not_delivered(client, monkeypatch, vendor):
    data = setup(client, vendor)
    intercept(monkeypatch, lambda req: sample(vendor, True, True))
    response = client.post("chat/generate", json=data)
    assert response.is_success
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[-1].get("error") and not any(
        e.get("text") or e.get("id") for e in events
    )
    assert client.get("conversations").json() == []


@pytest.mark.parametrize("vendor", VENDORS)
def test_each_provider_automatic_route(client, monkeypatch, vendor):
    data = setup(client, vendor)
    intercept(monkeypatch, lambda req: sample(vendor, True))
    response = client.post("chat/generate", json=data)
    assert response.is_success
    assert json.loads(response.text.splitlines()[-1]).get("id")
    assert client.get("usage").json()[0]["provider"] == vendor
    data["auto"]["destination"] += "changed"
    assert client.post("chat/preview", json=data).status_code == 409
    del data["auto"]["destination"]
    assert client.post("chat/preview", json=data).status_code == 409


def test_key_rotation_and_url_boundaries(client, monkeypatch):
    data = setup(client, "OpenAI")
    old = data["model"]
    assert client.get("models").json()[0]["configured"] is True
    other = {
        "provider": "Anthropic",
        "base_url": CATALOG["Anthropic"][1][0],
        "display_name": "c",
        "model_id": "c",
    }
    assert client.put(f"models/{old}", json=other).is_success
    assert client.get("models").json()[0]["configured"] is False
    assert client.post("chat/generate", json=data).status_code == 409
    assert "unit" not in client.get("models").text
    assert client.post("chat/preview", json=setup(client, "Custom")).status_code == 400
    assert sum(p["auto"] for p in client.get("providers").json()) == 7
    for bad in (
        "https://gateway.example.org",
        "https://api.openai.com.evil.invalid/v1",
        "https://api.openai.com/v1/other",
        "https://api.openai.com/v1?key=demo",
    ):
        assert (
            client.post(
                "models", json={**other, "provider": "OpenAI", "base_url": bad}
            ).status_code
            == 422
        )
        assert (
            client.post(
                "discover", json={"provider": "OpenAI", "base_url": bad, "key": "unit"}
            ).status_code
            == 400
        )
    assert official(
        "Qwen", "https://ws-123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
    )
    assert not official(
        "Qwen",
        "https://ws-1.cn-beijing.maas.aliyuncs.com.example.org/compatible-mode/v1",
    )
    assert not official("Custom", "https://api.openai.com/v1")
    intercept(monkeypatch, lambda req: httpx.Response(401, json={"message": "unit"}))
    error = client.post(
        "discover",
        json={"provider": "Gemini", "base_url": CATALOG["Gemini"][1][0], "key": "unit"},
    )
    assert error.status_code == 400 and "unit" not in error.text
