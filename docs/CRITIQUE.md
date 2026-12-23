# Critique

Each round: fresh frames, one named flaw, one change, one check.

| Round | Flaw and place                                              | Change                                                                                                          | Check                                            |
| ----- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1     | Room colour turned olive on the wafer and barrel            | Shifted room light to amber, kept neutral reflections for silicon and glass                                     | Frames of all six scales, no green cast          |
| 2     | Between 10⁻⁶ and 10⁻⁹ the frame was a flat orange field     | Wall relief from the same roughness function as the atoms, lattice fringes, a crust of atoms that arrives early | Eight frames across the gap, structure in each   |
| 2     | The die floated above its socket in the kit                 | Kept the exporter's parent transform                                                                            | Close frame of the socket                        |
| 3     | Mesh was one material, everything yellow                    | Silicon grey-blue, oxide with thin-film colour, gold heaters                                                    | Mesh at full size                                |
| 3     | Blurred edges showed grain                                  | Second smoothing pass whose width follows the blur                                                              | Edge of the chip at 10⁻²                         |
| 3     | Light read as a dashed line                                 | Continuous beam, phase only swells its brightness                                                               | Mesh at full size                                |
| 4     | Words unreadable over the strips                            | Yellow plates, labels above their own waveguide                                                                 | axe in both languages, frames at eight sizes     |
| 5     | Waveguide sat in a small circle, the number hung in a void  | Eyepiece 40% larger, number crosses its rim and changes colour inside                                           | Frames at 1440, 1200 and 390 px                  |
| 5     | Kit and form showed the same view of the board              | Camera goes round to the fibres; they light as the form fills                                                   | Form frame with three lines filled               |
| 6     | Phone mesh ran downwards, away from the thumb               | Turned the camera, sliders moved to a plate at the bottom                                                       | Frames at 390, 360 and 320 px                    |
| 6     | At 1200 × 550 the number was cut and output rows overlapped | A low-window staging                                                                                            | Frame at 1200 × 550                              |
| 7     | A click on "Request" from the wafer stopped at the chip     | The address was rewritten in flight; the handler now reads where the visitor was going                          | Test "from the first screen to a request"        |
| 7     | Slider labels named the readout, not the slider             | The readout is plain text now                                                                                   | Tests find both inputs by label                  |
| 7     | Minified buttons lost their weight                          | Width moved to a variable, out of the `font` shorthand                                                          | Built frames, no text under 12 px in WebKit      |
| 8     | Render targets came to about 370 MB by calculation          | Kit and eyepiece share one target, pixel cap, light released                                                    | Table in MOTION.md, same frames before and after |

## Independent review 1

A second pair of eyes went through the built site without knowing how it was made: six serious findings, fifteen small ones.

| Finding                                                             | Change                                                                                                            | Check                                                |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| After sending, the answer stayed above the window, under the header | The page moves to the answer as it takes focus                                                                    | Test: heading fully in view, nothing painted over it |
| Header was transparent and text ran under the logo                  | Solid yellow, always                                                                                              | Frames of the form and of both dark transitions      |
| 844 × 390 was broken                                                | Its own staging for all six scales, the form and the menu                                                         | Frames, 844 × 390 in the size tests                  |
| "The product" said nothing to a newcomer                            | The lead says a table of numbers is multiplied by two inputs, and the table is on the screen, row by row          | Test: shown terms × inputs give the shown result     |
| On a phone the bright strip arrived under somebody else's plate     | Columns are headed y₁ to y₄ and a line joins each to its strip; the camera looks along the strips, so they spread | Frames at 390 and 360 px                             |
| 64 separate lasers have no common phase                             | One laser, a tree that splits it six times, 64 modulators. In the 3D scene, the texts and the photographs         | Close frame of the chip, both languages              |
| "Light never leaves the strip"                                      | The strip guides the light; the caption mentions the field outside                                                | Read again in both languages                         |
| "Almost the whole field"                                            | The die takes the full 26 mm width of a 26 × 33 mm field                                                          | Arithmetic                                           |
| 0.3 pJ was never turned into watts                                  | The paper now says about 6 W for the chip and about 1 mW per heater, as part of the target                        | 0.3 pJ × 4096 × 5 GHz = 6.1 W; 6.1 W / 4096 = 1.5 mW |
| Eight fibres beside 64 channels                                     | They are test leads, and the page says so                                                                         | Read again                                           |
| The number was cut by the window and by the rim                     | Smaller, clear of both; the two-colour trick is gone                                                              | Frames at 1440, 1280, 1200 and 768 px                |
| Half of the waveguide view was empty                                | The strip is drawn 1.7 times larger                                                                               | Frames                                               |
| Output plates merged                                                | One line each, column names once                                                                                  | Test: no two plates overlap at nine sizes            |
| Words hung half-transparent over the dark                           | They leave before the barrel moves                                                                                | Eight frames across each gap                         |
| Same frame for more than a screen of scrolling                      | Mesh 320 to 270, crystal 330 to 260 hundredths of a window                                                        | Same frames                                          |
| Phones lacked the note on false colour                              | A short one stands under the mesh. Phones lower than 700 px keep the space for the mesh; the working paper has it | Frames at 390 and 360 px                             |
| "An engineer replies" in a demo                                     | It says nothing was sent and nobody will reply                                                                    | Read again                                           |

Not changed:

- Lower half of the waveguide view stays quiet. It is glass and the silicon under it, and the strip needs something dark to shine against.
- Jagged edges on the fibres of the kit were real. See the next section.

Still weak: the die on the kit looks brown from some lamp angles; between 10⁻⁷ and 10⁻⁸ the picture is quieter than its neighbours; on phones the mesh shows fewer interferometers than on a computer.

## Against the real thing

Close frames at twice the density of the screen, compared with photographs of real parts by eye.

| Object    | What gave it away                                                         | Change                                                                                                                     |
| --------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| All edges | Staircases on fibres, strips and dies                                     | Samples are averaged in compressed light, a resting frame adds four shifted pictures, the kit is drawn at screen density   |
| Wafer     | The rim was cut in the shader, square and rough                           | The outline is geometry with a notch, the last 1.5 mm rolls over, the last 2.4 mm carries no print                         |
| Grips     | Plain pegs                                                                | Turned heads with a waist and a chamfer                                                                                    |
| Barrel    | Flat black ring with a dashed edge                                        | Polished chamfer, turned face with two opposed highlights, a greased groove, 168 knurled teeth lit one by one              |
| Die       | Driver dies were brown boxes                                              | Ground silicon with arcs from the wheel and a laser mark; etched metal has leaning walls                                   |
| Mesh      | Bends were short and looked like corners                                  | Bends take 43% more of each cell                                                                                           |
| Waveguide | A glowing plank in a void, with wood grain on its end                     | It stands on the lower glass, lights it and shades it; the end is a clean cut, the grain is upright and only on the walls  |
| Crystal   | Hard dark holes behind the atoms                                          | The layer behind goes out of focus before the atoms arrive                                                                 |
| Kit       | Bright bare traces, black dots for screw sockets, nothing held parts down | Traces lie under the mask with gold only at the vias, sockets are holes, solder climbs every lead, chips carry laser marks |

Small things to find: an ink dot on one failed die, a line of text in a spare corner of the mesh, one foreign atom, a warning on the board of the kit.

## One line from every chair

| Chair                   | Verdict                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Creative and art        | Sent back: coated-lens reflections looked like decoration. They are gone. Accepted: one eyepiece, one yellow room                |
| Motion                  | Accepted: intro, menu and language each belong to the instrument, a focus knob, a scale ring and a photomask                     |
| WebGL and shaders       | Sent back: staircases on bright metal. Accepted after resolving in compressed light                                              |
| Models and photography  | Sent back: the strip looked like wood. Accepted with a floor under it                                                            |
| Interface and type      | Accepted: numbers on the barrel are redrawn at their true size whenever it stops                                                 |
| Product                 | Accepted: what it is in the heading, what to do in the corner of every screen                                                    |
| Perception              | Accepted: one thought a screen; the intro ends at the first touch                                                                |
| Words                   | Sent back: "an engineer, not a sales team" is a stock line. The engineer who builds the boards writes back                       |
| Sound                   | Accepted: off until asked for, one click when focus locks and one for every field of the mask                                    |
| Front end and speed     | Sent back: the crystal was worked out on the main thread in 153 ms. It is computed in a worker now                               |
| Accessibility and tests | Accepted: the language switch keeps focus and says so aloud, the menu holds focus and gives it back. Real screen readers not run |
