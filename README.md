# Flora

Flora is a small static site that draws one hundred different flowers as living point clouds.
Each flower is generated in code, vertex by vertex, and moved by a single WebGL shader. There
are no models, textures, libraries or build step.

![A garden of ten picks planted around a wooden signboard](screenshots/garden.gif)

## What it does

- **One hundred flowers** - 100 species, from Madonna Lily and Tiger Lily through tulips,
  peonies, irises, roses, poppies, orchids and their wilder cousins, each built from its own
  petal surfaces, stamens, leaves and stems.
- **A single-flower viewer** - drag to rotate the bloom and tilt it, press the arrows to browse,
  or turn on autoplay and let it cycle.
- **A garden** - open the picker, tap up to twelve flowers, type a message for the wooden
  signboard and plant. The picks are repeated and shuffled into a field that fills the window,
  with rows receding into a darker haze at the back and a glade left around the sign.
- **Living motion** - every point drifts on a flow field, the petals breathe, and the hair
  strokes shimmer. Planting plays a bottom-up grow-in. The garden itself is a fixed scene: it
  does not rotate.
- **Sharing** - the picks and the signboard message live in the address itself
  (`#g=6,16,29,60&s=hello`). **Share link** copies it and opens a panel that exposes the
  endpoint and the full link, already selected for a manual copy, so the same garden replants
  wherever it is opened, with no server and no account.

| Key | Action |
| --- | --- |
| Drag | Rotate the single flower |
| Left / Right | Previous or next flower |
| Space | Autoplay on or off |
| G | Open the flower index, or the picker in the garden |
| R | Pick a random flower |
| Esc | Close the index, or leave the garden |

## Running it

The site is plain HTML, CSS and ES modules. There is nothing to install or build, but it needs
to be served over HTTP - browsers will not load ES modules from a `file://` URL.

```sh
git clone https://github.com/iceyxsm/flowers-for-ya.git
cd flowers-for-ya
python3 -m http.server 5175
```

Then open [http://localhost:5175/](http://localhost:5175/) in a browser.

Any other static server works just as well, for example:

```sh
npx serve .
```

A WebGL-capable browser is required. On machines without hardware acceleration (some virtual
machines and remote desktops) the browser falls back to software rendering, which works but
runs slowly with a full garden.

Shared garden links only work for other people once the site itself is public: on
`localhost` or `127.0.0.1` the link is private to that machine. Host this repository as a
static site (for example on GitHub Pages or any static host) and a shared link then opens the
same garden anywhere. The garden is rebuilt for the width of the window it is opened in, so a
phone plants fewer, wider flowers than a desktop, around the same sign.

## A note on weight

All of the detail is points, and the flowers are heavy:

- the Madonna Lily alone is about 262,000 points (12 MB of vertex data);
- a garden of ten picks plants 35 flowers in a 1440x900 window, about 845,000 points and
  37 MB of vertex data, drawn in one call;
- a garden made only of the heaviest flower plants fewer, larger blooms so the point count
  stays in the same range.

The garden is cached per selection, message and window shape, so the first planting of a pick
set takes a few seconds and replanting the same garden is instant.

## Layout

```
index.html        the page and its interface
styles.css        the interface, the overlaid captions and the signboard
src/app.js        browsing, the index, picking and planting
src/engine.js     the WebGL renderer, shader and camera framing
src/flowers.js    the geometry of the one hundred flowers
src/garden.js     the field: rows, depth and the glade around the sign
screenshots/      the garden animation and the video
```

The garden animation is also available as a video: [screenshots/garden.mp4](screenshots/garden.mp4).
