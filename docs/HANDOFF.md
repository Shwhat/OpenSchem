# OpenSchem: handoff for a new chat

## The project

OpenSchem is my electrical schematic editor with structured device tagging (=Function +Location -Device). It covers both industrial controls and documenting my home's 120 V wiring. It is a server version (Go web server in Docker) on the `main` branch of one repository.

- Repository: https://github.com/Shwhat/OpenSchem (public; the old lowercase address still redirects). Clone it and work in it. All work goes on `main`.
- Interface: plain HTML and JavaScript in `ui/`. The load order is in `ui/manifest.txt`, and `files.js` must stay last.
- Tests: `npm test` runs every suite in `tests/suites/` in headless Chromium. `npm test -- name` runs one suite. Run focused tests for assigned changes; run all required checks at integration. Local builds are allowed for verification. A page error during a test fails it. The DXF tests read files in `tests/fixtures/` (made by `make_dxf.py` with ezdxf). In the cloud workspace Playwright is found at `/opt/npm-tools/node_modules/playwright` with browsers in `/opt/pw-browsers`; do not run `npx playwright install`. The full run takes about 25 minutes, so run it in the background.
- The build counts the last number of the version for every merge to `main` (`tools/version.py`); nobody types it. For changes users notice, add a new section at the top of the release notes as `## Short title`, without a number. Use one section per pull request, with `### Topic` headings inside it when it has several topics. Do not add to a section that is already on `main` or reword its title. The image build adds the number and date of each merge (`tools/release_notes.py`). For a bigger step, which Devon calls, set the next `MAJOR.MINOR.0` in `package.json`, `package-lock.json` and `APP_VERSION` in `ui/js/migrate.js`. Raise `RIBBON_LAYOUT` in `ui/js/ribbon.js` when the default ribbon changes, so the saved ribbon is reset and new buttons appear. Rule: https://github.com/Shwhat/Agents/blob/main/docs/automatic-versioning.md

### Server

- Go web server, standard library only: `main.go` (routes, pages, sign-in), `store.go` (data folder, accounts, sessions, projects, sharing, edit lock), `auth.go` (PBKDF2 hashing, sign-in rate limits), `web/login.html` (sign-in page). `ui/js/host.js` is the browser side: server calls, project list, sharing, account menu.
- Data files the interface may read and write are listed in `dataFiles` in `store.go` (prefs.json per user; library.json, parts.json, blocks.json, manufacturers.json shared). Add new ones there.
- Build and run: `docker compose up -d --build`, or `CGO_ENABLED=0 go build -o openschem .`. Multi-arch: `docker buildx build --platform linux/amd64,linux/arm64 ...`. Image is `FROM scratch`, runs as user 65532, data in `/data`.
- GitHub Actions (`.github/workflows/docker.yml`) publishes amd64 and arm64 images to `ghcr.io/shwhat/openschem:latest` on every push to `main` and on `v*` tags.
- Settings: `OPENSCHEM_SIGNUP` (on/off), `OPENSCHEM_SECURE_COOKIE` (auto/always/never), `OPENSCHEM_ADDR`, `OPENSCHEM_DATA`.
- Tests: `go test ./...` for the server, plus `tests/suites/91-server.mjs` which builds and starts the server and drives the browser (needs Go).
- The cloud workspace cannot pull from Docker Hub or gcr.io. To test an image there, cross-compile the binary and build a scratch image from it locally (start `dockerd` by hand in the background). Deliver image archives as `openschem-<version>-<arch>.tar.gz` (load with `docker load`).
- Pushing: the session's git proxy needs the repository attached first (add_repo with push access), or the push is refused with 403. Anonymous clones of the public repo work without attaching.

### Windows desktop version (retired)

Retired. Do not build or maintain it. The last Windows code is at commit 1f0de32 (1.13.0) in history.

### Code map for 1.15.0 additions

- `ui/js/standards.js`: IEC 60617 and NFPA 79 symbols, single-line symbols, `pair` links between standards, device letters per standard (`ip`/`np`, `prefix` is a getter on the project standard), `stdSym()`, `stdConversions()`, `applyStdConversions()`, `retagLetters()`, and the convert popup `stdCheck()`.
- `ui/js/pneumatic.js`: ISO 1219 symbols (`VALVES` table for directional valves, actuators as item properties), `PAGE_TYPES` (schematic, single-line, pneumatic), tubes (`w.tube` on a connection), tubing list (`tubeRows()`, report `tubes`).
- `ui/js/parts.js`: parts database with `MFR.OrderNumber` part numbers, manufacturer list (`MFRS`, `manufacturers.json`), `editPart()`, `editMfr()`, `mfrDlg()`, `importPartsCSV()` (async, asks Skip/Replace).
- Item roles: `main`, `aux`, `sl` (single-line or pneumatic view of a device: cross-referenced, counted once on the BOM), `mark` (pneumatic air supply and exhaust, no tag). Symbol flags: `std`, `pair`, `pneu`, `valve`, `coilNo`, `propsHTML`, `onChange`.
- Tests: `15-standards.mjs` and `16-pneumatic.mjs`; parts tests in `80-parts-loads.mjs`.

### Code map for 1.16.0 additions

- `ui/js/shapes.js`: shape types `rect` `{ c, w, h, rot, r | ch }` and `polygon` `{ c, n, r, rot, ic }` (`isParam()`). `asPline(s)` gives the same outline as a closed polyline with the shape's style and id; outline, path, snaps, curves (`curveOf` in `curves.js`), DXF export (`exportPrims` in `dxf.js`), trim and break all go through it. `rectAt()`/`rectLocal()` convert to and from the rectangle's own axes; `rectCorners()`, `rectFrom(a, b, r, ch)`, `polyVerts()`, `polyA0()`, `polyVR()`. Properties: rectangle Width, Height, Rotation, Corners, Corner radius or cut; polygon Sides, Radius, Radius to, Rotation; ellipse Rotation; arc Start and End angle.
- `ui/js/grips.js`: rectangle grips 0-3 corners, 4-7 side middles, 8 center (`rectGrip()`); polygon grips 0 center, then corners.
- `ui/js/edit.js`: offset keeps rectangles (without cut corners) and polygons; fillet and chamfer on one of their corners turn them into a polyline in place (same id); Explode turns them into closed polylines; `toPlineInPlace()`.
- `ui/js/draw.js`: tool flag `free(D)` (the next point sizes a shape, so `fpPoint` skips Ortho and Polar: rectangle corner, circle radius, ellipse other axis). `drawPress()` / `drawUp()`: a release more than 6 px from the press is the next point (press-drag-release on every draw tool).
- `ui/js/floor.js`: `fpPoint` = `fpPointRaw` plus `dynLock()` (locked dynamic input values steer the cursor); option `free`.
- `ui/js/dynin.js`: dynamic input. `DYN` state (typed text per field, locked values, active field, X,Y mode, options menu). `dynCtx()` decides the fields from `fpAwaiting()` (x y, dx dy, len ang, w h, dia, num, fac); `dynLive()` the cursor values; `dynKey()` is called first by the window keydown handler; `dynText()` turns the fields into the typed syntax the commands already read (`10'<90`, `4',2'`, `#x,y`, `@dx,dy`) and `dynSubmit()` sends it through `fpTyped()`. Options come from the `[A/B]` part of the prompt (`dynOptions()`, `dynOptWord()`). The box is `#dyn` (styles in `style.css`, class `ro` when off, `dk` on a dark sheet). `PREFS.dyn`, F12 (also from the command line), DYN in the status bar, ribbon Precision group. The old SVG `.rdout` readouts are gone.
- `ui/js/core.js`: `PREFS.ortho` now false by default, `PREFS.dyn` true.
- Tests: `49-dyn.mjs`.

### Code map for 1.17.0 additions (framing, formerly the separate OpenFrame planner)

- `ui/js/framing.js`: lumber catalogs (`LUMBER.na`, `LUMBER.metric`; `P.lumber` picks one, default by units), buildings in `P.buildings` (`newBuilding(mode)`, mode `building` or `wall`; lengths in real mm; lumber sizes stored as catalog indexes), openings (`newFrameOpening`), `syncFramePages(b)` (keeps a building's pages in step with its views), the framing engine `frameModel(b)` (cached in `FRAMECACHE`; walls, floor, roof, pieces, sheets and packed boards), `packBoards()` (fewest boards, tries each stock length as the preferred one), `convertBuildingsLumber()` when the catalog changes, `fmtCut()` for cut lengths.
- Walls are seen from outside. The front and back walls run the full width; the side walls fit between them (`len = depth - 2 x stud depth`). The right wall starts at the front, the back wall at the right, the left wall at the back (`toPlan`, `toLocal` on each wall definition). Cap plates lap at corners of equal height.
- `ui/js/framing-draw.js`: page kind `frame` (`pg.bld`, `pg.view`: plan, front, right, back, left, floor, roof, or wall for a single wall). `framingPageSVG()` draws in real mm at a standard scale (`FSCALES`) inside the title block; `FRAME_XF` keeps the placement per page for the mouse. Opening hit areas are `<g data-id>` groups with class `frop`.
- `ui/js/framing-ui.js`: ribbon icons and commands (contextual tab `framing` with `ctx: 'frame'`; contextual tabs without `ctx` are floor plan tabs), the field lists shared by the section dialogs and Properties (`frameFields`), `newBuildingDlg`, adding, deleting and dragging openings (`frdrag`), Properties (`renderFrameProps`, `framePropChange` with scopes `fb` and `fo`).
- `ui/js/framing-reports.js`: report kinds `lumber`, `cutlist`, `cutplan` per building (`pg.bld`), and `frameExportXlsx()`.
- `ui/js/framing-floor.js`: `frameFromRoom()` (rectangular room and the doors and windows on its edges), `frameToFloor()` (a level with 4 walls, the openings and a room), `view3D()` (dialog with a canvas; `levelScene`, `buildingScene`, `draw3D` with painter's sorting and lowered walls on the camera side).
- Hooks in existing files: page sorting and names (`core.js`), `pageSVG0` (`render.js`), page tree section `frm` and report kinds (`navigator.js`, `custom-reports.js`: `SECTION_DEFS`, `REPORT_DEFS`, `orderedPages`), canvas mouse handlers, delete, duplicate and delete page, Properties, the ribbon context logic in `renderToolbar`, menus and `ACTIONS`, the project check (`frameErrors`), Project properties (Lumber for framing).
- Tests: `51-framing.mjs`; demo coverage in `05-demo.mjs` (garden shed, wood store with a single-slope panel roof, framed partition wall).

### Code map for 1.18.0 additions (building views)

- `ui/js/framing-render.js`: solids (`prismSolid`, `boxSolid`: faces in real mm, plan x and y, z up, z = 0 at the top of the deck), `frameSolids(M, kind)` for `framing`, `shell` and `exploded` (cached on the framing model as `M._solids`; walls placed by `wallPlacer`, exploded walls moved out by `ex` and the roof lifted by `lift`), parallel projection (`viewAxes`, `projectSolids` sorts solids back to front, roof surfaces marked `last` go on top, face direction by Newell's method), `bviewSVG` (one view in a sheet cell with wall names and dimensions), the report kind `bviews` (`buildBuildingViewReports`, one sheet per kind, `rp.view3`; single walls get framing and shell only; drawn by `buildingViewsSVG` from `pageSVG0`), and `drawSolidsCanvas` for the Framing and Exploded modes of the 3D window (`V3.mode`, `V3.M` in `framing-floor.js`).
- Member colors are in `MCOL` and match the elevation styles in `style.css`.
- Tests: the building views test in `51-framing.mjs`; demo coverage checks the `bviews` report.

### Code map for 1.19.0 additions (splicing)

- `ui/js/framing.js`: `splitRun(x0, x1, centers, maxLen, avoid, minGap, minPiece)` puts joints on supports (stud, joist or rafter centers), keeps pieces at least `minPiece` long where the supports allow, and keeps `minGap` from the joints below (cap plates 610 mm from the top plate). `b.splice` = `{ tie: 'lap' | 'scab' | 'none', len (lap or scab length), min (shortest piece) }` (`spliceDefaults()`, `spliceOf()`; filled in by `ensureProject`). Rafter ties longer than the longest board become two pieces (`R.tieSplice`), lapped at the middle or butted with a `Tie scab` piece. `partNotes()` writes "part 1 of 2, joint over a stud" notes. Splice marks are drawn with class `frsplice`.
- The New building dialog no longer refuses a building with a lumber problem; the problem shows on the page, in Properties and in the project check.
- Demo: the garden shed buys 8' boards only (spliced plates, rims, ridge, skids and lapped ties); a tool shed (12' x 8', 10' boards) has scabbed rafter ties. Tests: the splicing test in `51-framing.mjs`, demo coverage in `05-demo.mjs`.

### Code map for 1.20.0 additions (tile layouts)

- `ui/js/tiles.js`: tile layouts in `P.tiles` (`newTileLayout(name, surf, src)`, `tileDefaults(surf)`, one page each of kind `tile` with `pg.tile`, `syncTilePages`). `src` is `{ kind: 'room' | 'wall' | 'fwall' | 'typed', ... }`; `tileSourceGeom()` reads the live outline and the parts left out (openings, and blocks for which `tileBlockCut()` is true), `tileGeom()` keeps the last outline in `T.last` (used with `lost` when the source is gone), applies the wall height range (`T.z0`, `T.z1`) and adds `T.adds` and `T.cuts`. Surface coordinates are real mm, x right, y up; walls are seen from the tiled side (`wallSideFlip`).
- Geometry: convex clipping (`clipLine`, `clipConvex`, `minusConvex`), `hull`, `lineInBox`. Each tile is clipped to the surface: added areas first, then the outline less them, then the convex holes out; the pieces give the exact area and the cut size in the tile's own directions.
- Patterns (`patternTiles`): grid, bond (`bond` 1/2 or 1/3), herring, basket, hex (`w` across flats), versailles (`w` is the small square; module 5 x 3 units with 2x3, 2x2, 2x1 and 1x1 tiles). The reference tile (`ref`) sits on the start point by `tileStart()` (corner, middle or picked point; joint or tile middle). `tileLayout(T)` caches by geometry and settings in `TILECACHE`; with balanced cuts it tries joint and tile middle on each axis and keeps the one with the fewest too-thin cuts.
- Quantities: `tileCutPlan()` (straight cuts from offcuts where they fit), `tileOrder()` (boxes with `tileWaste()`, grout from the joint volume, thinset by trowel notch), `tileErrors()` for the project check.
- `ui/js/tiles-draw.js`: `tilePageSVG()` (tiles, holes, added and cut-out areas with `data-id`, slivers circled, start tile, chalk lines and their crossing dimensioned), report kinds `tilecuts` and `tileorder` (`buildTileReports`), `tileExportXlsx()`. `TLM` holds the tile page tool (start, add, cut).
- `ui/js/tiles-ui.js` (after `menus.js`): commands, the contextual Tiles tab (`ctx: 'tile'`), `newTileDlg`, `tileFromFloor` (selected room or wall), `tileFromFrame` (framing wall elevation), settings fields (`tileFields`, scope `tl` in Properties), mouse tools, delete and duplicate.
- Demo: bath floor (diagonal), kitchen floor (herringbone), kitchen backsplash (wall side, 36" to 54", added area), shower wall (typed, 1/3 bond from a corner, niche cut out), laundry floor (hexagon), patio (typed L-shape, versailles), garden shed wall inside (basketweave, picked start). Tests: `52-tiles.mjs`, coverage in `05-demo.mjs`.

### Code map for 1.21.0 additions (decks)

- Decks are buildings with `mode: 'deck'` (`isDeck(b)`), so they share the framing pages (kind `frame`, views `dfoot`, `dframe`, `ddeck`, `delev`, `dstair`), the lumber list, cut list, cutting plan, building views and Excel export. `frameModel0` hands decks to `deckModel0`; `frameModel` runs `deckSyncLink` first (links: `{ kind: 'room' | 'wall', level, ... }` on a floor plan, `{ kind: 'bwall', bld, wall }` on a building; `b._lost` when the source is gone).
- `ui/js/decks.js`: the tables in `DCA6` (Table 2 joists, Table 3A beams, Table 4 posts and footings, Table 5 ledger fasteners, from the AWC DCA 6 guide, 2012 IRC edition; IRC Table R507.7 for decking spacing), `newDeck`, `newDeckStair`. A deck is a list of platforms `{ x, y, w, d, h }` (x along the house, y out from it, h top of decking above grade). Per platform: the smallest joist that spans with the table cantilever, beam lines, the beam with the fewest posts (only beams that fit under a low deck), flush beams and piers when low, posts and footings from Table 4, ledger fasteners, joists, rims, blocking (`M.plats[i]`). `deckBoards` (square, diagonal, picture frame, breaker; joints over joists through `splitRun`), `deckStairList` (stairs plus automatic steps between platforms of different heights), `deckStairs`, `deckRails` (guards over 30", openings under 4"). Hardware collects into `M.hw`; table overruns go to `M.warns` (project check warnings), remarks to `M.notes`.
- `ui/js/decks-draw.js`: `deckPageSVG` (plans with the house at the top, elevations, stair detail), `deckSolids` (3D; decking, treads and guards marked `last`), `buildDeckReports` (report kind `hardware`).
- `ui/js/decks-ui.js` (after `menus.js`): commands, the contextual Deck tab (`ctx: 'deck'`, chosen in `renderToolbar` when a framing page belongs to a deck), `deckFields` (sections `dsize`, `dframe`, `ddeck`, `dstairs`, `drail` in `FRAME_SECTIONS`), `renderDeckProps`, `newDeckDlg`, `deckFromFloor`, `deckFromFrame`.
- Demo: back deck (ledger on the house wall, L-shape, stairs), garden deck (freestanding, two levels with steps, composite diagonal, Douglas fir), shed deck (ground level on the garden shed wall, 2x6 picture frame, hem-fir), side deck (freestanding, breaker board, spruce-pine-fir, bolts, set cantilever). Tests: `53-decks.mjs`, coverage in `05-demo.mjs`.

### Code map for 1.22.0 additions (About guide)

- `ui/about/NN-slug.md`: the About OpenSchem guide (overview, capabilities, a page per area, technical, release notes last). `python3 tools/about.py` bundles them into `ui/js/about-pages.js` (`ABOUT_PAGES`); `00-static.mjs` fails when the bundle is out of date, a `/about/slug` link points nowhere, a page has an em dash, or a release notes section without a number is below one with a number.
- `ui/js/about.js`: `aboutDlg(slug)` (page list, drop-down under 900 px, Previous and Next, version from `APP_VERSION`) and a small Markdown renderer (`mdRender`). Opened from Help > About OpenSchem, the account menu, and the address `#about` or `#about/slug`. Test: `54-about.mjs`.

### Code map for cabinets

- `ui/js/cabinets.js`: runs of cabinets in `P.cabinets` (`newCabinets(name, set)`, one page each of kind `cab` with `pg.cab`, `syncCabPages`). `src` is null (typed `len` and `ceil`), `{ kind: 'wall', level, wall, side, at }` or `{ kind: 'fwall', bld, wall }`; `cabGeom()` reads the live wall and keeps the last one in `C.last`. `cabWallSpan()` measures a floor plan wall face to face around the point `at`. Units (`cabU(row, type, w, set)`) with `w: null` share what is left of the wall. `cabFillRow()` fills a row around doors and windows.
- `cabBuild(C, row, u, W)` makes one cabinet: `parts` (name, material, length with the grain, width, thickness, quantity), `solids` (real positions `[x0, y0, z0, x1, y1, z1]` with an explode offset `ex`), `fronts` and `sec` (front sections, drawer boxes). Drawings and lists both come from it. Construction: sides full height with a toe kick notch, bottom and stretchers between the sides, back over the back edges, the face frame flush with the outside; the depth is the box with its frame and back, without doors.
- `cabLayout(C)` (cached in `CABCACHE`) places both rows and collects `errs`, `warns`, `cuts`, `sheets` and `boards`. `cabPackSheets()` is a guillotine packer that tries several orders; only `thin` and `drawer` pieces may turn across the grain. `cabMaterials()`, `cabGroups()` (equal cabinets share a build plan), `cabErrors()` for the project check.
- `ui/js/cabinets-draw.js`: `cabPageSVG()`, report kinds `cabplan` and `cabsheets` (drawn, `rp.view`), `cabcut` and `cabmat` (tables), `cabSteps()` (building steps), `cabExportXlsx()`.
- `ui/js/cabinets-ui.js` (after `menus.js`): commands, the contextual Cabinets tab (`ctx: 'cab'`), dialogs, Properties (scopes `cb` for the run, `cbu` for the selected cabinet), dragging (`cabdrag`).
- Freestanding pieces are the same record with `C.free` (`newFreePiece(name, 'bookcase'|'cabinet', set)`: `w, h, d, base, kickH, kickD, top, over, lowH, qty, units`), no `src`, both rows off. `cabRows(C)` gives the rows to walk. `cabBuildFree(C)` makes one box with dividers; units are sections and their `w` is the clear inside width. Run cabinets and sections share `cabSection()` (one front section with its drawer box, shelves or doors). `cabFreeLayout()` returns the usual layout with one `cabs` entry per piece to make and `L.B`. Drawing: `cabFreePageSVG()`, `cabFreeSolids()`, `cabFreeSteps()`. Tests: `57-freestanding.mjs`, which builds every combination and checks sizes and overlaps.
- Demo: kitchen (floor plan wall, face frame, shaker), garage (typed, frameless, slab), shed (framing wall, wall cabinets only), and a bookcase, sideboard, pair of nightstands and closet shelf (freestanding). Tests: `56-cabinets.mjs`, coverage in `05-demo.mjs`.
- Not covered: corner cabinets, tall cabinets and cabinets on more than one wall of a run.

## Project-specific engineering constraints

- Never mention the commercial ECAD tool OpenSchem is modeled on by name in the program, its source or its documentation (this handoff included). The banned name is listed in `tests/suites/00-static.mjs`, which enforces it.
- Never use em dashes in any output.
- The demo projects (Help > Open IEC demo project and Open NFPA demo project, built by `buildDemo(std)` in `ui/js/demo.js` from `demo-industrial.js` and `demo-home.js`; the NFPA demo is the IEC demo converted) must show every project feature. At integration, when a feature is added, add it to the demo and to the coverage test in `tests/suites/05-demo.mjs`, which checks both demos. Server features (accounts, sharing) are covered by `91-server.mjs` instead.
- At integration, changes to what the app does, or the rules it follows, update the About guide (`ui/about/`): the affected pages and a new section at the top of the release notes, then `python3 tools/about.py`. The build counts the version. The version is shown in the guide.
- Use the assigned task record. At integration, update the README feature list and keep the keyboard shortcut list (`shortcuts()` in `ui/js/dialogs.js`) current.
- We are in full development and there are no old projects or saved settings to protect. Do not write upgrade conversions (migrations) for old project files or old settings. Change the saved data layout freely. Note: in 1.13.0 a step 3 -> 4 was added to `ui/js/migrate.js` (FORMAT_VERSION 4) against this rule; it can stay or be removed, but add no new steps.

## Bug list

None open.

## Open ideas, not yet specified

Settle the spec with me before building.

### 1. Import manufacturer part libraries (on hold, I said skip for now)

Import the part data files that manufacturers publish on their websites for the common commercial ECAD tool (the Data Portal style downloads, typically `.edz` archives containing parts XML, plus plain parts XML exports). Imported parts should arrive in the `MFR.OrderNumber` format, with manufacturers added to the shared manufacturer list.

- Never name the commercial tool in the program, source or documentation (the existing rule and test). Describe the format neutrally, for example "manufacturer part data (.edz, .xml)".
- Need real sample files to build and test against (one or more `.edz` downloads from Phoenix Contact, Siemens, Rittal, etc.). Fixtures go in `tests/fixtures/`.

Questions to settle: which fields to keep (technical data, prices, images, documents, connection point patterns, macros); whether macros or graphics inside the archive are imported or ignored; behavior when a part already exists (probably the same Skip/Replace question as CSV import).

#### 2. Tile layouts (built in 1.20.0)

A tile layout page made from a floor plan room, a floor plan wall side, a framing wall (inside or outside) or a typed outline, linked to its source (follows changes; keeps the last outline if the source is deleted). Tiled area = source outline minus doors, windows and cabinet or fixture blocks; walls also get a height range; areas can be added or cut out on the tile page. Patterns: straight grid at any rotation, running bond 1/2 and 1/3, herringbone, basketweave, hexagon, versailles. Settings: tile size, grout joint, rotation, starting point (center, corner, picked point; joint or tile center on it), balanced cuts, minimum cut (default 1/3 tile). Page: tiles drawn, cut tiles shaded, slivers flagged, chalk lines dimensioned from the walls, starting tile marked. Reports per layout: tile cut list (grouped, offcuts reused) and tile order (counts, boxes with waste 10% or 15% for diagonal and herringbone, grout and thinset). Demo: bathroom floor, backsplash, shower wall.

### 3. Decks (built in 1.21.0)

Freestanding, ledger attached, ground level, L-shapes and levels. New page > Deck (typed size or outline), drawn on a floor plan (linked), ledger on a floor plan or building wall. One deck height over flat ground. Sizes suggested from the AWC DCA 6 span tables by species (Southern pine, Douglas fir-larch, Hem-fir, Spruce-pine-fir), overridable, warnings when over. Footings, posts with brackets, beams, joists, rim, blocking, ledger, cantilevers; decking (5/4x6, 2x6, composite) square, diagonal, picture frame, breaker board, staggered butt joints over joists; stairs (rise, run, stringers, treads); railings (posts, rails, balusters, 4 inch rule). Pages: footing and post plan with stake-out, framing plan, decking plan, elevations, stair detail; building views in 3D; lumber list, cut list, cutting plan and hardware list. Suggestions follow the tables; the local building department decides.

## Note on Library.zip (in the project files)

Library.zip holds symbol libraries, not part libraries: IEC_single_symbol, IEC_symbol, NFPA_single_symbol, NFPA_symbol, OS_SYM_ESS, PNE1ESS, SPECIAL. Each is a `.slk` file plus a `.sdb` folder of proprietary binary database files. Not an open format; not planned unless I ask. The 1.15.0 libraries were drawn from scratch instead.

## Done so far (do not redo)

- Schematic editor, residential symbols, floor plans, panel schedule, reports, PDF export, revisions, to-dos, macros, cables, symbol editor, ribbon, dark theme.
- Page navigator tree with one page open, thumbnails, zoom window, display and user layers.
- Parts database, BOM prices, load calculation, voltage drop, breaker labels.
- Page graphics, black boxes, device boxes, PLC cards, Excel import/export, find and replace, terminal strip editor, panel layout pages.
- Align to grid, room resize handles, paper sizes including a 3 x 5 in note card, round and oval rooms, automatic connections, dragging wire ends and segments, page picker for PDF export and Print.
- Floor plan CAD (1.12.0): units and scale, object snaps, ortho and polar, typed input, command line, dockable panels and workspaces; draw tools and grips; edit tools and arrays; walls, doors, windows, rooms from walls, view sheets; associative dimensions, leaders, hatches, blocks; DXF import and export, SVG and PNG export.
- 1.12.1 (commit 380a49f): ribbon reset on version change; floor plan Align to grid.
- 1.13.0 (commit 1f0de32): keyboard-first dialogs, panel docking improvements, Open to-dos filter, New page split button, Place on schematic order, circuit legend object, symbol editor works like a page, driving dimensions, report settings and order, custom reports. 164 tests. Last Windows version.
- 1.14.0 (commit 1b16c3e): server version with accounts, projects on the server, sharing, one editor at a time with an edit lock, per-user preferences and autosave, shared libraries, browser downloads for exports, security headers, Dockerfile and compose file. 171 browser tests.
- 1.16.0 (floor plan drawing works like AutoCAD):
  - Bug fix: the rectangle never placed. Ortho was on by default and locked the second corner level with the first (zero height); it only worked when the last click snapped to a line. Ortho is now off by default, and the points that size a shape (rectangle corner, circle radius, ellipse other axis) ignore Ortho and Polar. Polylines no longer feel stuck at 90 degrees.
  - Press-drag-release as well as click-click on every draw tool (line, rectangle, circle, ellipse, wall, dimension and the rest).
  - Rectangles and polygons are true shapes (Properties, grips, Explode to a polyline, offset keeps the shape, fillet or chamfer of one corner makes a polyline, DXF export as polylines). Ellipse rotation and arc start and end angles in Properties.
  - Dynamic input (AutoCAD style) beside the cursor: prompt, typeable value boxes, Tab locks, Enter accepts, comma for X,Y, Down arrow for options, F12 and DYN toggle. Readable in light and dark sheets; with it off the values still show (read only) and typing goes to the command line.
  - Demo: rounded table and a rotated cut-corner rectangle as rectangle shapes, the hexagon as a polygon shape, a closed polyline with an arc.
  - 201 browser tests and the Go server tests pass. Image archives for amd64 and arm64 delivered.
- 1.15.0 (commit 048b8b8, merged into `main` by PR #1; the `docker` branch is deleted):
  - Bug fix: a selected floor plan dimension (and selected lines, polylines, arcs, leaders) no longer shows its click band in blue. The dimension click band is built from its real pieces plus a strip through the text, so the empty area inside the old X no longer selects it.
  - Part numbers `MFR.OrderNumber`, built automatically and read-only. Fields: Manufacturer, Order number, Type number, plus the existing ones. Shared manufacturer list (`manufacturers.json`: code, name, supplier, website) starting with PXC, SIE, RIT, WAG, SCH, ABB, AB, EAT, SQD, LEV, FES, SMC; Project > Manufacturers and a ribbon button. "Add manufacturer..." in the part dialog's picker. Codes 2 to 6 capitals or digits; a code in use cannot be renamed or deleted. Duplicate on save: not saved, offers to open the existing part. CSV import: asks once Skip/Replace/Cancel; unknown manufacturer names are added with a code made from the name. No conversion of old parts; the demos use the new format.
  - Project standard IEC or NFPA chosen in the New project dialog, fixed after that (shown read-only in project properties and the page properties panel). It sets the default palette, the ribbon's symbol buttons and device letters (IEC K, S, Q, F, B...; NFPA CR, M, TR, PB, SS, LS, PRS, PS, CB, MCP, DISC, FU, OL, MTR, PL, SOL...). New home projects use NFPA.
  - Palette checkbox "Show NFPA (or IEC) symbols too"; the other standard shows in its own categories.
  - Convert popup (table of tag, current symbol, new symbol, new tag; Convert to project standard, Keep as is, Cancel) on paste, Page > Paste page (new Copy page / Paste page) and macro insert.
  - IEC 60617 additions: on-delay and off-delay timer coils, changeover contact (numbers 11/12/14), timed contacts, solenoid valve coil, selector, limit NO/NC, proximity, pressure, temperature, level and flow switches, 2P breaker, motor protective breaker, 3P disconnect, control transformer, motor 1~ and DC, horn, heater, VFD, plug and socket.
  - NFPA 79 library with the same set plus motor starter coil and pilot light with a lens color letter.
  - Single-line symbols in both standards (breaker, MPCB, fuse, disconnect, contactor or starter, overload, motor, transformer, drive), role `sl`: same tag as the multi-line device, cross-referenced both ways, counted once on the BOM, a device with only single-line symbols is not a project check error.
  - Page types: schematic, single-line (no wire numbers, out of the connection list), pneumatic (pneumatic symbols first in the palette, the Connection tool draws tubes).
  - Pneumatic library (ISO 1219), new Pneumatics ribbon tab (hidden in home projects): air supply, exhaust, silencer, FRL, gauge, reservoir, shut-off, check, flow control, quick exhaust, 2/2, 3/2, 5/2 and 5/3 (closed, exhaust, pressure center) valves, single and double acting, cushioned, magnetic and rodless cylinders, vacuum generator, suction cup, pressure switch, pressure sensor. Valve actuators in properties (solenoid, spring, pilot, lever, push button, none) with detent; pilot adds port 12 or 14.
  - Tubes: number (T1...), outside diameter, color, length, part number; new tubes take the last size and color; Tube tool (Edit > Draw tube and ribbon). Tubing list report grouped by tube size, also available as a custom report. Tubes with a part number go on the BOM.
  - Valve solenoids carry the valve's tag and cross-reference it; a valve with two solenoids numbers them A1/A2 and A3/A4. A pneumatic pressure switch with the same tag as its electrical contact is one device.
  - Library field on user symbols (IEC, NFPA, Pneumatic, Residential); copies of built-in symbols keep their library.
  - IEC and NFPA demos with new pages: supply and auxiliary pump, heater, fans, alarm and timers, PLC inputs and valve solenoids, single-line diagram, two pneumatic pages.
  - 188 browser tests and the Go server tests pass. Image archives for amd64 and arm64 delivered.

- 1.17.0 (framing, from the standalone OpenFrame planner, which is retired):
  - New page > Building or Framed wall, and Building from room on a floor plan (size, doors and windows of a rectangular room).
  - Framing pages per building: framing plan, one elevation per wall (seen from outside, studs, kings, jacks, headers, cripples, sills, plates, gable or rake studs, layout marks, dimensions), floor framing on skids, roof framing (gable or single slope) with the rafter in detail.
  - Doors and windows: add from the Framing tab, drag along the wall on an elevation, edit in Properties; framing problems in plain words on the page, in Properties and in the project check.
  - Lumber list (fewest boards), cut list and cutting plan as report pages, Excel export, sheathing and panel counts.
  - North American or metric lumber in Project properties.
  - Make floor plan from a building, and a 3D view for floor plan levels and buildings.

- 1.18.0 (building views): a Building views report per building with framing, finished shell and exploded framing sheets, four views each from the corners, wall names, width, depth and peak height, member colors like the elevations, vector drawing for print and PDF, on or off and ordered in Project properties; the 3D window switches between Shell, Framing and Exploded for buildings.

- 1.18.1 (bug fix, building views): shell walls no longer show steps and seams where pieces met, and doors and windows line up in their openings. Each shell wall is one solid (`wallShellSolid`: bands at the opening edges, only outside faces, opening sides, head and sill, side wall ends hidden behind the front and back walls), its doors and glass are drawn right after it (`solid.after`), the floor goes first and the roof last. The 3D window's Shell mode for a building now uses the same drawing as the report (the old `buildingScene` is gone; Lower walls facing me stays for floor plan levels).

- 1.19.0 (splicing): runs longer than the longest board are spliced over supports, rafter ties lap or get a scab, splice settings in the building's Lumber settings, splice marks and part numbers, New building no longer blocks over a lumber problem (the rafter tie error on a 19'-5 3/4" building).

- 1.20.0 (tile layouts): tile layout pages from a floor plan room, a floor plan wall side, a framing wall or a typed outline, linked to the source; six patterns; start point, balanced cuts and smallest cut; tile cut list and tile order report pages and Excel export.

- 1.22.0 (About guide): About OpenSchem guide with overview, capabilities, a page per area, technical details and release notes back to 1.3.1, from Help and the account menu.
- 1.21.0 (decks): ledger, freestanding and ground level decks, L-shapes and levels with steps, sizes suggested from the DCA 6 tables by species, decking layouts, stairs, guards, footing and post plan, framing and decking plans, elevations, stair detail, building views, lumber, cut list, cutting plan and hardware list.

## Skipped for now

- Home Assistant integration.
- Desktop builds (Windows retired; Wails builds for other systems not planned).
- Full parametric constraints (driving dimensions cover the main need) and DWG files.
- Manufacturer part library import (see Open ideas).

## Known limits

- Rooms made from walls follow the walls only while the walls still enclose the room.
- Dynamic input locks (Tab) steer the cursor for length and angle, width and height, and X,Y; a single value (radius, angle, scale) is only accepted with Enter.
- Blocks from the built-in block library still draw their rectangles as polylines.
- Hatches are not associative, and DXF export writes hatches as boundary outlines and blocks as plain geometry.
- Splines stored by control points in a DXF come in as traced polylines.
- Driving dimensions move geometry by "stretch" rules; a dimension whose two ends are connected through such pieces cannot be changed this way and says so.
- A custom panel schedule copies all panels together (with a heading row per panel); narrow it with filters or ticks.
- Server: the shared libraries (including the manufacturer list) are saved whole, so if two people change them at the same moment, the last save wins.
- Server: there is no admin role; nobody can reset another user's password or remove an account from the interface.
- Converting between standards maps each symbol to its counterpart and renames a device only when its tag uses the standard letter (K1 to CR1); custom tags are kept.
- A valve's solenoid must be given the valve's function and location (=, +) to be the same device; it takes the valve's tag automatically when placed after the valve.

- Framing: only rectangular buildings with gable or single-slope roofs (no hips, no dormers). Studs are laid out from the left end of each wall, not on one layout around the building. No blocking, lookouts for rake overhangs, fascia or trim.
- Framing: header sizes are picked by hand and not checked against span tables; rafter sizes are only checked so the notch over the wall leaves two thirds of the rafter.
- Framing: sheathing and panel counts do not subtract doors and windows. Peak height ignores the ridge board depth.
- Make floor plan copies the building once; later changes to the building do not update that floor plan. Building from room needs a rectangular room drawn square to the page.
- Building views: solids are sorted back to front by their centers (floor first, roof surfaces last, doors and glass right after their wall), so a few places in the framing view where members cross can overlap in the wrong order. The building's 3D window does not lower the walls facing you. Gable and rake studs are drawn to their long point, not cut to the slope.
- Decks: flat ground and one height per section; DCA 6 single-span joists (longer joists get beams under the joints with a warning); beam load from the joist span plus cantilever (a conservative reading of Table 3A); no hip or curved shapes, built-in benches, skirting or lighting; guard post spacing and stair guards use common defaults (6', 36"); frost depth is a setting. Metric lumber uses the tables for the nearest North American size.
- Tile layouts: the cut size of an angled or notched cut is the box around the piece in the tile's directions, with the percentage kept; offcuts are only reused for straight cuts. Blocks are left out of walls from the floor up to their height (no wall cabinets). Grout and thinset are estimates. Very small tiles over large areas are refused above about 30,000 tiles.
- 3D view: blocks get a height from their name or category; faces are sorted back to front, so a few views can show a face in the wrong order.

## Where we left off

The 1.23.1 local patch preserves unfinished trace forms, focus, text selection, expanded sections and scroll position during the 15-second server poll, manual synchronization and connectivity redraws. Synchronization remains active; unsubmitted entries remain local to the open form. Regression tests are in `tests/suites/91-server.mjs`. No keyboard shortcuts or demo data change.

Validation: `npm test` passed 263 tests, `npm test -- 55-trace` passed 27, `npm test -- 91-server` passed 23, and `go test ./...` passed. The optional external DXF reader check was skipped because ezdxf is unavailable. On this Windows machine, use `python` for the About generator; Go and openpyxl were supplied from existing temporary tool caches without changing dependencies. Built `build/openschem.html` and Linux amd64/arm64 server binaries named `build/openschem-1.23.1-linux-<arch>`. Push and merge are authorized. The existing main workflow publishes the container images after integration; no live server update has been performed.

1.22.0 (About guide) is committed (dafe7e8) and pushed to `main`; GitHub Actions publishes the images. Waiting for my testing. Manufacturer part library import is on hold.
