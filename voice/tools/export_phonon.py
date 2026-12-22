"""Exports Phonon 40M (Gradium), its Portuguese model, to what sauron-voice runs
for Pocket TTS (speech.Pocket): it has Pocket TTS's architecture, smaller (9
layers of 512).

  python export_phonon.py OUT_DIR VOICE...

writes the model to OUT_DIR, for tts.model, as export_pocket.py does, and to
its voices/ the ones named of Gradium's Brazilian voices (davi, igor, kaua,
marcelo, otavio, vitor; clarice, debora, flavia, isadora, manuela-lu,
rafaela), for tts.voice.

Its weights are CC-BY-NC-4.0, not for commercial use: what this makes of them
is for one's own machines, never for sauron's repository or its releases.

What it has of its own is as in llama.cpp's conversion/phonon.py. Run it
where export_pocket.py runs.
"""

import argparse
import json
import unicodedata
from pathlib import Path

import export_pocket
import torch
import torch.nn.functional as F
import yaml
from huggingface_hub import hf_hub_download
from pocket_tts import TTSModel
from pocket_tts.modules import mlp
from pocket_tts.utils.config import load_config
from safetensors.torch import load_file
from sentencepiece import sentencepiece_model_pb2

# Its files, the same byte for byte as gradium/phonon-40m-pt's (revision
# ad0847cbc01113a323a027963e1ee5fe9bc1b2d6), which needs a login.
WEIGHTS = ("sachinbaria/phonon-models", "b24d6ad45dfa2eb36c4718589974e5d1382b50c1")
# Its voices, Apache-2.0.
VOICES = ("gradium/phonon-voices", "48cc4f312168a83651a71485b58640f09ad4bc36")
CONDITIONS = "flow_lm.condition_provider.conditioners."

README = f"""# Phonon 40M (Portuguese) for sauron-voice

[Phonon](https://huggingface.co/gradium/phonon-40m-pt), by Gradium, converted to
ONNX by sauron's `voice/tools/export_phonon.py`, from `{WEIGHTS[0]}@{WEIGHTS[1]}`,
and its voices from `{VOICES[0]}@{VOICES[1]}`.

License: [CC-BY-NC-4.0](https://creativecommons.org/licenses/by-nc/4.0/), as its
weights: not for commercial use. Its voices are Apache-2.0.
"""


def fetch(source, path):
    repo, revision = source
    return hf_hub_download(repo, path, revision=revision)


def adapt_layers():
    """pocket_tts's layers, and export_pocket's, as Phonon has them: an exact
    GELU, where they approximate it, and the norm of the time embedding by the
    mean square, not the variance."""
    gelu = F.gelu
    F.gelu = lambda x, approximate="none": gelu(x)
    mlp._rms_norm = lambda x, alpha, eps: (
        x * alpha.to(x) * torch.rsqrt(eps + x.pow(2).mean(dim=-1, keepdim=True))
    )


def tokenizer(spec):
    """Its tokenizer (`spec`, a tokenizer.json) as a SentencePiece model, with
    the same ids. It drops extra spaces: sauron-voice puts 8 before short
    texts, which Pocket TTS says better so, but Phonon says twice ("Buscando,
    buscando.")."""
    kinds = sentencepiece_model_pb2.ModelProto.SentencePiece
    model = sentencepiece_model_pb2.ModelProto()
    pieces = spec["model"]["vocab"]
    for i, (piece, score) in enumerate(pieces):
        # The special ones start with a null, which SentencePiece doesn't take.
        special = {0: kinds.UNKNOWN, 1: kinds.CONTROL, 2: kinds.CONTROL}.get(i, kinds.UNUSED)
        kind = special if "\0" in piece else kinds.BYTE if piece.startswith("<0x") else kinds.NORMAL
        model.pieces.add(piece=piece.replace("\0", ""), score=score, type=kind)
    trainer, normalizer = model.trainer_spec, model.normalizer_spec
    trainer.model_type, trainer.vocab_size = trainer.UNIGRAM, len(pieces)
    trainer.byte_fallback = True
    trainer.unk_id, trainer.bos_id, trainer.eos_id, trainer.pad_id = 0, 1, 2, 3
    normalizer.name = "identity"
    normalizer.add_dummy_prefix = normalizer.escape_whitespaces = True
    normalizer.remove_extra_whitespaces = True
    return model.SerializeToString()


def config_for(phonon, tokenizer_path):
    """pocket_tts's config of its 24-layer Portuguese model, in Phonon's sizes."""
    config = yaml.safe_load(Path(__file__).with_name("pocket_portuguese_24l.yaml").read_text())
    del config["weights_path"]
    lm, own = config["flow_lm"], phonon["flow_lm"]
    lm["insert_bos_before_voice"] = False
    lm["transformer"].update(
        d_model=own["d_model"],
        num_heads=own["num_heads"],
        num_layers=own["num_layers"],
        hidden_scale=own["dim_feedforward"] // own["d_model"],
    )
    lm["flow"].update(depth=own["flow_depth"], dim=own["flow_dim"])
    lm["lookup_table"].update(dim=own["lut_dim"], n_bins=own["n_bins"], tokenizer_path=str(tokenizer_path))
    return config


def condition(phonon, weights):
    """What it adds to every latent: that there's one speaker, at their own
    pace."""
    half = phonon["duration_delta_embedding_dim"] // 2
    periods = phonon["duration_delta_max_period"] ** (torch.arange(half) / (half - 1))
    phases = phonon["duration_delta_scale"] * phonon["duration_delta"] / periods
    pace = torch.cat([phases.cos(), phases.sin()])
    speakers = weights[CONDITIONS + "num_speakers.embed.weight"][phonon["num_speakers"]]
    return (
        speakers @ weights[CONDITIONS + "num_speakers.output_proj.weight"].T
        + pace @ weights[CONDITIONS + "duration_delta.output_proj.weight"].T
    )


def load(phonon, weights, config_path):
    """Phonon in pocket_tts's classes, without a voice encoder: it has none."""
    model = TTSModel._from_pydantic_config_with_weights(
        load_config(config_path), phonon["temp"], phonon["lsd_decode_steps"], None, phonon["eos_threshold"]
    )
    lm = phonon["flow_lm"]
    model.flow_lm.input_linear = torch.nn.Linear(lm["ldim"], lm["d_model"], bias=True)
    named = {
        **weights,
        "flow_lm.conditioner.embed.weight": weights[CONDITIONS + "transcript_in_segment.embed.weight"],
        "flow_lm.input_linear.bias": condition(phonon, weights),
    }
    own = model.state_dict()
    encoder = ("mimi.encoder", "mimi.downsample", "mimi.quantizer.input", "flow_lm.speaker_proj")
    missing = [name for name in own if name not in named and not name.startswith(encoder)]
    assert not missing, f"not in Phonon's weights: {missing}"
    model.load_state_dict({name: w for name, w in named.items() if name in own}, strict=False)
    return model.eval()


def plain(name):
    """A voice's name in plain letters: "Kauã" as "kaua"."""
    return unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("out", type=Path)
    parser.add_argument("voices", nargs="+", metavar="voice", help='like "davi"')
    args = parser.parse_args()
    catalogue = [json.loads(line) for line in Path(fetch(VOICES, "voices.jsonl")).read_text().splitlines()]
    files = {plain(v["name"]): v["filename"] for v in catalogue if v["locale"] == "pt-br"}
    if unknown := set(args.voices) - set(files):
        parser.error(f"no such voice: {', '.join(sorted(unknown))} (there are {', '.join(sorted(files))})")
    adapt_layers()
    args.out.mkdir(parents=True, exist_ok=True)
    phonon = json.loads(Path(fetch(WEIGHTS, "pt/config.json")).read_text())
    weights = {name: w.float() for name, w in load_file(fetch(WEIGHTS, "pt/model.safetensors")).items()}
    tokenizer_path, config_path = args.out / "phonon.model", args.out / "phonon.yaml"
    spec = json.loads(Path(fetch(WEIGHTS, "pt/tokenizer.json")).read_text())
    tokenizer_path.write_bytes(tokenizer(spec))
    config_path.write_text(yaml.safe_dump(config_for(phonon, tokenizer_path)))
    model = load(phonon, weights, config_path)
    export_pocket.export_model(model, "pt", args.out)
    (args.out / "README.md").write_text(README)
    tokenizer_path.unlink()
    config_path.unlink()
    projection = weights[CONDITIONS + "speaker_wavs.output_proj.weight"]
    for name in args.voices:
        # A voice is what the model hears of it, rather than a recording.
        heard = (load_file(fetch(VOICES, files[name]))["speaker_wavs"].float()[0].T @ projection.T)[None]
        model._encode_audio = lambda audio, heard=heard: heard
        state = model.get_state_for_audio_prompt(torch.zeros(1, model.sample_rate))
        export_pocket.save_voice(model, state, args.out / "voices" / f"{name}.npz")


if __name__ == "__main__":
    main()
