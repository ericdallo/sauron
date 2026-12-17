import unittest

from sauron_voice.wake import WakeWords, sound


class SoundTest(unittest.TestCase):
    def test_spellings_of_krug(self):
        # Spellings of a one-syllable name that sound alike, as Parakeet writes
        # such a name in Portuguese.
        for word in ["Krug", "krug", "Kruga", "Krugue", "Krúgui", "Crug", "Cruga", "Kruk", "Krugg", "KRUG"]:
            self.assertEqual(sound("Krug"), sound(word), word)

    def test_other_words(self):
        for word in ["Droga", "Broca", "Troca", "Pro", "Bro", "Claro", "Grau", "Grosso", "Gol", "Geral"]:
            self.assertNotEqual(sound("Krug"), sound(word), word)

    def test_portuguese_spellings(self):
        self.assertEqual(sound("guerra"), sound("kera"))
        self.assertNotEqual(sound("gera"), sound("kera"), "g before e is soft")
        self.assertEqual(sound("quilo"), sound("kilo"))
        self.assertEqual(sound("chave"), sound("xave"))
        self.assertEqual(sound("hora"), sound("ora"))


class WakeWordsTest(unittest.TestCase):
    def test_command_after_the_wake_word(self):
        wake = WakeWords(["Krug"])
        self.assertEqual("que horas são?", wake.match("Krug, que horas são?"))
        self.assertEqual(
            "qual é a previsão do tempo para amanhã?",
            wake.match("Kruga, qual é a previsão do tempo para amanhã?"),
        )
        self.assertEqual("Acende a luz da sala.", wake.match("Krugue. Acende a luz da sala."))

    def test_words_before_it(self):
        wake = WakeWords(["Krug"])
        self.assertEqual("me conta uma piada.", wake.match("Ei, Krug, me conta uma piada."))
        self.assertEqual("acende a luz.", wake.match("Ok Krug acende a luz."))
        self.assertIsNone(wake.match("Você viu o Krug ontem?"), "too far in")

    def test_another_first_plosive_from_afar(self):
        # As Parakeet hears such a name from a few meters away, through a speakerphone.
        wake = WakeWords(["Krug"])
        self.assertEqual("que horas são?", wake.match("Drog, que horas são?"))
        self.assertEqual("coração.", wake.match("Drogue, coração."))
        self.assertEqual("acende a luz.", wake.match("Prog, acende a luz."))
        self.assertEqual("", wake.match("Drog."))
        for text in ["Droga, esqueci.", "O troco tá aqui.", "Truco!", "Troca o canal.", "Broca nova."]:
            self.assertIsNone(wake.match(text), text)
        # Nor when its last consonant isn't voiced like Krug's.
        for text in ["Truque de mágica.", "O truque é esse.", "Troquei o pneu.", "Troque de canal."]:
            self.assertIsNone(wake.match(text), text)

    def test_anywhere(self):
        # In a window cut out of what was heard over music.
        wake = WakeWords(["Krug"])
        text = "e o sol brilhou na estrada, Krug, toca outra"
        self.assertIsNone(wake.match(text))
        self.assertEqual("toca outra", wake.match(text, anywhere=True))
        self.assertEqual((28, 32), wake.find(text, anywhere=True))
        self.assertEqual((0, 4), wake.find("Krug, que horas são?"))
        self.assertIsNone(wake.match("a droga da estrada, o truque", anywhere=True))

    def test_just_the_wake_word(self):
        wake = WakeWords(["Krug"])
        self.assertEqual("", wake.match("Krug."))
        self.assertEqual("", wake.match("Ei, Kruga?"))

    def test_exact_phrase_is_literal_and_whole(self):
        wake = WakeWords(["Krug", "OK computador"])
        self.assertTrue(wake.exact("KRUG!"))
        self.assertTrue(wake.exact("ok, computador..."))
        for text in ("Drog", "Krugue", "Ei, Krug", "Krug, sim", "computador", ""):
            self.assertFalse(wake.exact(text), text)

    def test_not_addressed(self):
        wake = WakeWords(["Krug"])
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
        self.assertIsNone(WakeWords([]).match("Krug, que horas são?"))
        self.assertIsNone(WakeWords(["", "!!"]).match("Krug, que horas são?"))


class SauronTest(unittest.TestCase):
    # How Parakeet wrote "Sauron", said "SÁU-ron" by Supertonic's and Piper's
    # Portuguese voices (plans/voice.md, "Sauron").
    def test_spellings_of_sauron(self):
        for word in ["Sauron", "sauron", "SAURON", "Saurom", "Saurón", "Саурон"]:
            self.assertEqual(sound("Sauron"), sound(word), word)

    def test_as_it_was_heard(self):
        wake = WakeWords(["Sauron"])
        for text, command in [
            ("Sauron, que horas são?", "que horas são?"),
            ("Sauron", ""),
            ("Sauron toca a legião urbana.", "toca a legião urbana."),
            ("Eis Sauron acende a luz da sala.", "acende a luz da sala."),
            ("Eissauron acende a luz da sala.", "acende a luz da sala."),
            ("Esauron acende a luz da sala.", "acende a luz da sala."),
            ("E-sauron acende a luz da sala.", "acende a luz da sala."),
            ("Sauro", ""),
        ]:
            self.assertEqual(command, wake.match(text), text)

    def test_a_last_n_unheard_only_spelled_just_so(self):
        wake = WakeWords(["Sauron"])
        self.assertEqual("", wake.match("sauro."))
        for text in ["Saulo, tudo bem?", "Sauna amanhã.", "Saur."]:
            self.assertIsNone(wake.match(text), text)

    def test_an_ei_with_it_only_for_a_longer_name(self):
        self.assertEqual("", WakeWords(["Sauron"]).match("Eisauron."))
        self.assertIsNone(WakeWords(["Krug"]).match("Ekrug, que horas são?"))

    def test_split_in_two_only_when_together_it_sounds_just_like_it(self):
        wake = WakeWords(["Sauron"])
        self.assertEqual("que horas são?", wake.match("Sau Ron, que horas são?"))
        self.assertEqual("que horas são?", wake.match("Sau rom, que horas são?"))
        for text in ["Sou Ronaldo.", "São Romão.", "Sal Rom."]:
            self.assertIsNone(wake.match(text), text)

    def test_a_last_vowel_lost_only_of_a_longer_name(self):
        self.assertEqual("", WakeWords(["Sauron"]).match("Saurn."))
        self.assertIsNone(WakeWords(["Krug"]).match("Krg, que horas são?"), "its only one")

    def test_another_sibilant_first_only_for_a_longer_name(self):
        self.assertEqual("", WakeWords(["Sauron"]).match("Chauron."))
        self.assertIsNone(WakeWords(["Sara"]).match("Xará, tudo bem?"))

    def test_a_last_x_sounds_like_ks(self):
        self.assertEqual(sound("tóraks"), sound("tórax"))
        self.assertEqual(sound("chícara"), sound("xícara"), "elsewhere, as in xícara")
        self.assertEqual(sound("caicha"), sound("caixa"))

    def test_cyrillic_reads_as_latin_letters(self):
        self.assertEqual(sound("Sauron"), sound("Саурон"))
        self.assertEqual(sound("Jarvis"), sound("Жарвис"))
        self.assertEqual(sound("rato"), sound("хато"), "х is the r of rato")
        self.assertEqual(sound("Krug"), sound("Круг"))

    def test_called_by_its_name(self):
        wake = WakeWords(["Sauron"])
        self.assertEqual("que horas são?", wake.match("Sauron, que horas são?"))
        self.assertEqual("acende a luz da sala.", wake.match("Ei, Sauron, acende a luz da sala."))
        self.assertEqual("acende a luz.", wake.match("Eis-Sauron, acende a luz."), "Ei, as heard")
        self.assertEqual("toca Legião Urbana.", wake.match("Saurom, toca Legião Urbana."))
        self.assertEqual("", wake.match("Саурон."), "alone, taken for Russian")
        self.assertEqual((0, 6), wake.find("Sauron, que horas são?"))

    def test_not_called(self):
        wake = WakeWords(["Sauron"])
        for text in [
            "Krug, que horas são?",
            "Saulo, tudo bem?",
            "Sauna amanhã.",
            "Saudade.",
            "Saúde!",
            "São Roque.",
            "Sal grosso.",
            "Salvo, porque meu computador está com uma memória alta.",
            "Salam, que horas são?",
            "South.",
            "Sou Ronaldo.",
            "Sabão.",
            "Tudo bem?",
            "Saia daqui.",
        ]:
            self.assertIsNone(wake.match(text), text)


if __name__ == "__main__":
    unittest.main()
