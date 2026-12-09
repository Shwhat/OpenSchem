# Home wiring

## Circuits and breakers

- In a home project the function is the circuit and the location is the room.
- Breakers have a slot, amps, poles, type and panel. The panel schedule lists them by slot.
- Devices placed on the floor plan take the room they are in.

## Loads and voltage drop

| Value | Worked out from |
|---|---|
| Circuit load | The devices on the circuit, with editable defaults per kind, and the LOAD attribute of blocks |
| Percent of rating | The load and the breaker amps. Over 80% is a project check warning. |
| Voltage drop | Wire size and run length |

## Floor plan wiring

- Circuit colors and switch legs are drawn automatically.
- A circuit legend is added from the Floor plan tab.
- Place on schematic opens the device's circuit page, or a page for its room.

## Residential circuit tracing

- Open **Home > Trace circuits** or press **Ctrl+Shift+T**.
- Record panels and circuits, then add devices with their room, optional details, verification state and feed source. A feed can be from a panel, an earlier device or explicitly unknown.
- Add conductor terminal mappings only when they are known. Feed certainty and the separate Verified or Not verified state are not inferred from one another.
- Devices can branch from the same upstream device. A shared-box record groups devices from different circuits without merging their circuit identities.
- Attach device images, link records to rooms and place generated native devices on floor plans. Images remain part of the project when saved or exported.
- Generate native schematic pages from the recorded order. Large circuits continue onto additional pages. The generator draws a conductor only when both terminals are explicitly mapped and valid; unknown or unavailable mappings remain flagged instead of being guessed.
- Choose append, regenerate or cancel when a circuit already has generated pages. Regeneration is scoped to that circuit; manual schematic content is not treated as generated trace content.
- Trace changes for server projects synchronize separately from the normal project edit lock. Pending changes and sync errors remain visible, and offline changes queue until the server confirms them.
- Use the Trace status report to review verification, feed, room, shared-box, image, placement, generation and GFCI-coverage state. Export the report as CSV.

## Breaker labels

- Breaker labels print as a panel directory in the two-column door layout, on a letter page or a 4 x 6 in label.
