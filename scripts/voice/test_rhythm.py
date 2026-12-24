"""Offline tests for local pacing, candidate ordering and A/B comparisons."""

import io
import math
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
import wave

import numpy as np

import prosody
import render as r
import rhythm


class PacingTests(TestCase):
    @classmethod
    def setUpClass(cls):
        with wave.open(str(Path(__file__).with_name("qingyu.wav")), "rb") as w:
            cls.rate = w.getframerate()
            signal = np.frombuffer(w.readframes(w.getnframes()), "<i2")
            cls.x = signal.reshape(-1, w.getnchannels())[:, 0].astype("f4") / 32768

    def test_overlap_preserves_pitch_and_edges(self):
        x, rate = self.x, self.rate
        normal = r.measure(x, rate)
        self.assertGreater(normal["hz"], 0)
        for ratio in (0.912, 1.083, 1.115):
            y = rhythm.overlap(x, rate, ratio)
            self.assertTrue(np.isfinite(y).all())
            self.assertEqual(round(len(x) * ratio), len(y))
            self.assertTrue(np.array_equal(x[:128], y[:128]))
            self.assertTrue(np.array_equal(x[-128:], y[-128:]))
            self.assertLessEqual(np.max(np.abs(y)), np.max(np.abs(x)) + 1e-6)
            delta = math.log2(r.measure(y, rate)["hz"] / normal["hz"]) * 12
            self.assertLess(abs(delta), 1)
        self.assertIs(rhythm.overlap(x, rate, 1), x)
        for ratio in (0.5, 1.8, math.nan):
            with self.assertRaises(ValueError):
                rhythm.overlap(x, rate, ratio)
        with self.assertRaises(ValueError):
            rhythm.overlap(x * math.nan, rate, 1.07)

    def test_learning_sign_and_voice_specific_targets(self):
        line = "窗外雨停了，我们出去走走吧"
        self.assertEqual(rhythm.units("已经过了 11 点"), 0)
        self.assertEqual(rhythm.factor(line, 2.5, {}), 1)
        for tempo in (-2, -1, 1, 2):
            for target in (24, 36, 42, 60, 69):
                opts = r.speech_options(
                    {"learning": {"tempo": tempo, "rate10": target}}
                )
                _, _, plan = prosody.plan(line, "", "plain", opts)
                ratio = rhythm.factor(line, 2.6, plan)
                self.assertLess(tempo * (ratio - 1), 0)
                self.assertLessEqual(abs(1 - ratio), 0.116)
        opts = dict(tempo=-1, rate10=34)
        lower = prosody.plan(line, "", "plain", {"learning": opts})[2]
        upper = dict(lower, rate10=57)
        self.assertGreater(
            rhythm.factor(line, 2.7, lower), rhythm.factor(line, 2.7, upper)
        )
        manual = prosody.plan(line, "", "plain", {"pace": "brisk", "learning": opts})[2]
        self.assertNotIn("adaptive_pace", manual)
        self.assertLess(rhythm.factor(line, 2.5, manual), 1)
        for n in (True, 0, -10, 71, [], {}, float("inf")):
            self.assertNotIn(
                "rate10", r.speech_options({"learning": {"tempo": 1, "rate10": n}})
            )
        self.assertEqual(
            r.speech_options({"paired": True, "second_variant": True, "rate10": 58}), {}
        )
        self.assertEqual(rhythm.factor(line, 39, lower), 1)
        self.assertEqual(rhythm.factor(line, 0.4, lower), 1)

    def test_midpoint_can_preserve_an_ending_without_another_model_take(self):
        line = "再听这一句嘛。"
        misread = "再听这一句吧。"
        opts = {"pace": "easy"}
        self.assertGreater(r.transcript_cost(line, misread), 0)
        with patch.object(
            r, "recognize", side_effect=[misread, misread, line]
        ) as listen:
            result = r.timed_take(line, self.x, self.rate, 0, opts, math.inf)
        self.assertEqual(listen.call_count, 3)
        ratio = rhythm.factor(line, len(self.x) / self.rate, opts)
        self.assertEqual(len(result), round(len(self.x) * (1 + 0.8 * (ratio - 1))))
        self.assertGreater(len(result), len(self.x))

    def test_pacing_stops_after_success_or_if_the_deadline_is_near(self):
        line = "我想再听一次。"
        opts = {"pace": "easy"}
        with patch.object(r, "recognize", return_value=line) as listen:
            result = r.timed_take(line, self.x, self.rate, 0, opts, math.inf)
            self.assertGreater(len(result), len(self.x))
            self.assertEqual(listen.call_count, 1)
        with (
            patch.object(r, "recognize", return_value="听错了") as listen,
            patch.object(r.time, "monotonic", side_effect=[0, 0, 0.1, 0.75]),
        ):
            self.assertIs(r.timed_take(line, self.x, self.rate, 0, opts, 1), self.x)
            self.assertEqual(listen.call_count, 2)

    def test_bad_retiming_keeps_original(self):
        line = "明天有时间出去走走吗？"
        opts = {"pace": "easy"}
        with patch.object(r, "recognize", return_value="去") as listen:
            y = r.timed_take(line, self.x, self.rate, 0, opts, math.inf)
            self.assertIs(y, self.x)
            self.assertTrue(listen.called)
            listen.reset_mock()
            y = r.timed_take(line, self.x, self.rate, 0, opts, 0)
            self.assertIs(y, self.x)
            listen.assert_not_called()

    def test_tempo_pair_uses_one_performance_and_proofs_both(self):
        text = "今天天气不错，去公园吗？"
        with patch.object(
            r, "prepare_take", return_value=(self.x, self.rate, 0)
        ) as take, patch.object(r, "recognize", return_value=text) as proof:
            out = io.BytesIO()
            r.write_take(
                None,
                dict(voice="qingyu", text=text, trial="tempo"),
                out,
                math.inf,
                None,
            )
            data = out.getvalue()
            cut = 44 + int.from_bytes(data[40:44], "little")
            self.assertEqual(data[cut : cut + 4], b"RIFF")
            self.assertGreater(cut, len(data) - cut)
            self.assertEqual(take.call_count, 1)
            self.assertEqual(proof.call_count, 2)
            with self.assertRaises(ValueError):
                r.write_take(
                    None,
                    dict(text=text, trial="tempo"),
                    Path("forbidden.wav"),
                    math.inf,
                    None,
                )
            take.return_value = (self.x, self.rate, 0.8)
            with self.assertRaises(ValueError):
                r.pair_candidates(None, text, "plain", {}, math.inf, None, "tempo")

    def test_pair_quality_and_direction(self):
        a, b, c = object(), object(), object()
        samples = [(7.8, 0.08, a, 24000), (8.0, 0.01, b, 24000), (4.3, 0.15, c, 24000)]
        self.assertIsNone(r.distinct_pair(samples[:2], "color"))
        self.assertEqual(r.distinct_pair(samples, "color"), [(c, 24000), (b, 24000)])
        self.assertIsNone(
            r.distinct_pair([(0.1, 0, a, 24000), (0.14, 0, b, 24000)], "pauses")
        )
        with self.assertRaises(ValueError):
            r.pair_candidates(
                None, "随便说点什么。", "plain", {}, math.inf, None, "custom"
            )
        with self.assertRaises(ValueError):
            r.pair_candidates(
                None,
                "慢慢说，我在听。",
                "care",
                {"delivery": "care"},
                math.inf,
                None,
                "color",
            )

    def test_optional_r_after_conversational_words_only(self):
        self.assertTrue(r.spoken_variant("想起来还有件事呢。", "想起来还有件事儿呢。"))
        self.assertTrue(r.spoken_variant("天黑了，慢点走啊。", "天黑了，慢点儿走啊。"))
        for original, heard in (
            ("今天来接我女儿。", "今天来接我女。"),
            ("我叫做小事，你好。", "我叫做小事儿，你好。"),
            ("现在是 5 点半。", "现在是 5 点儿半。"),
            ("想起来还有件事呢。", "想起来还有点事儿呢。"),
            ("想起来还有件事呢。", "想起来还有件事儿。"),
            ("我们在门口等。", "我们在门口儿等。"),
            ("我们等一会儿。", "我们等一会。"),
        ):
            self.assertFalse(r.spoken_variant(original, heard))

    def test_faithful_shortcuts_only(self):
        self.assertTrue(r.same_particle("我来得也太早了吧。", "我来的也太早了吧！"))
        for text in ("我去得也太早了吧。", "我来也太早了吧", "我来得也太晚了吧"):
            self.assertFalse(r.same_particle("我来得也太早了吧。", text))
        self.assertFalse(r.same_particle("你得去帮我看一看。", "你的去帮我看一看。"))
        for mood in ("plain", "cute", "happy", "laugh", "care", "ask"):
            for custom in (True, False):
                for text in ("好呀，出去走走吧。", "如果你想聊，我们就聊一会儿。"):
                    self.assertEqual(
                        set(prosody.candidate_order(text, mood, custom, {})),
                        set(range(4)),
                    )
                    self.assertEqual(
                        prosody.candidate_order(
                            text, mood, custom, {"quality": "best"}
                        ),
                        (0, 1, 2, 3),
                    )
