import unittest

from sudox_voice.wake import WakeWords, sound


class SoundTest(unittest.TestCase):
    def test_spellings_of_grog(self):
        # How Parakeet heard "Grog" in Portuguese.
        for word in ["Grog", "grog", "Groga", "Grogue", "Grógui", "Crog", "Croga", "Grok", "Grogg", "GROG"]:
            self.assertEqual(sound("Grog"), sound(word), word)

    def test_other_words(self):
        for word in ["Droga", "Broca", "Troca", "Pro", "Bro", "Claro", "Grau", "Grosso", "Gol", "Geral"]:
            self.assertNotEqual(sound("Grog"), sound(word), word)

    def test_portuguese_spellings(self):
        self.assertEqual(sound("guerra"), sound("kera"))
        self.assertNotEqual(sound("gera"), sound("kera"), "g before e is soft")
        self.assertEqual(sound("quilo"), sound("kilo"))
        self.assertEqual(sound("chave"), sound("xave"))
        self.assertEqual(sound("hora"), sound("ora"))


class WakeWordsTest(unittest.TestCase):
    def test_command_after_the_wake_word(self):
        wake = WakeWords(["Grog"])
        self.assertEqual("que horas são?", wake.match("Grog, que horas são?"))
        self.assertEqual(
            "qual é a previsão do tempo para amanhã?",
            wake.match("Groga, qual é a previsão do tempo para amanhã?"),
        )
        self.assertEqual("Acende a luz da sala.", wake.match("Grogue. Acende a luz da sala."))

    def test_words_before_it(self):
        wake = WakeWords(["Grog"])
        self.assertEqual("me conta uma piada.", wake.match("Ei, Grog, me conta uma piada."))
        self.assertEqual("acende a luz.", wake.match("Ok Grog acende a luz."))
        self.assertIsNone(wake.match("Você viu o Grog ontem?"), "too far in")

    def test_another_first_plosive_from_afar(self):
        # How Parakeet heard "Grog" from a few meters away, through a speakerphone.
        wake = WakeWords(["Grog"])
        self.assertEqual("que horas são?", wake.match("Drog, que horas são?"))
        self.assertEqual("coração.", wake.match("Drogue, coração."))
        self.assertEqual("acende a luz.", wake.match("Prog, acende a luz."))
        self.assertEqual("", wake.match("Drog."))
        for text in ["Droga, esqueci.", "O troco tá aqui.", "Truco!", "Troca o canal.", "Broca nova."]:
            self.assertIsNone(wake.match(text), text)
        # Nor when its last consonant isn't voiced like Grog's.
        for text in ["Truque de mágica.", "O truque é esse.", "Troquei o pneu.", "Troque de canal."]:
            self.assertIsNone(wake.match(text), text)

    def test_anywhere(self):
        # In a window cut out of what was heard over music.
        wake = WakeWords(["Grog"])
        text = "e o sol brilhou na estrada, Grog, toca outra"
        self.assertIsNone(wake.match(text))
        self.assertEqual("toca outra", wake.match(text, anywhere=True))
        self.assertEqual((28, 32), wake.find(text, anywhere=True))
        self.assertEqual((0, 4), wake.find("Grog, que horas são?"))
        self.assertIsNone(wake.match("a droga da estrada, o truque", anywhere=True))

    def test_just_the_wake_word(self):
        wake = WakeWords(["Grog"])
        self.assertEqual("", wake.match("Grog."))
        self.assertEqual("", wake.match("Ei, Groga?"))

    def test_exact_phrase_is_literal_and_whole(self):
        wake = WakeWords(["Grog", "OK computador"])
        self.assertTrue(wake.exact("GROG!"))
        self.assertTrue(wake.exact("ok, computador..."))
        for text in ("Drog", "Grogue", "Ei, Grog", "Grog, sim", "computador", ""):
            self.assertFalse(wake.exact(text), text)

    def test_not_addressed(self):
        wake = WakeWords(["Grog"])
        for text in [
            "Droga, esqueci a chave.",
            "Pro jantar, vamos fazer massa.",
            "Bro, você viu o jogo?",
            "Que horas são?",
            "Claro, pode deixar.",
            "",
        ]:
            self.assertIsNone(wake.match(text), text)

    def test_other_names_and_phrases(self):
        self.assertEqual("que horas são?", WakeWords(["Computador"]).match("Computador, que horas são?"))
        self.assertEqual("what time is it?", WakeWords(["Jarvis"]).match("Jarvis, what time is it?"))
        self.assertEqual("liga a TV.", WakeWords(["Test"]).match("Teste, liga a TV."))
        wake = WakeWords(["ok computer", "Alexa"])
        self.assertEqual("play music", wake.match("OK, computer: play music"))
        self.assertEqual("toca música", wake.match("Alexa, toca música"))
        self.assertIsNone(wake.match("Computer, play music"), "the whole phrase")

    def test_no_phrases_match_nothing(self):
        self.assertIsNone(WakeWords([]).match("Grog, que horas são?"))
        self.assertIsNone(WakeWords(["", "!!"]).match("Grog, que horas são?"))


class SudoxTest(unittest.TestCase):
    # How Parakeet wrote "Sudox", said "SÚ-doks" by Supertonic's and Piper's
    # Portuguese voices, and by the user (plans/voice.md, "Sudox").
    def test_spellings_of_sudox(self):
        for word in ["Sudox", "sudox", "SUDOX", "Sudoks", "Sudocks", "Sudux", "Pseudox", "Судокс", "Судукс"]:
            self.assertEqual(sound("Sudox"), sound(word), word)

    def test_as_the_user_said_it(self):
        wake = WakeWords(["Sudox"])
        for text, command in [
            ("Sudox, que horas são?", "que horas são?"),
            ("Sudoks.", ""),
            ("Pseudox.", ""),
            ("So dox.", ""),
            ("Showdox.", ""),
            ("Ei, Sudx, acende a luz da sala.", "acende a luz da sala."),
        ]:
            self.assertEqual(command, wake.match(text), text)

    def test_split_in_two_only_when_together_it_sounds_just_like_it(self):
        wake = WakeWords(["Sudox"])
        self.assertEqual("que horas são?", wake.match("Su docs, que horas são?"))
        self.assertEqual("que horas são?", wake.match("Sudo X, que horas são?"))
        for text in ["Só toca a próxima.", "Só toque samba.", "Sou do Rio."]:
            self.assertIsNone(wake.match(text), text)

    def test_a_last_vowel_lost_only_of_a_longer_name(self):
        self.assertIsNone(WakeWords(["Grog"]).match("Grg, que horas são?"), "its only one")

    def test_another_sibilant_first_only_for_a_longer_name(self):
        self.assertEqual("", WakeWords(["Sudox"]).match("Judox."))
        self.assertIsNone(WakeWords(["Sara"]).match("Xará, tudo bem?"))

    def test_a_last_x_sounds_like_ks(self):
        self.assertEqual(sound("tóraks"), sound("tórax"))
        self.assertEqual(sound("chícara"), sound("xícara"), "elsewhere, as in xícara")
        self.assertEqual(sound("caicha"), sound("caixa"))

    def test_cyrillic_reads_as_latin_letters(self):
        self.assertEqual(sound("sudoks"), sound("Судокс"))
        self.assertEqual(sound("Jarvis"), sound("Жарвис"))
        self.assertEqual(sound("rato"), sound("хато"), "х is the r of rato")
        self.assertEqual(sound("Grog"), sound("Грог"))

    def test_called_by_its_name(self):
        wake = WakeWords(["Sudox"])
        self.assertEqual("que horas são?", wake.match("Sudox, que horas são?"))
        self.assertEqual("acende a luz da sala.", wake.match("Ei, Sudox, acende a luz da sala."))
        self.assertEqual("acende a luz.", wake.match("Eis-Sudox, acende a luz."), "Ei, as heard")
        self.assertEqual("toca Legião Urbana.", wake.match("Sudocks, toca Legião Urbana."))
        self.assertEqual("", wake.match("Судокс."), "alone, taken for Russian")
        self.assertEqual((0, 6), wake.find("Sudoks, que horas são?"))

    def test_not_called(self):
        wake = WakeWords(["Sudox"])
        for text in [
            "Grog, que horas são?",
            "Sudo apt update.",
            "Sudoeste do Brasil.",
            "Sudeste.",
            "O Sudão.",
            "Tudo bem?",
            "Suado demais.",
            "Pseudo código.",
            "Pseudônimo.",
            "Estudos de caso.",
            "Só dois.",
            "Suas docas.",
            "Sutis.",
            "Stocks.",
            "Суд.",
        ]:
            self.assertIsNone(wake.match(text), text)


if __name__ == "__main__":
    unittest.main()
