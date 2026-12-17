"""Wake words: is an utterance addressed to sauron? Matched on its transcript by
how words sound rather than how they're spelled: speech-to-text spells an
unusual name many ways, and from afar mixes up its first sounds ("Drug" for
"Krug"), while words that sound almost like it ("Droga", "truque") are other
words. "Sauron" comes out as "Saurom", as "Eissauron" with an "Ei" said with
it, or as "Sauro", its last n unheard (plans/voice.md, "Sauron").
"""

import re
import unicodedata

# Words that may come before the wake word: "Ei, Sauron, ...", "Ok Sauron ...".
MAX_LEADING_WORDS = 2
_WORDS = re.compile(r"[^\W_]+")

# Spellings of one sound (Portuguese first), to class symbols (upper case).
_SPELLINGS = [
    (r"gu(?=[ei])", "K"),  # "guerra"
    (r"qu", "K"),
    (r"c(?=[ei])", "S"),
    (r"g(?=[ei])", "J"),
    (r"x$", "KS"),  # last, as in "tórax"
    (r"[cs]h|x", "X"),
    (r"lh", "R"),
    (r"nh", "N"),
    (r"ph", "F"),
    (r"th", "T"),
    (r"h", ""),  # silent
]
# What's left: sounds alike, and that speech-to-text mixes up.
_CLASSES = str.maketrans({
    "c": "K", "g": "K", "k": "K", "q": "K",
    "b": "P", "p": "P",
    "d": "T", "t": "T",
    "f": "F", "v": "F",
    "s": "S", "z": "S",
    "j": "J",
    "l": "R", "r": "R",
    "m": "N", "n": "N",
    "w": "u", "y": "i",
    "e": "i", "o": "u",  # unstressed, they sound like i and u
})  # fmt: skip

# Parakeet writes what it takes for Russian, Ukrainian or Bulgarian in
# Cyrillic, short utterances most of all: a name alone, under a second of
# audio, often is. Read as the Latin letters that sound alike (after accents
# go: й is и then), х as the Brazilian r of "rato".
_CYRILLIC = str.maketrans({
    "а": "a", "б": "b", "в": "v", "г": "g", "ґ": "g", "д": "d", "е": "e", "є": "e",
    "ж": "j", "з": "z", "и": "i", "і": "i", "к": "k", "л": "l", "м": "m", "н": "n",
    "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "r",
    "ц": "ts", "ч": "tch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "i", "ь": "",
    "э": "e", "ю": "iu", "я": "ia",
})  # fmt: skip


def _plain(word):
    word = unicodedata.normalize("NFKD", word.lower())
    word = "".join(c for c in word if not unicodedata.combining(c)).translate(_CYRILLIC)
    return re.sub(r"[^a-z0-9]", "", word)


def sound(word):
    """A rough phonetic key of a word: letters that sound alike become one
    symbol, and a final vowel after a consonant goes, as speakers add one to
    a last consonant ("rock" -> "róqui") and speech-to-text may spell it."""
    key = _plain(word)
    for spelling, symbol in _SPELLINGS:
        key = re.sub(spelling, symbol, key)
    key = re.sub(r"(.)\1+", r"\1", key.translate(_CLASSES))
    if len(key) >= 3 and key[-1] in "aiu" and key[-2].isupper():
        key = key[:-1]
    return key


# Sounds that speech-to-text mixes up at the start of a word, more so from
# afar: a "G" comes out as a "D" or a "P".
_PLOSIVES = "KPT"
_SIBILANTS = "SXJ"


def _voiced_end(word):
    """Whether the last consonant of a word is voiced: the "g" of "Drogue", not
    the "qu" of "truque"."""
    return re.sub(r"[aeiouyh]+$", "", _plain(word))[-1:] in "bdgjvz"


def _alike(key, word, target):
    """Whether `word`, sounding like `key`, may be a word of a wake phrase:
    `target`, how that one sounds, whether its last consonant is voiced and
    how it's spelled."""
    target, voiced, spelled = target
    if key == target:
        return True
    # A final consonant may get lost too: "Calim" for "Kalimba".
    if len(target) >= 3 and target[-1].isupper() and key == target[:-1]:
        return True
    # A last n or m unheard, the vowel before it left as it was: "Sauro" for
    # "Sauron". Only spelled just so: more words sound like that ("Saulo").
    if len(spelled) >= 5 and spelled[-1] in "mn" and _plain(word) == spelled[:-1]:
        return True
    # And the last vowel of a longer name, unstressed between consonants:
    # "Saurn" for "Sauron". Not a name's only one: "Krg" is no word.
    vowels = [i for i, symbol in enumerate(target) if symbol in "aiu"]
    if len(vowels) >= 2 and 0 < (i := vowels[-1]) < len(target) - 1:
        if target[i - 1].isupper() and target[i + 1].isupper() and key == target[:i] + target[i + 1 :]:
            return True
    # An "Ei" said with a longer name, written as one word: "Eissauron".
    if len(target) >= 5 and key == "i" + target:
        return True
    # Another sibilant first, for a longer name: "Chauron" for "Sauron".
    if len(target) >= 5 and target[0] in _SIBILANTS and key[:1] in _SIBILANTS and key[1:] == target[1:]:
        return True
    # Another plosive first: "Drug" for "Krug". Unless it ends in a, o or u, as
    # Portuguese words that sound like that mostly do ("droga", "troco",
    # "truco"), or its last consonant isn't voiced alike ("truque", "troquei").
    return (
        len(target) >= 3
        and target[0] in _PLOSIVES
        and key[:1] in _PLOSIVES
        and key[1:] == target[1:]
        and _plain(word)[-1:] not in "aou"
        and _voiced_end(word) == voiced
    )


class WakeWords:
    """Wake phrases (one word or more each, like "Jarvis" or "Ok computer")."""

    def __init__(self, phrases):
        words = [_WORDS.findall(phrase) for phrase in phrases]
        self.spellings = {tuple(word.casefold() for word in phrase) for phrase in words if phrase}
        self.phrases = [[(sound(w), _voiced_end(w), _plain(w)) for w in p] for p in words]
        self.phrases = [p for p in self.phrases if p and all(key for key, _, _ in p)]

    def exact(self, text):
        """Whether all of `text` is a configured phrase, ignoring case and
        punctuation, without phonetic matches or leading words."""
        return tuple(word.casefold() for word in _WORDS.findall(text)) in self.spellings

    def match(self, text, anywhere=False):
        """The command in `text` after a wake phrase near its start ("" when
        there's nothing after it), or None when it has none. `anywhere`:
        after the first wake phrase anywhere in it, for text that starts
        anywhere, like a window cut out of what was heard over music."""
        found = self.find(text, anywhere)
        return None if found is None else text[found[1] :].lstrip(" ,.;:!?…-–—").strip()

    def find(self, text, anywhere=False):
        """Where the wake phrase is in `text`, as for match: (where it
        starts, where it ends), or None."""
        words = list(_WORDS.finditer(text))
        keys = [sound(w.group()) for w in words]
        for phrase in self.phrases:
            leading = len(words) if anywhere else MAX_LEADING_WORDS
            for start in range(min(leading + 1, len(words))):
                if (end := _heard_at(words, keys, phrase, start)) is not None:
                    return words[start].start(), words[end - 1].end()
        return None


def _heard_at(words, keys, phrase, start):
    """Whether `phrase` was heard from `words[start]` on: the index after its
    last word, or None. Each of its words may come out as two, as
    speech-to-text splits a name it doesn't know ("Sau Ron" for "Sauron"),
    when together they sound just like it: matched as loosely as one word,
    too many pairs of short words would call it (see _alike)."""
    at = start
    for target in phrase:
        if at < len(words) and _alike(keys[at], words[at].group(), target):
            at += 1
        elif at + 1 < len(words) and sound(words[at].group() + words[at + 1].group()) == target[0]:
            at += 2
        else:
            return None
    return at
