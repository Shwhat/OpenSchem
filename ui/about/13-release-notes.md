# Release notes

## Bookcases and freestanding cabinets

- New page has Bookcase and Freestanding cabinet: enter the width, height and depth, and choose open shelves, open shelves over doors, doors, a drawer over doors, or drawers.
- Wide pieces are divided into sections. Each section has its own width, layout and shelves, and the line between two sections can be dragged.
- Choose a toe kick, a flush base, legs or no base, and a top between or over the sides.
- Build plans, cut list, sheet cutting layouts and materials, also for several of the same piece.
- The ribbon has new cabinet buttons. A customized ribbon is reset once so they appear.

## Cabinets

- Cabinet pages for base and wall cabinets: enter a wall length and depth, or start from a wall on a floor plan or a framed wall, and the wall is filled with cabinets.
- Every size can be changed: type a width, depth or height, or drag the line between two cabinets. The other cabinets share the rest of the wall.
- Drawers, doors, sink cabinets, open shelves and spaces for appliances, with a face frame or frameless and with slab or shaker doors.
- Build plans for each cabinet with numbered pieces, front and side views and building steps.
- Cut list, sheet cutting layouts, and a materials list with sheets, boards, hinges, slides and screws. Excel export.
- The ribbon has new cabinet buttons. A customized ribbon is reset once so they appear.

## Release notes for every update

- Every update has its own section here, up to the version you are using.

## 1.24.0 (2026-12-27): A version for every update

- Every update has its own version number, also as a tag of the published image.
- Updates keep a customized ribbon. It is reset only when the default ribbon has changed, so new buttons appear.

## 1.23.1 (2026-12-09): Trace form synchronization fix

- Fixed: background trace synchronization resets unfinished forms every 15 seconds. Form entries, focus, text selection, expanded sections and scroll position remain in place during synchronization.

## 1.23.0 (2026-12-08): Residential circuit tracing

- Record residential panels, circuits, rooms, devices, explicit feeds, verification, shared boxes and device images.
- Generate editable native schematic pages with continuation pages and visible unresolved wiring states.
- Link trace records to floor plans and existing load, panel schedule, BOM and voltage-drop workflows.
- Record observed device loads; panel schedules and voltage-drop checks show missing measurements as unknown.
- Preserve queued trace edits through failed syncs and session reauthentication; resolve same-field and delete/edit conflicts explicitly.
- Reject invalid topology during synchronization and show the last valid graph beside the rejected relationship.
- Validate both positions of a two-pole breaker and keep device reordering separate from feed relationships.
- Queue trace edits and image attachments offline, synchronize by project, and review same-field conflicts.
- Add the Trace status report with CSV export and fictional IEC and NFPA demos.
- Open project-check findings at their source record, including shared-box findings at a linked device.

## 1.22.0 (2026-11-17): About guide

- About OpenSchem guide in the Help menu and the account menu: overview, capabilities, a page per area, technical details and these release notes. It works without a network connection.

## 1.21.0 (2026-11-17): Decks

- Decks attached with a ledger, freestanding or at ground level, with L-shapes and levels joined by steps.
- Joists, beams, posts and footings suggested from the AWC DCA 6 tables for southern pine, Douglas fir-larch, hem-fir and spruce-pine-fir, with warnings for sizes over the tables.
- Decks from New page, from a room or a house wall on a floor plan, or from a building wall. Linked decks follow their room or wall.
- Low decks hang the joists from flush beams and set the beams on piers.
- Decking in 5/4x6, 2x6 or composite, laid square, diagonal, with a picture frame border or a breaker board, with joints over joists.
- Stairs, steps between levels, landings, handrails and guards with balusters.
- Footing and post plan, framing plan, decking plan, elevations and stair detail pages; building views, lumber list, cut list, cutting plan and hardware list.

## 1.20.0 (2026-11-17): Tile layouts

- Tile layout pages for floors and walls from a floor plan room, a floor plan wall side, a framing wall or a typed outline, kept linked to the source.
- Doors, windows and cabinet or fixture blocks are left out; walls take a height range; areas can be added or cut out.
- Straight grid, running bond, herringbone, basketweave, hexagon and versailles patterns.
- Start point, balanced cuts and smallest cut, with thin cuts shown in red and chalk lines dimensioned from the walls.
- Tile cut list and tile order report pages, and Excel export.

## 1.19.0 (2026-11-17): Splicing

- Plates, rim joists, ridge boards and skids longer than the longest board are spliced over a stud, joist or rafter.
- Rafter ties are lapped at the middle or butted with a scab.
- Splice marks on the drawings and "part 1 of 2" in the cut list.
- New building no longer refuses a building with a lumber problem.

## 1.18.1 (2026-11-16): Building views fix

- Fixed: shell walls in the building views showed steps and seams, and doors and windows did not line up in their openings.

## 1.18.0 (2026-11-16): Building views

- Building views report with framing, finished shell and exploded framing, seen from the four corners.
- The 3D window switches between Shell, Framing and Exploded for buildings.

## 1.17.0 (2026-11-16): Framing

- Framing pages for small buildings and single framed walls, from New page or from a room on a floor plan.
- Doors and windows dragged along the wall or typed in Properties.
- Floors on skids, gable and single-slope roofs, sheathing and roof panels.
- Lumber list, cut list, cutting plan and Excel export, in North American or metric lumber.
- Make floor plan from a building, and a 3D view.

## 1.16.0 (2026-10-30): Floor plan drawing

- Fixed: the rectangle tool did not place a rectangle when ortho was on. Ortho is now off by default.
- Press, drag and release as well as click and click on every draw tool.
- Rectangles and polygons stay true shapes with their sizes in Properties.
- Dynamic input beside the cursor (F12).

## 1.15.0 (2026-10-29): Standards and pneumatics

- Fixed: a selected floor plan dimension was selected by clicking anywhere inside it.
- IEC 60617 and NFPA 79 symbol libraries, single-line symbols, and conversion between standards.
- Part numbers made of the manufacturer code and order number, and a shared manufacturer list.
- Single-line and pneumatic pages, an ISO 1219 pneumatic library, tubes and the tubing list.

## 1.14.0 (2026-10-28): Server version

- OpenSchem runs as a server in Docker for amd64 and arm64.
- Accounts, projects on the server, sharing, one editor at a time, per-user preferences, autosave and shared libraries.

## 1.13.0 (2026-10-28): Dialogs, panels and custom reports

- Dialogs are ready for typing and Enter confirms.
- Panel docking improvements, an open to-dos filter and a New page split button.
- Circuit legend object, symbol editor that works like a page, driving dimensions, report settings and order, and custom reports.

## 1.12.1 (2026-10-28): Ribbon reset

- A new version resets the saved ribbon so new buttons appear.
- Align to grid on floor plans covers walls, doors, windows, shapes, free dimensions and blocks.

## 1.12.0 (2026-10-28): Floor plan drafting

- Units and drawing scale, object snaps, ortho and polar, typed input, command line, dockable panels and workspaces.
- Draw and edit tools, walls, doors, windows, rooms from walls and view sheets.
- Dimensions, dimension styles, leaders, hatches and blocks with attributes.
- DXF import and export, SVG and PNG export.

## 1.9.0 (2026-10-27): Navigator, parts and panel layouts

- Page navigator with thumbnails, zoom window, display and user layers.
- Parts database with costs, load calculation, voltage drop and breaker labels.
- Page graphics, black boxes, device boxes, PLC cards, Excel import and export, find and replace, terminal strip editor, panel layouts and paper sizes.

## 1.4.0 (2026-10-27): File format versions

- Project files record their format and program version.

## 1.3.1 (2026-10-27): First release

- Schematics with structured device tagging and cross-references, residential symbols, floor plans, reports, macros, symbol editor, PDF export, to-do list, tabbed ribbon and dark theme.
