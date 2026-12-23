# Motion

**One axis.** Scroll moves a number `u` from 0 to 5. `u` gives the scale `z`, and the view is always 4 × 10ᶻ m wide. The camera stands at 8 × 10ᶻ m from its target, so perspective never changes with depth.

**Constant speed in decades.** Between stations `z` is linear in scroll with parabolic ramps over 18% at each end (`glide`). Ten times closer costs the same scroll everywhere.

**Travel by click.** 0.6 s per decade, at least 1.1 s, at most 3.4 s, `sine.inOut`.

**Hand and inertia.** Everything that follows a hand approaches it exponentially, so frame rate does not matter: `x += (goal − x)(1 − e^(−dt/τ))`.

| What                            | τ      |
| ------------------------------- | ------ |
| Scale follows scroll            | 0.09 s |
| Lamp follows pointer            | 0.16 s |
| Fibres light up                 | 0.25 s |
| Kit keeps turning after release | 0.35 s |

**Focus.** Every pixel stores a signed circle of confusion, `aperture × (depth − focus) / depth`. On the way down focus leads the camera by up to 3.5% of the distance, so the next layer sharpens first. Words blur up to 16 px (9 px on a phone) between 0.27 and 0.42 of the way to the next station.

**Intro, 2.2 s, once a visit.** One search for focus. The shutter closes and the lamp warms up over a single die (0.5 s). The head pulls back 0.6 of a decade to the whole wafer (1.45 s). Focus starts 1.7 beyond, runs past sharp to −0.75, returns to 0.26 and settles at 1.65 s, where the exposure fires and decays in half a second. The heading goes through the same lens. The last frame of the intro is the first frame of the page. Coming back within a visit: 0.42 s of focusing. Any key, touch or wheel jumps to the last frame, without the flash.

**Menu, 0.72 s to open, 0.46 s to close.** The barrel grows out of the eyepiece, its scale spreads, and every name comes into focus as its mark swings into place. All of it is a function of one number, so Escape half way turns that number round and nothing jumps. Pointing at a section slides the index to its mark and shows that section in the glass.

**Language, 0.82 s.** A photomask crosses the window in four fields, each scanned the other way, and exposes the page in the other language behind a slot of light. The page is not loaded again: scene, scroll and form stay. A browser without view transitions swaps the text under the same mask at once.

**Button.** Corner marks close in 180 ms. A press exposes it for 80 ms, one step, no fade.

**Light in the mesh.** The wave moves along the strips continuously; phase is a soft swell in brightness, never a gap. It runs at 30 frames a second when nothing else moves.

**Rest.** A resting picture is drawn four times with shifts smaller than a pixel and averaged, so edges are smoother than the target could hold; the kit is also drawn in tiles at the full density of the screen. One frame loop. It stops when scroll, pointer and light are still, and whenever the tab is hidden.

**Reduced motion.** Same order, no flight: a 160 ms dissolve from station to station. The wave stands still.

## Video memory

Every pixel of the shared render target costs 44 bytes: 16 for two half-float samples, 8 for their depth, 8 for the resolved picture, 4 for its depth, 8 for the focus pass. Calculated, not read from the driver.

|                  | Computer, 1440 × 900 at 2× | Phone, 390 × 844 at 3× |
| ---------------- | -------------------------- | ---------------------- |
| Render targets   | 2.10 Mpx, 92 MB            | 1.01 Mpx, 44 MB        |
| Baked light      | 2048², 17 MB               | 1024², 4 MB            |
| Contact shadow   | 768², 2 MB                 | 2 MB                   |
| Room reflections | 6 MB                       | 6 MB                   |
| **Total**        | **118 MB**                 | **57 MB**              |

The canvas adds 4 bytes a pixel for every buffer the browser keeps: up to 4.2 Mpx on a computer, 2 Mpx on a phone.

**Following the machine.** Moving frames may use a smaller part of the same target. When frames average above 19.5 ms, that part shrinks by 16%, at most once in two seconds, sliding; nothing is allocated or compiled. Resting frames always use all of it.

**No first-time costs in a frame.** Every scale is compiled in the driver's threads and drawn once into a 4 × 4 corner while the page is idle, before the visitor can reach it.
