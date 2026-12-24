# Motion

**One axis.** Scroll, or the ring under the hand, moves a number `u` from 0 to 4, wafer to atoms. `u` gives the scale `z`, and the view is always 4 × 10ᶻ m wide. The camera stands at 8 × 10ᶻ m from its target, so perspective never changes with depth.

**Constant speed in decades.** Between stations `z` is linear in scroll with parabolic ramps over 18% at each end (`glide`). Ten times closer costs the same scroll everywhere.

**Travel by click.** 0.6 s per decade, at least 1.1 s, at most 3.4 s, `sine.inOut`.

**The ring.** One power of ten is 21° of the barrel, and it turns under the hand one to one. A flick keeps going for 0.22 s of its speed and settles on a scale if it stops within 0.42 of a decade from one. It moves the scroll, so there is still one position on the page.

**The way out, 2.1 s.** Past the atoms the scroll or the hand only winds the ring: the picture gives 0.17 of a decade and the words say so. Then the ring slips and `u` runs from 4 to 5 by the clock. Speed in decades is constant after 0.3 s, five and a half a second, and falls to nothing over the last 0.9 s, while the board comes into the frame. The camera keeps its bearing within 50° instead of walking its path back. The shutter stays open for 1/120 s, so at this speed the picture draws streaks towards the axis. They are drawn in the focus pass, on a picture 30% smaller, in place of depth of field; in the slower dive a streak takes one sample for every two pixels of its length, twelve at most.

**The way back in, 1.2 s, or 0.8 s on the way further up.** The glass does not open. It is put on the board, the board outside it fades, and the dive happens inside the ring. The same number counts down.

**Light let in, 1.15 s.** A front runs from the laser to the detectors: dark ahead, lit behind, brightest at the edge. All 64 channels carry it past. The detectors answer for 0.45 s, on the mesh the four plates flash, and then the text says how long it took for real: 23 mm at a group index of 4.2 is 0.3 ns.

**Hand and inertia.** Everything that follows a hand approaches it exponentially, so frame rate does not matter: `x += (goal − x)(1 − e^(−dt/τ))`.

| What                            | τ      |
| ------------------------------- | ------ |
| Scale follows scroll            | 0.09 s |
| Lamp follows pointer            | 0.16 s |
| Fibres light up                 | 0.25 s |
| Kit keeps turning after release | 0.35 s |

**Focus.** Every pixel stores a signed circle of confusion, `aperture × (depth − focus) / depth`. On the way down focus leads the camera by up to 3.5% of the distance, so the next layer sharpens first.

**Words are there or they are not.** Scroll only decides which; the change takes a fixed time, 0.24 s to come into focus and 0.14 s to leave, so a page left standing anywhere is never half faded. Each text has a window along the scroll, read off the path of the barrel, in which its place is free, and one text starts only when the last one has gone. On the mesh words stand on plates, and plates are exposed by an edge that crosses them. On a flight from the menu only the place it goes to speaks.

**Between two scales one line is said.** It is written from left to right in the same 0.24 s, while the barrel crosses the page, and gives the eye something to compare the scale with.

**Intro, 2.2 s, once a visit.** One search for focus. The shutter closes and the lamp warms up over a single die (0.5 s). The head pulls back 0.6 of a decade to the whole wafer (1.45 s). Focus starts 1.7 beyond, runs past sharp to −0.75, returns to 0.26 and settles at 1.65 s, where the exposure fires and decays in half a second. The heading goes through the same lens. The last frame of the intro is the first frame of the page. Coming back within a visit: 0.42 s of focusing. Any key, touch or wheel jumps to the last frame, without the flash.

**Menu, 0.72 s to open, 0.46 s to close.** The barrel grows out of the eyepiece, its scale spreads, and every name comes into focus as its mark swings into place. All of it is a function of one number, so Escape half way turns that number round and nothing jumps. Pointing at a section slides the index to its mark and shows that section in the glass.

**Language, 0.82 s.** A photomask crosses the window in four fields, each scanned the other way, and exposes the page in the other language behind a slot of light. The page is not loaded again: scene, scroll and form stay. A browser without view transitions swaps the text under the same mask at once.

**Button.** Under the pointer the corner marks close and a slot of light crosses the button in 260 ms, leaving it exposed: black for yellow and yellow for black. It goes back in 140 ms. A press is the flash itself, white, in the frame of the touch. Waiting, the exposed field steps through four positions. A refusal makes the marks slip out of line and return, 300 ms. Links carry a fine line, and a heavy one is drawn along it. The scale button turns its ring by one click. Fingers do not hover, so on glass only the press answers.

**The place on the page belongs to the hand.** Code moves the scroll in four cases only: a flight the visitor asked for from the menu, a link or a digit; the ring while it is held, and its last click into a detent; a jump to a named scale; and putting the page back after its size has changed. Any wheel, touch or key ends a flight in the same frame, where it is. The place is kept as a number without pixels in it (`spotAt`), so a resize, a reload, Back and the other language return to it.

**The meter.** Sound has a button in the header with four bars on it, as high as the light on the four outputs. Off, they are empty frames. Pressed, light fills them one after another, 280 ms each, 50 ms apart.

**Light in the mesh.** The wave moves along the strips continuously; phase is a soft swell in brightness, never a gap. It runs at 30 frames a second when nothing else moves.

**Rest.** A resting picture is drawn four times with shifts smaller than a pixel and averaged, so edges are smoother than the target could hold; the kit is also drawn in tiles at the full density of the screen. One frame loop. It stops when scroll, pointer and light are still, and whenever the tab is hidden.

**Reduced motion.** Same order, no flight: a 160 ms dissolve from station to station. The wave stands still.

## Sound

Everything is made in the page from noise and sines: no files, nothing to load. It is silent until the button is pressed, remembers the choice, fades in 0.1 s when the tab is hidden, and a soft roof at −9.1 dB stands over all of it.

| Scale     | Room                                                         |
| --------- | ------------------------------------------------------------ |
| Wafer     | Filtered air falling from the whole ceiling, a low fan       |
| Chip      | Duller air, a servo holding the stage                        |
| Mesh      | A small chamber; the four outputs sing, a dark one is absent |
| Waveguide | Only the vacuum pump                                         |
| Atoms     | Nothing. Vacuum carries no sound                             |
| Kit       | An ordinary room                                             |

A station clicks in like the turret of a microscope: a slide, a detent, a small rebound. Each power of ten in between is one notch. The menu runs notches past, slower as it opens and faster as it closes. The language is four scans of a stage, from side to side. A sent request is all four notes one after another, a refused one is two notes too close together. Pitch, level and spacing vary by a few per cent every time.

## Video memory

Every pixel of the shared render target costs 44 bytes: 16 for two half-float samples, 8 for their depth, 8 for the resolved picture, 4 for its depth, 8 for the focus pass. Calculated, not read from the driver.

|                      | Computer, 1440 × 900 at 2×      | Phone, 390 × 844 at 3× |
| -------------------- | ------------------------------- | ---------------------- |
| Render targets       | 2.10 Mpx, 92 MB                 | 1.01 Mpx, 44 MB        |
| Baked light          | 1536², 9 MB                     | 1024², 4 MB            |
| Contact shadow       | 1152², 1 MB                     | 768², 1 MB             |
| Drawing of a die     | 1664 × 1280, two channels, 6 MB | 2 MB                   |
| Drawing of the board | 2560 wide, two channels, 12 MB  | 3 MB                   |
| **Total**            | **120 MB**                      | **54 MB**              |

The canvas adds 4 bytes a pixel for every buffer the browser keeps: up to 4.2 Mpx on a computer, 2 Mpx on a phone.

**Following the machine.** Moving frames may use a smaller part of the same target. When frames average above 19.5 ms, that part shrinks by 16%, at most once in two seconds, sliding; nothing is allocated or compiled. Resting frames always use all of it.

**No first-time costs in a frame.** Every scale is compiled in the driver's threads and drawn once into a 4 × 4 corner while the page is idle, before the visitor can reach it.
