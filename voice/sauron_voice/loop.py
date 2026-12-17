"""The voice loop: waits for an utterance (see ears.py) and, when it's for
sauron ("Sauron, ..."), asks sauron and speaks the answer as it streams in (see
mouth.py), listening meanwhile: someone calling sauron then ("Sauron", or
"Sauron, ...") cuts the answer off at once, and what they say is answered
instead. While sauron's own sound plays, what the mic hears of it isn't
taken for speech (see echo.py): only someone heard over it. After an
answer, what's said from where whoever sauron answered talked from needs no
wake word for a while, as far as a ReSpeaker tells where speech comes from
(see follow). sauron may also ask it to listen now, to stop answering, to
turn its mic off, or to say something though no one asked (a timer going
off), and tells it when it plays music (see commands.py). Listening only
when asked (the listen setting, on a desktop), its mic is off but for what's
said once sauron asks it to listen (see arm)."""

import logging
import threading
import time
from dataclasses import dataclass

from .audio import FRAME_BYTES, FRAME_S, MicError
from .ears import Ears, Heard
from .mouth import Mouth, Turn, where
from .ring import turned

log = logging.getLogger("sauron_voice")

# After just the wake word, or a question from sauron ("Posso?"), how long what's
# said next needs none.
AWAKE_S = 8.0

# After an answer, what's said from at most this many degrees off where
# whoever sauron answered talked from (as a ReSpeaker hears it) needs no wake
# word, for followUpSeconds: two people a meter apart, 2 m away, are ~30°
# apart.
FOLLOW_DEGREES = 30

# What it tells sauron while it answers, or says what sauron asked it to.
ANSWERING = ("answering", "speaking", "announcing")

# How often, at most, its sound says sauron is back: sauron may come and go a few
# times as it restarts.
BACK_EVERY_S = 60.0

# What sauron asks it to say waits this long, at most, for it to be done
# answering, looking this often (see Voice.say).
SAY_WAIT_S = 60.0
SAY_POLL_S = 0.2

# It takes a frame of what the mic hears every 32 ms: this long without
# one, with its mic on and there, it's stuck (see healthy).
STUCK_S = 30.0


@dataclass
class Result:
    """What a turn did: `answered` sauron asked `command` (how it went: `turn`),
    `woken` just the wake word, or `ignored` what wasn't for sauron. `then`:
    what was heard while sauron answered, to take next: someone calling sauron,
    which cut the answer off, or what was still being said once it was
    over."""

    kind: str  # answered, woken or ignored
    heard: Heard
    command: str | None = None
    turn: Turn | None = None
    then: Heard | None = None


class Voice:
    """Wires the mic, the models and sauron together. `player(rate, speaker)`
    makes a Player for a sample rate, on the speaker sauron picked (a name, or
    None: its own), `ask(text, said)` yields sauron's answer to a text as it
    streams (("text", text) and ("tool", name)), `wake` gives the WakeWords to
    answer to (None: answers anything), `report` tells sauron what it's doing,
    `report_heard(text, final)` what it heard for sauron (see reporter.py), and
    `captions` whether sauron shows that (its skin.captions): only then is what
    it hears for sauron reported, and are its partials made to its end.
    `partial_stt` transcribes partials (None: none, see Ears). `echo` (an
    Echo) keeps sauron's own sound from being taken for someone talking (None:
    nothing does); `filler(tool)`, what to say while sauron uses a tool before
    saying anything (see fillers.py); `clock` tells the time, as the mic
    stamps its frames.
    `ring` (a Ring, or None) is shown what it does and told whether sauron's
    mic is on: a ReSpeaker's ring and mute button (see ring.py), which also
    says where speech comes from (see follow)."""

    def __init__(
        self,
        settings,
        *,
        mic,
        vad,
        stt,
        tts,
        player,
        ask,
        wake=lambda: None,
        report=lambda state: None,
        report_heard=lambda text, final: None,
        captions=lambda: False,
        partial_stt=None,
        echo=None,
        filler=lambda tool: None,
        clock=time.monotonic,
        ring=None,
        frame_bytes=FRAME_BYTES,
        frame_s=FRAME_S,
    ):
        self.report = report
        self.ring = ring
        # Listening only when asked, and asked: its mic on (see arm).
        self.asked = settings["listen"] == "asked"
        self.armed = False
        # Its answer asked something: it listens again once it's said.
        self.ask_back = False
        self.awake_until = 0.0
        self.awake_why = None  # why what's said until then needs no wake word (see awake)
        self.follow_s = settings["followUpSeconds"]
        self.follow_until = 0.0
        self.followed = None  # where whoever sauron last answered talked from (see follow)
        self.told = None  # what it last told sauron it's doing
        self.no_mic = False
        self.muted = False  # its mic is switched off (see set_mic)
        self.music = False  # sauron plays music (see set_music)
        self.speaker = None  # the speaker sauron picked for it (see set_speaker)
        # How much of the last answer was said before it was cut off, for
        # sauron, with what's asked next: None when it wasn't.
        self.cut_off = None
        self._turn_lock = threading.Lock()
        self._stops = 0
        self._telling = threading.Lock()
        self._back_at = None  # when its sound last said sauron is back
        self._saying = threading.Lock()
        self._to_say = []  # what sauron asked it to say, still to: (text, sound, until when)
        self._announcing = False  # a thread says it
        self.mouth = Mouth(
            tts=tts,
            player=lambda rate: player(rate, self.speaker),
            ask=ask,
            tell=self.tell,
            captions=captions,
            played=echo.played if echo is not None else lambda seconds, speech=False: None,
            filler=filler,
            clock=clock,
        )
        self.ears = Ears(
            settings,
            mic=mic,
            vad=vad,
            stt=stt,
            partial_stt=partial_stt,
            wake=wake,
            awake=self.awake,
            tell=self.tell,
            chime=self.mouth.chime,
            report_heard=report_heard,
            captions=captions,
            music=lambda: self.music,
            echo=echo,
            busy=lambda: self.mouth.state,
            called=self._called,
            follows=self.follows,
            where=ring.angle if ring is not None else lambda start, end: None,
            expires=lambda: self.awake_until if self.armed else None,
            frame_bytes=frame_bytes,
            frame_s=frame_s,
        )
        if (watch := getattr(mic, "watch", None)) is not None:
            watch(self._mic)

    def run(self):
        """Turns, forever. Only ends (raising MicError) when the mic's input
        does: a file's. What the mic hears while sauron's sounds play is heard
        too, but for their echo (see echo.py): a reply comes quickly
        ("Sim"), and someone may call sauron while it answers."""
        log.info("listening")
        then = None
        while True:
            try:
                result = self.turn(then)
            except MicError:
                raise
            except Exception as e:
                log.error("the turn failed: %s", where(e))
                self.tell("error")
                then = None
            else:
                heard, then = result.heard, result.then
                if result.kind == "cancelled":
                    continue
                if result.kind == "ignored":
                    self._ignored(heard)
                    continue
                if result.kind == "woken":
                    log.info("just the wake word: %s", self.ears.describe(heard))
                    if heard.chimed:
                        # Its sound played as they spoke: no need to wait
                        # for it.
                        continue
                else:
                    log.info("%s", result.turn)
            self.mouth.quiet()
            if self.ask_back:
                self.ask_back = False
                self.arm("asked")

    def turn(self, heard=None):
        """Listens for an utterance, unless given one (`heard`, heard while
        sauron answered), and answers it when it's for sauron (see answer), or
        after just the wake word, listens without it for a while (awake), as
        after an answer asking something (asked), and after any other from
        where whoever sauron answered talked from (see follow). Returns once
        its sounds are over, or once someone called sauron while it
        answered."""
        if heard is None:
            heard = self.ears.listen()
        if heard is None:
            # Asked to listen, nobody talked, or it was over before they did.
            log.info("nothing said")
            self.disarm()
            self.tell(self.idle())
            return Result("cancelled", heard)
        self.disarm()
        with self._turn_lock:
            if self.ears.forgetting:
                return Result("cancelled", heard)
            if heard.said:
                self.awake_until = 0.0
            command = self.ears.address(heard)
            if command is None and self._follows_up(heard):
                command = self.ears.address(heard, follows=True)
            if command == "":
                self.wake_up("awake")
            stops = self._stops
        if command is None:
            self.mouth.quiet()
            return Result("ignored", heard)
        if not command:
            self.mouth.quiet()
            with self._turn_lock:
                if stops != self._stops:
                    return Result("cancelled", heard)
                if not heard.chimed:
                    self.mouth.chime("listening")
            self.mouth.quiet()
            return Result("woken", heard, command)
        turn, then = self.answer(heard, command, stops)
        if turn is None:
            return Result("cancelled", heard)
        return Result("answered", heard, command, turn, then)

    def answer(self, heard, command, stops):
        """Asks sauron `command` and speaks its answer, listening meanwhile:
        what isn't for sauron is let be, while someone calling sauron cuts the
        answer off (see _called), what they say to be answered next. sauron
        hears how much of an answer cut off was said, with what's asked
        next. An answer asking something wakes it up (asked): the reply
        needs no wake word, even when it started as sauron finished asking.
        Any other lets what's said next from where `heard` came from go
        without it for a while (see follow). Returns the turn, and what was
        heard while it answered to take next, if anything: what was for
        sauron, or what was still being said once the answer was over."""
        with self._turn_lock:
            if stops != self._stops:
                return None, None
            self.follow_until = 0.0
            answering = self.mouth.start(heard, command, self.cut_off)
            self.cut_off = None
        then = None
        try:
            while (later := self.ears.listen(until=answering.done.is_set)) is not None:
                if answering.done.is_set():
                    then = later
                    break
                if self.ears.command(later.said, later.needs_name, later.addressed, later.anywhere) is None:
                    self._ignored(later)
                    continue
                self._called()
                then = later
                break
        except MicError:
            pass  # a file's end, as the mic: the answer goes on, and the next turn ends there
        finally:
            answering.done.wait()
        turn = answering.turn()
        with self._turn_lock:
            if stops != self._stops:
                return turn, None
            if turn.stopped:
                self.cut_off = turn.said
            elif turn.answer.rstrip().endswith("?") and self.asked:
                self.ask_back = then is None
            elif turn.answer.rstrip().endswith("?"):
                self.wake_up("asked")
                if then is not None:
                    then.needs_name = False
            elif heard.angle is not None:
                self.follow(heard.angle)
        return turn, then

    def follow(self, angle):
        """For followUpSeconds from now, what's said from about `angle`
        (where whoever sauron just answered talked from, FOLLOW_DEGREES at
        most off it) needs no wake word: a follow-up ("e amanhã?"). sauron is
        told it's following meanwhile (see idle), for its skin and ring to
        show, rather than awake: its music isn't ducked."""
        self.follow_until = time.monotonic() + self.follow_s
        self.followed = angle

    def follows(self):
        """Whether what's said now could follow sauron's last answer, without
        its name (see follow): not while music plays, which the VAD takes for
        speech."""
        return not self.music and time.monotonic() < self.follow_until

    def _follows_up(self, heard):
        """Whether `heard`, without sauron's name, follows its last answer: it
        started while it could (see follows), from about where whoever sauron
        answered talked from. Says how far off it was, never what was
        said."""
        if not (heard.said and heard.follows) or heard.angle is None or self.followed is None:
            return False
        off = round(abs(turned(heard.angle - self.followed)))
        if off > FOLLOW_DEGREES:
            log.info("not a follow-up: %d° off where sauron was asked from", off)
            return False
        log.info("a follow-up, %d° off where sauron was asked from", off)
        return True

    def _called(self):
        """Someone turned out to talk to sauron: what it answers or announces,
        if anything, is cut off at once, and what it was to announce goes
        (sauron stops its timers going off then)."""
        self._hush()
        if self.mouth.state is not None and not self.mouth.stopping.is_set():
            log.info("called while answering: cutting it off")
            self.mouth.stop()

    def _ignored(self, heard):
        """Logs how what wasn't for sauron sounded, to tell a quiet mic from a
        wake word misheard: never what was said."""
        why = "not for sauron" if heard.said else "no words heard"
        log.info("%s: %s", why, self.ears.describe(heard))

    def wake_up(self, why):
        """What's said for a while needs no wake word, `why` being awake (its
        name came alone) or asked (its answer asked something)."""
        self.awake_until = time.monotonic() + AWAKE_S
        self.awake_why = why

    def awake(self):
        """Why what's said now needs no wake word, awake or asked (see
        wake_up), or None when it needs one."""
        return self.awake_why if time.monotonic() < self.awake_until else None

    def idle(self):
        """What it does while nobody talks to sauron: awake or asked (see
        awake), following (see follows), or listening."""
        return self.awake() or ("following" if self.follows() else "listening")

    def close(self):
        """Closes the mic, what transcribes partials, and the ring."""
        self.ears.close()
        if self.ring is not None:
            self.ring.close()

    def healthy(self):
        """Whether it takes what the mic hears, as it should (see
        watchdog.py): lately, or there's nothing to take, its mic switched
        off or none, or it listens when asked and wasn't."""
        if self.muted or self.no_mic or (self.asked and not self.armed):
            return True
        return time.monotonic() - self.ears.heard_at < STUCK_S

    def listen_now(self):
        """Listens to what's said next without its name, as if called, once
        it stopped what it was saying, if anything, and dropped what it was
        to announce: its sound says it listens. Listening when asked, its
        mic goes on for it (see arm)."""
        self._hush()
        self.mouth.stop()
        if self.asked:
            self.arm("awake")
            return
        self.wake_up("awake")
        self.mouth.chime("listening")

    def arm(self, why):
        """Listening when asked: its mic on, and what's said next taken
        without a name, if it starts within AWAKE_S, `why` being awake (sauron
        asked it to listen) or asked (its answer asked something). Its sound
        says it listens. Once that's over, or nobody talked, its mic is off
        again (see disarm). Not while its mic is switched off."""
        if self.muted:
            self.tell(self.idle())
            return
        self.ears.finishing = False
        self.wake_up(why)
        self.armed = True
        self.ears.heard_at = time.monotonic()
        if (switch := getattr(self.ears.mic, "switch", None)) is not None:
            switch(True)
        self.ears.forget()
        self.mouth.chime("listening")
        self.tell(why)

    def disarm(self):
        """Listening when asked: its mic off again, until sauron asks."""
        if not self.armed:
            return
        self.armed = False
        self.awake_until = 0.0
        if (switch := getattr(self.ears.mic, "switch", None)) is not None:
            switch(False)

    def finish(self):
        """What's being said is over, as whoever said it says (sauron's
        `send`, a click): taken as it is, at once."""
        self.ears.finish()

    def say(self, text, sound=None):
        """Says `text` though no one asked (sauron's timer going off), after
        earcon `sound`, on a thread: once it's done answering, if it is
        (SAY_WAIT_S at most, else it goes unsaid), one after the other, as
        asked; the same thing asked again while it waits, once."""
        with self._saying:
            said = (text, sound)
            self._to_say = [s for s in self._to_say if s[:2] != said]
            self._to_say.append((text, sound, time.monotonic() + SAY_WAIT_S))
            if self._announcing:
                return
            self._announcing = True
        threading.Thread(target=self._announce, daemon=True, name="say").start()

    def _announce(self):
        """Says what sauron asked it to (see say), until there's nothing left."""
        while (said := self._next_to_say()) is not None:
            if not self.mouth.announce(*said):
                time.sleep(SAY_POLL_S)
                continue
            with self._saying:
                self._to_say = [s for s in self._to_say if s[:2] != said]
            self._spoke()

    def _next_to_say(self):
        """What it says next, (text, sound), dropping what waited too long; or
        None, the thread saying it gone then."""
        with self._saying:
            now = time.monotonic()
            if late := [s for s in self._to_say if s[2] <= now]:
                log.info("not announcing %d: still answering", len(late))
            self._to_say = [s for s in self._to_say if s[2] > now]
            if not self._to_say:
                self._announcing = False
                return None
            return self._to_say[0][:2]

    def _hush(self):
        """Drops what it was to announce."""
        with self._saying:
            self._to_say = []

    def _spoke(self):
        """An announcement is over: sauron is told what it does now, unless it
        was told something else meanwhile (someone talking to sauron, say), as
        no frame may come from the mic to tell it (switched off)."""
        with self._telling:
            announcing = self.told == "announcing"
        if announcing:
            self.tell(self.mouth.state or self.idle())

    def back(self):
        """sauron answers, at first or again after it was away (it restarted,
        say after an update): its sound says so, unless it played a moment
        ago or sauron-voice is answering."""
        now = time.monotonic()
        with self._telling:
            if self.told in ANSWERING or (self._back_at is not None and now - self._back_at < BACK_EVERY_S):
                return
            self._back_at = now
        log.info("sauron is back")
        self.mouth.chime("back")

    def stop(self):
        """Cancels the current interaction without switching off the mic."""
        with self._turn_lock:
            self._stops += 1
            self.awake_until = self.follow_until = 0.0
            self.cut_off = None
            self.ears.forget(discard=True)
            self._hush()
            self.mouth.stop()
            self.ask_back = False
            self.disarm()
            self.tell("listening")

    def set_mic(self, on):
        """Switches the mic on or off: off, it records nothing, and sauron is
        told it's muted, once it's done answering if it is. What was being
        said is forgotten. The ring is told, even when it was already so."""
        if self.ring is not None:
            self.ring.mic(on)
        if self.muted == (not on):
            return
        self.muted = not on
        if self.asked:
            # Its mic only goes on when asked to listen.
            self.disarm()
        elif (switch := getattr(self.ears.mic, "switch", None)) is not None:
            switch(on)
        self.ears.forget()
        log.info("mic %s", "on" if on else "off")
        with self._telling:
            answering = self.told in ANSWERING
        if not answering:
            self.tell(self.idle())

    def set_music(self, playing):
        """sauron plays music, or no longer does: while it does, its name is
        looked for in short windows of what's heard (see Ears._window), and
        from the next frame on once it stops, as usual."""
        if self.music == playing:
            return
        self.music = playing
        log.info("music %s", "on" if playing else "off")

    def set_speaker(self, name):
        """What it says from now on plays on speaker `name`, sauron's pick, or
        on its own (its speaker setting, or the default) with None. Gone,
        PipeWire plays it on the default meanwhile."""
        if self.speaker == name:
            return
        self.speaker = name
        log.info("speaking on %s", name or "its own speaker")

    def tell(self, state):
        """Tells sauron what it's doing, when that changed: muted, while the
        mic is switched off, or no mic, while there's none, when it would be
        listening."""
        with self._telling:
            if state in ("listening", "awake", "asked", "following"):
                if self.muted:
                    state = "muted"
                elif self.no_mic:
                    state = "no-mic"
            if state != self.told:
                self.told = state
                self.report(state)
                if self.ring is not None:
                    self.ring.show(state)

    def _mic(self, state):
        """What the mic says: no-mic, or listening once it's back."""
        self.no_mic = state == "no-mic"
        self.tell(state)
