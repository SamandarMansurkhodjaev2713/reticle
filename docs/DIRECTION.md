# Direction

**Feeling.** You lean into an eyepiece and the floor drops away: a plate, a chip, a wire, an atom.

**Law.** Everything is a picture through one lens. It has a scale, a focus and a lamp. A section never slides or fades up: the scale changes and focus follows. Yellow is the light of the room and the paper of the page. Colour inside the eyepiece belongs to matter: grey-blue silicon, interference in the oxide, gold heaters. Nothing glows unless a formula in the code made it bright.

**Main scene.** At 10⁻⁴ m the eyepiece opens to the whole window, once. Two inputs sit on their own waveguides. Drag them and a complex wave runs through six interferometers. At the end of every strip stands its row of the table, 0.93a + 0.12b, and two results: what the light gave, and what ordinary arithmetic gives. Cancel output 1 and watch one strip go dark.

## Storyboard, computer

1. The barrel is in place before the scene loads. Crosshair hunts, focus overshoots, settles on the wafer.
2. 10⁻¹. Wafer to the right, heading large on the left. The pointer is the lamp.
3. Dive. The wafer's printed fields grow; one of them turns out to have thickness.
4. 10⁻². Eyepiece on the left, three labels stand on the chip.
5. The barrel runs out past the window edges.
6. 10⁻⁴. The mesh, full window. The main scene.
7. The barrel closes. The camera drops beside a sawn edge.
8. 10⁻⁶. The end of a waveguide. 0.3 pJ stands beside it on the paper.
9. 10⁻⁷ to 10⁻⁸. The wall fills the frame and its roughness appears, then the first lattice fringes.
10. 10⁻⁹. A horizon of black metal, atoms below it, the heading small and exact.
11. Straight back out through every scale. The eyepiece shrinks until it frames the chip in its socket.
12. The kit on the page, turned by hand. Beside the form the camera comes round to the fibre ends: every line in order lights two of them.

## Storyboard, phone

One screen, one thought. The eyepiece is almost as wide as the glass.

1. Wafer on top, words below. The finger is the lamp; tilting is a separate button, because it needs permission.
2. Words on top, chip below.
3. The mesh stands upright: light climbs from the sliders under the thumb to the table at the top, and a thin line joins each column to its own strip.
4. Waveguide, then the number across the full width.
5. Atoms fill the lower half.
6. The kit, turned with one finger. It leaves with the scroll.
7. The form, alone.

Two fingers zoom the dive. One finger always scrolls the page.

## Decisions

| Choice                                         | Why                                                                                                |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The kit carries the same 64 × 64 chip          | One product. The page shows a 4 × 4 corner of its mesh, because four numbers can be checked by eye |
| Strips drawn wider, wave about 70 times longer | At true size a 450 nm strip in a 400 µm field is one pixel. The page says so next to the picture   |
| One laser, split into 64 channels              | Channels have to interfere, so they need a common phase. Separate lasers would drift apart         |
| The header is solid paper                      | The form and the eyepiece both pass under it                                                       |
| Yellow plates under words on the mesh          | Text over moving light failed contrast. Plates belong to the page, not to the scene                |
| The dive ends on the roughest spot of the wall | The sentence there is about walls                                                                  |
| One drawing of the die for three scales        | The chip on the wafer, under the lens and in the socket is the same object, down to its lettering  |
| One line of text between two scales            | The barrel is crossing the page; the line gives the eye something to compare the scale with        |
| WebGL 2                                        | Nothing in the scene needs more, and every target browser has it                                   |
| Upright layout for portrait tablets            | The wide staging left the numbers overlapping at 768 px                                            |

## Models

Wafer, chip, mesh, waveguide and crystal are built in code from their real dimensions. The kit is modelled and lit in Blender by `art/kit.py`: a 260 × 180 mm bevelled case, a 1.6 mm board, a socketed package, eight fibre patch leads and a soft lamp overhead; the lamp's light is baked. Copper, solder mask, gold and silkscreen of the board, and the metal and oxide of the die, are drawn by `art/print.mjs`; the parts stand where `art/board.json` puts them, in the drawing and in Blender alike.
