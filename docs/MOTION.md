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

**Intro, 2.3 s, first visit only.** The crosshair overshoots by 12% of the radius and returns. Focus starts 1.5 beyond, passes to −0.7, comes back to 0.22, settles. Any touch ends it.

**Button.** Corner marks close in 180 ms. A press exposes it for 80 ms, one step, no fade.

**Light in the mesh.** The wave moves along the strips continuously; phase is a soft swell in brightness, never a gap. It runs at 30 frames a second when nothing else moves.

**Rest.** One frame loop. It stops when scroll, pointer and light are still, and whenever the tab is hidden.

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

The canvas itself adds 4 bytes a pixel for every buffer the browser keeps. Baked light leaves the card whenever the camera is not on its way to the kit. If frames stay above 24 ms, resolution drops by a fifth, then blur samples follow.
