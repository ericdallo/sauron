"""sudox-music: the player sudox plays music with, in the user's session."""


class Refused(Exception):
    """What was asked can't be done. Its message, a plain sentence, goes back
    to sudox as the error: never put what was asked or played in it."""
