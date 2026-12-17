# skins

What shows what sudox is up to, each a part of its own on top of sudox as
it is: they all follow the [brain](../brain/README.md) through `GET
/v1/events` and ask it things through its HTTP API, nothing more.

| Skin                           | Where                                                                  |
|--------------------------------|------------------------------------------------------------------------|
| [station](station/README.md)   | A page, fullscreen on a screen next to sudox                           |
| [desktop](desktop/README.md)   | Its eye on waybar, a bubble and a panel under it, and notifications    |

What they share, in `shared/`: sudox's face (`face.js`, `face.css`), its
icons (`icons.js`), its fonts (`fonts.css`, the files from the Nix package),
and `view.js`, which decides what to show from what sudox says it's up to:
pure, and tested with `node --test` (`test/`).

The brain serves them from `skin.dir` (`body/packages/sudox-skins.nix`
builds it): each skin's page at its folder (`/station/`, where `/` sends,
and `/desktop/`), what they share at `/shared/`. Plain HTML, CSS and JS,
with no build and no dependencies; around them, the windows showing them
(GJS), and the desktop's waybar plugin (C).

## Development

```sh
cd skins
node --test
```

Point a local sudox's `skin.dir` at this folder and open
`http://localhost:8484/`. The fonts come with the Nix package; without them
it falls back to the system's.
