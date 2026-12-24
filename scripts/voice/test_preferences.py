"""Check studio preferences without a microphone, network or model run."""

from unittest import TestCase
from unittest.mock import patch
import render as r


class SpeechPreferences(TestCase):
    def test_lexicon(self):
        words = [["AI", "诶爱"], ["山城", "山成"], ["山", "三"], ["成", "陈"]]
        options = r.speech_options({"lexicon": words})
        self.assertEqual(
            r.pronounce("山城，AI，MAIL，山。", options), "山成，诶爱，MAIL，三。"
        )
        self.assertEqual(r.pronounce("AIx xAI AI", options), "AIx xAI 诶爱")
        self.assertEqual(r.pronounce("山" * 90, {"lexicon": {"山": "河流"}}), "山" * 90)
        self.assertEqual(
            r.pronounce("时间12:35，温度22℃", options), "时间12:35，温度22℃"
        )
        self.assertEqual(
            r.speech_options(
                {
                    "lexicon": [
                        ["口令", "新读音"],
                        ["hi", "<|hi"],
                        [],
                        None,
                        ["*", "一"],
                        ["AI", "字2"],
                    ]
                }
            ),
            {},
        )
        self.assertEqual(
            r.speech_options({"pace": "ignore this", "tone": {}, "quality": 7}), {}
        )
        self.assertEqual(r.speech_options(None), {})

    def test_instructions(self):
        fast = r.speech_options({"pace": "brisk", "tone": "expressive"})
        self.assertIn(
            "轻快",
            r.qingyu_settings("我们真有默契！", "happy", options=fast)["instruct"],
        )
        self.assertNotIn(
            "instruct", r.qingyu_settings("我们真有默契！", "happy", 1, options=fast)
        )
        self.assertNotIn("轻快", r.delivery_preferences("care", fast))
        self.assertEqual(r.pacing_cost("时间12点", "plain", {"seconds": 2}, fast), 0.0)
        self.assertGreater(
            r.pacing_cost("这个是我新做的", "plain", {"seconds": 3}, fast), 0.0
        )
        self.assertEqual(
            r.pacing_cost("这个是我新做的", "care", {"seconds": 3}, fast), 0.0
        )

    def test_budget_and_proofreading(self):
        # No audio is created. An opaque object stands in for each candidate.
        opaque = object()
        for setting, expected in [("fast", 1), ("balanced", 2), ("best", 4)]:
            with (
                patch.object(r, "donated_take", return_value=(opaque, 24000)) as take,
                patch.object(r, "low_background_voice", return_value=False),
                patch.object(r, "measure", return_value={"seconds": 1.4}),
                patch.object(r, "level_info", return_value=(0, 0)),
                patch.object(r, "studio_cost", return_value=0.08),
                patch.object(r, "balance", return_value=opaque),
                patch.object(r, "recognize", return_value="好呀") as proof,
            ):
                self.assertIs(
                    r.select_take(
                        None,
                        "好呀",
                        "agree",
                        float("inf"),
                        options={"quality": setting},
                    )[0],
                    opaque,
                )
                self.assertEqual(take.call_count, expected)
                self.assertEqual(proof.call_count, expected)
                proof.return_value = "完全错误的内容"
                with self.assertRaises(ValueError):
                    r.select_take(
                        None,
                        "好呀",
                        "agree",
                        float("inf"),
                        options={"quality": setting},
                    )

    def test_per_voice_pitch_is_local_and_optional(self):
        from pathlib import Path
        import json, tempfile

        stats = dict(hz=138.0, span=7.0, gap=0.3, seconds=2.0)
        data = dict(pitch=139.0, range=7.0, pause=0.3, speed=5.0)
        with tempfile.TemporaryDirectory() as folder:
            name = Path(folder) / "reference.wav"
            self.assertEqual(r.cadence_for(name), {})
            f = name.with_name("manifest.json")
            for bad in [None, [], dict(pitch="x"), dict(data, pitch=1000)]:
                f.write_text(json.dumps({"cadence": bad}))
                self.assertEqual(r.cadence_for(name), {})
            f.write_text(json.dumps({"cadence": data}))
            self.assertEqual(r.cadence_for(name), data)
        line = "那我先回家，一会儿见。"
        a = r.cadence_cost(line, "plain", stats, data, {})
        b = r.cadence_cost(line, "plain", dict(stats, hz=238), data, {})
        self.assertLess(a, b)
        self.assertEqual(r.cadence_cost(line, "plain", stats, {}, {}), 0.0)

    def test_one_minute_local_audio_limit(self):
        from transcribe import transcript
        import numpy as np

        rate = 8000
        xs = np.full(rate * 34, 0.3, dtype=np.float32)
        chunks = []

        def read(x, r, **kw):
            chunks.append(len(x))
            return "ok"

        self.assertEqual(transcript(xs, rate, read).splitlines(), ["ok"] * 3)
        self.assertEqual(sum(chunks), len(xs))
        timed = transcript(xs, rate, read, timestamps=True).splitlines()
        self.assertTrue(timed[0].startswith("[0.0–"))
        self.assertTrue(timed[-1].endswith("34.0s] ok"))
        with self.assertRaises(ValueError):
            transcript(np.zeros(rate * 61), rate, read)
        self.assertEqual(transcript(np.zeros(rate), rate, read), "")
