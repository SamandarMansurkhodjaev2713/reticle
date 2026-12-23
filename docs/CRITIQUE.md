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
- Suspected jagged edges on the fibres of the kit. The memory budget allows two samples per pixel there. The review marked it as unverified.

Still weak: the die on the kit looks brown from some lamp angles; between 10⁻⁷ and 10⁻⁸ the picture is quieter than its neighbours; on phones the mesh shows fewer interferometers than on a computer.
