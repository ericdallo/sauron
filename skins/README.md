# skins

What shows what sauron is up to, each a part of its own on top of sauron as
it is: they all follow the [brain](../brain/README.md) through `GET
/v1/events` and ask it things through its HTTP API, nothing more.

| Skin                           | Where                                                                  |
|--------------------------------|------------------------------------------------------------------------|
| [station](station/README.md)   | A page, fullscreen on a screen next to sauron                           |
| [desktop](desktop/README.md)   | Its eye on waybar, a bubble and a panel under it, and notifications    |

What they share, in `shared/`: sauron's face (`face.js`, `face.css`: an
eye, an almond with a slit), its icons (`icons.js`), its fonts (`fonts.css`,
the files from the Nix package), and `view.js`, which decides what to show
from what sauron says it's up to: pure, and tested with `node --test`
(`test/`).

The brain serves them from `skin.dir` (`body/packages/sauron-skins.nix`
builds it): each skin's page at its folder (`/station/`, where `/` sends,
and `/desktop/`), what they share at `/shared/`. The package copies there
only the files it lists for the pages: whatever a page loads must be among
them, or the page doesn't load at all (`test/served.test.js` checks, here
and in what the package installs). Plain HTML, CSS and JS, with no build
and no dependencies; around them, the windows showing them (GJS), and the
desktop's waybar plugin (C).

## Development

```sh
cd skins
node --test
```

Point a local sauron's `skin.dir` at this folder and open
`http://localhost:8484/`. The fonts come with the Nix package; without them
it falls back to the system's. To see them as they're served for real,
point it at a built package's `share/sauron-skins` instead.
