"""A worker must only reuse a model while the speaker and weights match."""

from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import render


class VoiceWorkerTests(unittest.TestCase):
    def test_change_and_reset(self):
        with tempfile.TemporaryDirectory() as temp:
            weights = Path(temp) / "adapter"
            voices = []

            def load():
                model = {"tag": "base"}
                voices.append(model)
                return model

            def attach(model, path):
                model["tag"] = path.read_text()

            engine = render.VoiceEngine(load, attach)
            base = engine.select(None)
            self.assertIs(engine.select(None), base)
            weights.write_text("first")
            first = engine.select(weights)
            self.assertIsNot(first, base)
            self.assertIs(engine.select(weights), first)
            self.assertEqual(first["tag"], "first")
            weights.write_text("second")
            second = engine.select(weights)
            self.assertIsNot(first, second)
            self.assertEqual(second["tag"], "second")
            self.assertEqual(engine.select(None), {"tag": "base"})
            self.assertEqual(len(voices), 4)
            weights.unlink()
            with self.assertRaises(FileNotFoundError):
                engine.select(weights)
            self.assertEqual(engine.select(None)["tag"], "base")

    def test_engine_memory_output_and_mood(self):
        engine = render.VoiceEngine(lambda: "model", lambda *args: None)
        with patch.object(render, "write_take") as write:
            write.side_effect = lambda model, req, stream, t, ref: stream.write(
                req["context"].encode()
            )
            requests = ("好消息", "我今天有点难过", "我先睡了")
            for scene in requests:
                data = engine.audio({"voice": "qingyu", "text": "嗯", "context": scene})
                self.assertEqual(data.decode(), scene)
                self.assertIsInstance(write.call_args.args[2], BytesIO)
                self.assertIsNone(write.call_args.args[-1])

    def test_bad_adapter_never_reused(self):
        with tempfile.TemporaryDirectory() as temp:
            weights = Path(temp) / "broken"
            weights.write_bytes(b"fixture")

            def fail(model, path):
                model.append("changed")
                raise ValueError("bad weights")

            engine = render.VoiceEngine(list, fail)
            self.assertEqual(engine.select(None), [])
            with self.assertRaises(ValueError):
                engine.select(weights)
            self.assertEqual(engine.select(None), [])


if __name__ == "__main__":
    unittest.main()
