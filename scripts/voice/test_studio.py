"""Synthetic tests of import and profile handling. No real user files or API."""

from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
import unittest

import numpy as np

import profiles
import render
import studio


class StudioTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.library = self.root / "voices"
        self.library.mkdir()
        self.source = self.root / "sample.wav"
        t = np.arange(profiles.RATE * 6, dtype=np.float32) / profiles.RATE
        self.audio = 0.25 * np.sin(2 * np.pi * 260 * t)
        studio.save(self.source, self.audio)
        for module in (profiles, studio):
            p = patch.object(module, "SPEAKERS", self.library)
            p.start()
            self.addCleanup(p.stop)
        self.speaker = "v_" + "a" * 32
        self.request = dict(
            id=self.speaker,
            name="Demo",
            mode="quick",
            consent=True,
            files=[str(self.source)],
        )
        self.output = self.library / self.speaker
        # create() also runs in a separate worker in production.
        self.addCleanup(os.umask, os.umask(0o077))
        self.stream = StringIO()
        context = redirect_stdout(self.stream)
        context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)

    @staticmethod
    def transcribe(candidates, folder, tune):
        clip = folder / "speech.wav"
        audio = candidates[0][0]
        studio.save(clip, audio)
        return [(clip, "synthetic text")], len(audio) / studio.RATE

    def import_sample(self):
        with patch.object(studio, "convert", return_value=self.audio), patch.object(
            studio, "transcribe", side_effect=self.transcribe
        ):
            studio.create(self.request)

    def test_validation_and_consent(self):
        for change in [
            dict(consent=False),
            dict(consent=1),
            dict(id="../s"),
            dict(mode=""),
            dict(name="  "),
            dict(name="x\u202ez"),
            dict(name="x" * 33),
            dict(files=[]),
            dict(files=[str(self.source)] * 25),
            dict(files=[self.source.name]),
            dict(files=[str(self.source) + ".py"]),
        ]:
            with self.subTest(change=tuple(change)):
                with self.assertRaises(studio.InputError):
                    studio.validate({**self.request, **change})
        self.assertEqual(studio.validate(self.request)[0], self.output)
        self.output.mkdir()
        with self.assertRaises(studio.InputError):
            studio.validate(self.request)

    def test_symlinks(self):
        alias = self.root / "alias.wav"
        alias.symlink_to(self.source)
        with self.assertRaises(studio.InputError):
            studio.validate({**self.request, "files": [str(alias)]})
        self.output.symlink_to(self.root)
        with self.assertRaises(studio.InputError):
            studio.validate(self.request)
        with self.assertRaises(ValueError):
            profiles.read_profile(self.speaker)

    def test_reject_empty_or_clipped(self):
        for audio in [
            np.zeros_like(self.audio),
            np.sign(self.audio),
            self.audio[:3000],
            self.audio * 0.0002,
        ]:
            self.assertFalse(list(studio.segments(audio)))
        clips = list(studio.segments(np.tile(self.audio, 6)))
        self.assertGreaterEqual(len(clips), 4)
        for chunk, _ in clips:
            self.assertTrue(2 <= len(chunk) / profiles.RATE <= 11.2)
            self.assertLess(max(abs(chunk)), 0.9)

    def test_duplicate_does_not_extend_training_time(self):
        with patch.object(studio, "convert", return_value=self.audio), patch.object(
            studio, "transcribe"
        ) as asr:
            with self.assertRaisesRegex(studio.InputError, "30"):
                studio.create(
                    {**self.request, "mode": "tune", "files": [str(self.source)] * 8}
                )
            asr.assert_not_called()
        self.assertFalse(self.output.exists())

    def test_clean_after_cancel_and_interrupt(self):
        old = self.library / ".import-interrupted"
        old.mkdir()
        (old / "source").write_text("fixture")
        with self.assertRaises(KeyboardInterrupt):
            with studio.workspace() as temp:
                self.assertFalse(old.exists())
                (temp / "sample").write_text("fixture")
                with self.assertRaises(studio.InputError):
                    with studio.workspace():
                        self.fail("concurrent job")
                raise KeyboardInterrupt
        self.assertFalse(temp.exists())
        self.assertFalse(self.output.exists())

    def test_quick_profile_minimal_and_private(self):
        self.import_sample()
        self.assertEqual(
            {p.name for p in self.output.iterdir()}, {"manifest.json", "reference.wav"}
        )
        ref, adapter = profiles.read_profile(self.speaker)
        self.assertIsNone(adapter)
        self.assertEqual(ref.parent, self.output)
        manifest = (self.output / "manifest.json").read_text()
        for value in (str(self.root), self.source.name, "synthetic text"):
            self.assertNotIn(value, manifest + self.stream.getvalue())
        self.assertEqual(
            json.loads(self.stream.getvalue().splitlines()[-1])["stage"], "complete"
        )
        self.assertTrue(self.source.is_file())
        self.assertFalse(list(self.library.glob(".import-*")))

    def test_reject_changed_reference(self):
        self.import_sample()
        ref, _ = profiles.read_profile(self.speaker)
        ref.write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "reference digest"):
            profiles.read_profile(self.speaker)
        ref.unlink()
        ref.symlink_to(self.source)
        with self.assertRaises(ValueError):
            profiles.read_profile(self.speaker)

    def test_reject_changed_adapter_and_revoked_consent(self):
        self.import_sample()
        path = self.output / "manifest.json"
        info = json.loads(path.read_text())
        adapter = self.output / "adapter.safetensors"
        adapter.write_bytes(b"test placeholder")
        info.update(mode="tune", adapterHash=profiles.digest(adapter))
        path.write_text(json.dumps(info))
        self.assertEqual(profiles.read_profile(self.speaker)[1], adapter)
        adapter.write_bytes(b"damaged")
        with self.assertRaisesRegex(ValueError, "adapter digest"):
            profiles.read_profile(self.speaker)
        info.update(consent=False)
        path.write_text(json.dumps(info))
        with self.assertRaisesRegex(ValueError, "profile"):
            profiles.read_profile(self.speaker)

    def test_custom_voice_never_borrows_builtin_prompt(self):
        for mood in render.TONE:
            for attempt in range(3):
                options = render.qingyu_settings(
                    "这边天晴了。", mood, attempt, self.source
                )
                self.assertEqual(options["ref_audio"], str(self.source))
                self.assertNotIn("prompt_audio", options)
                self.assertNotIn("prompt_text", options)

    @unittest.skipUnless(Path("/usr/bin/afconvert").is_file(), "macOS audio converter")
    def test_decode_limits_and_cleanup(self):
        out = self.root / "decoded.wav"
        samples = studio.convert(self.source, out, 8)
        self.assertEqual(len(samples), len(self.audio))
        self.assertFalse(out.exists())
        with self.assertRaisesRegex(studio.InputError, "12"):
            studio.convert(self.source, out, 3)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
