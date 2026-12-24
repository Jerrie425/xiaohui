"""Offline regressions for local delivery choices. No chat access or audio output."""

from unittest import TestCase
from unittest.mock import patch
import math
import render as r
import prosody as p


class ProsodyTests(TestCase):
    def test_reply_role_and_context(self):
        for text, context, expected in [
            ("我等了你好久，你还笑我。", "今天回来晚了", "hurt"),
            ("没事，你慢慢说。", "我今天心里难受", "care"),
            ("你先把这一步做好。", "怎么计算", "serious"),
            ("我想想啊，这周末吧。", "星期几？", "think"),
            ("怎么可能啊？你认真的？", "我赢了", "ask"),
            ("好嘛，就陪我玩一会嘛。", "想去哪里？", "cute"),
            ("嘿嘿，我就知道。", "在干嘛", "laugh"),
            ("太好啦！", "我终于通过了", "happy"),
            ("哎呀，被我发现啦。", "猜猜我在干什么", "tease"),
        ]:
            with self.subTest(text=text):
                line, mood = r.prepare(text, context)
                spoken, kind, style = p.plan(line, context, mood, {})
                self.assertEqual(style["delivery"], expected)
                self.assertIn(kind, r.TONE)
                self.assertEqual(r.match_text(spoken), r.match_text(line))

    def test_overrides_safety_and_whitelist(self):
        opts = r.speech_options(
            dict(feeling="happy", persona="wry", tone="expressive", pace="brisk")
        )
        _, mood, style = p.plan("我在这里。", "他住院了", "plain", opts)
        self.assertEqual(mood, "care")
        for k in ("persona", "pace", "tone"):
            self.assertNotIn(k, style)
        self.assertEqual(p.infer("我在这里。", "", "plain", "tease"), "tease")
        self.assertEqual(p.infer("嗯。", "说正事", "happy", "tease"), "serious")
        self.assertEqual(
            r.speech_options(
                {
                    "persona": [],
                    "feeling": "<|random|>",
                    "pause": 7,
                    "learning": {
                        "tempo": True,
                        "color": -3,
                        "pauses": "2",
                        "extra": "no",
                    },
                }
            ),
            {},
        )
        _, _, style = p.plan(
            "晚上见。",
            "秘密来信不准进入方向",
            "plain",
            r.speech_options({"persona": "lively"}),
        )
        self.assertNotIn("秘密", p.direction(style, 0))
        self.assertIn("轻快", p.direction(style, 0))
        for token in p.MARKERS:
            self.assertTrue(
                math.isinf(r.transcript_cost("晚上见。", token + "晚上见。"))
            )

    def test_feedback(self):
        raw = {"learning": {"tempo": -2, "color": 1, "pauses": 2}}
        line = "早上六点，我在学校门口等你。"
        _, _, opts = p.plan(line, "", "plain", r.speech_options(raw))
        self.assertEqual(
            (opts["pace"], opts["tone"], opts["pause"]),
            ("easy", "expressive", "breath"),
        )
        _, _, opts = p.plan(
            line,
            "",
            "plain",
            r.speech_options(dict(raw, pace="brisk", pause="connected")),
        )
        self.assertEqual((opts["pace"], opts["pause"]), ("brisk", "connected"))
        self.assertIn("分句间", p.direction({"pause": "breath"}, 0))
        stats = dict(
            hz=220, gap=0.31, span=6.2, rise=2.0, seconds=2.3, end=1, silence=0.15
        )
        self.assertLess(
            p.cost(line, "plain", stats, {"pause": "breath"}),
            p.cost(line, "plain", stats, opts),
        )
        self.assertLess(
            p.cost("你确定？", "ask", stats, {}),
            p.cost("你确定？", "ask", dict(stats, rise=-4), {}),
        )

    def test_learning_strength_and_manual_override(self):
        line = "这个我来处理，你放心吧。"
        stats = dict(hz=159, span=4.2, seconds=2, gap=0.125, swing=5)

        def settings(intensity, **options):
            votes = dict(tempo=-intensity, pauses=intensity, color=intensity)
            return p.plan(line, "", "plain", dict(learning=votes, **options))[2]

        light, strong = settings(1), settings(2)
        for function in (r.pacing_cost, p.cost):
            self.assertLess(
                function(line, "plain", stats, light),
                function(line, "plain", stats, strong),
            )
        override = settings(2, pace="brisk", pause="connected", tone="restrained")
        self.assertFalse(any(k.startswith("prefer_") for k in override))
        self.assertEqual(override["pace"], "brisk")
        self.assertNotIn("prefer_pace", r.speech_options({"prefer_pace": True}))

    def test_prefer_faithful_take_over_prosody(self):
        line = "好嘛，就再陪我聊五分钟嘛。"
        with (
            patch.object(r, "donated_take", return_value=(object(), 24000)),
            patch.object(r, "measure", return_value={"seconds": 2.4}),
            patch.object(r, "low_background_voice", return_value=False),
            patch.object(r, "level_info", return_value=(-14, 0)),
            patch.object(r, "studio_cost", side_effect=[0.27, 0, 0.51, 0.05]),
            patch.object(r, "balance", side_effect=[1, 2, 3, 4]),
            patch.object(
                r,
                "recognize",
                side_effect=[
                    "好吗，就再陪我聊五分钟吧。",
                    "好，就再陪我聊五分钟吧。",
                    line,
                    line,
                ],
            ),
        ):
            self.assertEqual(r.select_take(None, line, "cute", math.inf)[0], 3)

    def test_warm_does_not_render(self):
        engine = r.VoiceEngine(lambda: "warm", lambda model, path: None)
        with (
            patch.object(r, "speaker_files", return_value=(None, None)),
            patch.object(r, "checker") as check,
            patch.object(r, "write_take") as write,
        ):
            self.assertEqual(engine.audio({"warm": True, "voice": "qingyu"}), b"READY")
            check.assert_called_once()
            write.assert_not_called()
            self.assertEqual(engine.model, "warm")

    def test_adaptive_first_pass_requires_all_checks(self):
        stats = dict(hz=225, span=6.0, gap=0.23, end=1.1, silence=0.12, seconds=2)
        self.assertTrue(p.ready("我在学校门口等你。", stats, 0.10, 0, {}))
        self.assertFalse(p.ready("我在学校门口等你。", stats, 0.10, 0.08, {}))
        self.assertFalse(p.ready("我在学校门口等你。", dict(stats, gap=1), 0.01, 0, {}))
        self.assertFalse(
            p.ready("我在学校门口等你。", stats, 0.10, 0, {"tone": "expressive"})
        )
        self.assertFalse(p.ready("好呀。", stats, 0.10, 0, {}))
        with (
            patch.object(r, "donated_take", return_value=(object(), 24000)) as take,
            patch.object(r, "measure", return_value=stats),
            patch.object(r, "low_background_voice", return_value=False),
            patch.object(r, "level_info", return_value=(-14, 0)),
            patch.object(r, "studio_cost", return_value=0.01),
            patch.object(r, "balance"),
            patch.object(r, "recognize", return_value="我在学校门口等你。") as proof,
        ):
            r.select_take(None, "我在学校门口等你。", "plain", math.inf)
            self.assertEqual(take.call_count, 1)
            self.assertEqual(proof.call_count, 1)
            proof.side_effect = ["根本不是同一句话", "我在学校门口等你。"]
            r.select_take(None, "我在学校门口等你。", "plain", math.inf)
            self.assertEqual(take.call_count, 3)
