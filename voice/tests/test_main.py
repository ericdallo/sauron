import threading
import unittest

from fakes import FakeMic, FakeStt, FakeVad

from sauron_voice import config
from sauron_voice.ears import Ears, Heard
from sauron_voice.main import NameWatch, heard_line, load_partials, text_to_speech, wake_words
from sauron_voice.sauron import SauronError
from sauron_voice.wake import WakeWords


def settings(wake_word):
    return config.deep_merge(config.DEFAULTS, {"wakeWord": wake_word})


class TextToSpeechTest(unittest.TestCase):
    def test_the_engine_the_settings_pick(self):
        made = []
        engines = {
            name: lambda *args, name=name: made.append((name, *args))
            for name in ("pocket", "supertonic", "piper")
        }
        tts = config.deep_merge(config.DEFAULTS, {"tts": {"model": "/m"}})["tts"]
        text_to_speech(tts, engines)
        text_to_speech({**tts, "voice": "radio", "threads": 6}, engines)
        text_to_speech({**tts, "voice": "/voices/mine.npz"}, engines)
        supertonic = {**tts, "engine": "supertonic"}
        text_to_speech(supertonic, engines)
        mine = {"voice": "/voices/mine.json", "language": "en", "steps": 3, "speed": 1.3}
        text_to_speech({**supertonic, **mine}, engines)
        piper = {**tts, "engine": "piper", "voice": "/voices/faber.onnx"}
        text_to_speech(piper, engines)
        text_to_speech({**piper, "speed": 0.9}, engines)
        self.assertEqual(
            [
                ("pocket", "/m", "/m/voices/deep-calm.npz", 4),
                ("pocket", "/m", "/m/voices/radio.npz", 6),
                ("pocket", "/m", "/voices/mine.npz", 4),
                ("supertonic", "/m", "/m/voice_styles/M1.json", "pt", 5, 4, 1.4),
                ("supertonic", "/m", "/voices/mine.json", "en", 3, 4, 1.3),
                ("piper", "/voices/faber.onnx", 1.0),
                ("piper", "/voices/faber.onnx", 0.9),
            ],
            made,
            "each engine with its own voice and at its own speed, unless set",
        )


class LoadPartialsTest(unittest.TestCase):
    def test_starts_the_worker_saying_how_long_it_took(self):
        class Worker:
            started = False

            def start(self):
                self.started = True

        worker = Worker()
        with self.assertLogs("sauron_voice", "INFO") as logs:
            load_partials(worker)
        self.assertTrue(worker.started)
        self.assertRegex(logs.output[0], r"partials' model loaded in \d+\.\d s$")

    def test_failing_only_says_so(self):
        class Failing:
            def start(self):
                raise RuntimeError("speech to text stopped: /some/where")

        with self.assertLogs("sauron_voice", "WARNING") as logs:
            load_partials(Failing())
        self.assertEqual(
            ["WARNING:sauron_voice:couldn't load partials' model yet (RuntimeError)"], logs.output
        )


class WakeWordsTest(unittest.TestCase):
    def test_from_the_settings(self):
        self.assertIsNone(wake_words(settings(False))(), "answers anything")
        self.assertEqual("x", wake_words(settings("Jarvis"))().match("Jarvis, x"))
        words = wake_words(settings(["Jarvis", "Computador"]))()
        self.assertEqual(("x", "y"), (words.match("Jarvis, x"), words.match("Computador, y")))
        asked = {**settings("Jarvis"), "listen": "asked"}
        self.assertIsNone(wake_words(asked)(), "listening when asked: anything said then")

    def test_sauron_name_by_default(self):
        names = [None, "Krug", "Krug", "Jarvis"]
        with self.assertLogs("sauron_voice", "INFO") as logs:
            wake = wake_words(settings(None), name=lambda: names.pop(0))
            self.assertIsNone(wake().match("Krug, x"), "nothing while sauron didn't say its name")
            first = wake()
            self.assertEqual("x", first.match("Krug, x"))
            self.assertIs(first, wake(), "the same, while the name is")
            self.assertEqual("x", wake().match("Jarvis, x"), "it may change")
        self.assertEqual(
            ["INFO:sauron_voice:answering to Krug", "INFO:sauron_voice:answering to Jarvis"], logs.output
        )


class NameWatchTest(unittest.TestCase):
    def test_asks_sauron_its_name_now_and_then(self):
        answers = iter([SauronError("down"), SauronError("down"), {"name": "Krug"}, {"name": "Jarvis"}])
        done = threading.Event()

        def status():
            answer = next(answers, None)
            if answer is None:  # the name changed, and it asked again
                done.set()
                return {"name": "Jarvis"}
            if isinstance(answer, Exception):
                raise answer
            return answer

        with self.assertLogs("sauron_voice", "WARNING") as logs:
            watch = NameWatch(status, every_s=0.01, retry_s=0.01)
            self.addCleanup(watch.close)
            self.assertTrue(done.wait(5))
        self.assertEqual("Jarvis", watch())
        self.assertEqual(
            [
                "WARNING:sauron_voice:couldn't ask sauron its name, the wake word (down): "
                "answering nothing until it says"
            ],
            logs.output,
            "once while failing",
        )

    def test_none_before_sauron_says(self):
        go_on = threading.Event()
        watch = NameWatch(lambda: go_on.wait(5) and {"name": "Krug"})
        self.addCleanup(watch.close)
        self.assertIsNone(watch())
        go_on.set()


def ears(wake):
    settings = {
        "endSilenceMs": 600,
        "speculateMs": 250,
        "partialMs": 0,
        "maxUtteranceSeconds": 15,
        "musicUtteranceSeconds": 4,
    }
    e = Ears(settings, mic=FakeMic([]), vad=FakeVad(), stt=FakeStt(""), wake=lambda: wake)
    e.describe = lambda heard: "1.2 s, 1.0 s of it speech, peak -21 dBFS, transcribed 18 dB louder"
    return e


class ListenTest(unittest.TestCase):
    def test_what_it_heard_what_sauron_would_do_and_how_it_sounded(self):
        how = "(1.2 s, 1.0 s of it speech, peak -21 dBFS, transcribed 18 dB louder)"
        sauron = ears(WakeWords(["Krug"]))
        for text, line in [
            ("Krug, que horas são?", f"Krug, que horas são?  ->  asks: que horas são?  {how}"),
            ("Drog.", f"Drog.  ->  just the wake word  {how}"),
            ("Droga, esqueci.", f"Droga, esqueci.  ->  not for sauron  {how}"),
            ("", f"…  ->  no words heard  {how}"),
        ]:
            self.assertEqual(line, heard_line(sauron, Heard(pcm=b"", text=text, seconds=0.0)), text)
        anything = Heard(pcm=b"", text="Oi.", seconds=0.0, needs_name=False)
        self.assertEqual(f"Oi.  ->  answers anything  {how}", heard_line(ears(None), anything))

    def test_as_the_service_would(self):
        # A guess heard its name, which the whole lost: the service answers it.
        sauron = ears(WakeWords(["Krug"]))
        heard = Heard(pcm=b"", text="Droga, que horas?", seconds=0.0, guess="Krug, que", addressed=True)
        self.assertIn("->  asks: Droga, que horas?", heard_line(sauron, heard))
        heard = Heard(pcm=b"", text="", seconds=0.0, guess="Krug, que horas", addressed=True)
        self.assertIn("Krug, que horas  ->  asks: que horas", heard_line(sauron, heard))


if __name__ == "__main__":
    unittest.main()
