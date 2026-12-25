# Reticle

![The mesh at 10⁻⁴ m: two inputs, light in six interferometers, four outputs](docs/media/cover.jpg)

A site for a photonic processor, told as one continuous zoom: a 300 mm wafer, a chip, its interferometer mesh, a waveguide, the silicon lattice, and back out to a dev kit on the page. English and Russian.

Reticle is a demo company. The physics is computed in the browser. The energy and speed figures are design targets for a chip that does not exist, and the site says so beside them.

## Run

Node 22 or newer.

```sh
npm ci
npm run dev      # http://localhost:5109
npm run build && npm run preview   # http://localhost:5209
npm run check    # types, lint, format, build, tests
```

Playwright needs its browsers once: `npx playwright install chromium webkit`.

## What to try

- Drag the inputs at 10⁻⁴, then cancel output 1.
- Move the pointer over the wafer: it is the lamp.
- Keys `+` and `−` step through the scales, `1` to `6` jump. On a phone, pinch the eyepiece.
- Fill the form and watch the fibres.

## How it works

| Where         | What                                                            |
| ------------- | --------------------------------------------------------------- |
| `src/content` | All words, one file per language                                |
| `src/pages`   | HTML for every page, written at build time                      |
| `src/state`   | Scroll to scale, screen layouts, the optics                     |
| `src/gl`      | Renderer, camera, focus, one file per scale in `levels`         |
| `src/ui`      | Page behaviour: the dive, menu, form, sound                     |
| `art`         | Scripts that draw the die and the board, model and bake the kit |

`src/state/optics.ts` solves the mesh twice. `propagate` carries a complex wave through couplers and phase shifters; `multiply` uses the matrix. The page shows both.

Three.js arrives after the first paint as its own chunk. Without WebGL 2 the page becomes plain sections with photographs of the same scenes. Without JavaScript all text is still there.

More: [direction](docs/DIRECTION.md), [motion and video memory](docs/MOTION.md), [critique](docs/CRITIQUE.md), [credits](CREDITS.md).

## Measured

25 December 2026, the published site, headed Chromium on an Apple silicon Mac with a 120 Hz screen. The phone column is the same Mac with a 390 × 844 screen and the processor slowed four times. No real phone was tested. Sizes are of the current build, times of the release before it.

|                                   | Computer     | Phone, simulated |
| --------------------------------- | ------------ | ---------------- |
| Start script, gzip                | 50 KB        | 50 KB            |
| 3D chunk, gzip                    | 201 KB       | 201 KB           |
| Scroll, 95% of frames under       | 9.3 ms       | 10.2 ms          |
| Scroll, slowest frame             | 25.7 ms      | 18.3 ms          |
| Menu, slowest frame               | 9.3 ms       | 49.8 ms          |
| Change of language, slowest frame | 25 ms        | 107 ms           |
| Opening, 95% of frames under      | 9 ms         | 10.1 ms          |
| Opening, slowest frame            | 291 ms, once | 478 ms, once     |

The cause of the one slow frame in the opening was not traced.

## Checked

50 tests run in Chromium, WebKit and an emulated iPhone 13. Those that need a graphics card are skipped on GitHub and run on a Mac, the keyboard tests are skipped on the phone, and the size sweep runs on the computer only. Pinch, one-finger scroll and turning the kit were tried with simulated touches. Not checked: real phones, tilt control, screen readers by ear, Firefox.

![Eight computer screens](docs/media/desktop.jpg)
![Eight phone screens](docs/media/phone.jpg)
