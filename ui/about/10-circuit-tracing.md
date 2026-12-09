# Circuit tracing

Circuit tracing records residential wiring observations as project data. It links rooms, panels, circuits, devices, shared boxes, native schematic objects and floor-plan placements by stable identifiers.

## Open and access

- Open **Home > Trace circuits** or press **Ctrl+Shift+T**.
- A server project must be selected or saved before trace records can be synchronized. View-only projects can be inspected but not changed.
- Trace updates use a permission-checked server path separate from the normal project edit lock.

## Records

| Record | Main information |
|---|---|
| Room | Name, floor or area, stable ID |
| Panel | Name, panel tag, native panel identity |
| Circuit | Function, panel, slot, rating, pole count, protection type and source, description, breaker identity |
| Device | Circuit, type, tag, room, location, feed, verification, optional details, control links, shared box and images |
| Shared box | Name, room, gang count, stable identity and member device IDs |

Device types include receptacles, GFCI receptacles, 240 V receptacles, split or half-switched receptacles, switches, 3-way and 4-way switches, dimmers, lights, fans, fan/light combinations, junction boxes, smoke/CO detectors and hardwired appliances. Load-bearing devices can record an observed load in VA; a blank value stays unknown.

Optional device details can be left unknown. Feed source and verification are separate: a known feed does not make an observation verified, and a verified observation does not supply missing terminal mappings.

## Capture workflow

1. Add or select a panel and create circuits with a panel slot, rating, poles, protection information and description. For a two-pole breaker, enter both observed slots separated by a comma, such as `1,3`; the slot check reserves both positions.
2. Add devices in each circuit and assign rooms. Select a panel, an earlier device or an explicitly unknown source for each feed.
3. Enter conductor terminal mappings only when observed. Add control and traveler relationships where known.
4. Mark each observation Verified or Not verified independently from the feed state. Add optional details and images.
5. Link devices in a shared box when they occupy one physical box across circuits. Their circuit and device identities stay separate.
6. Review trace checks and the Trace status report. Each check can open its source device, circuit or a linked device for a shared-box finding. Unresolved data stays identified as unresolved.

## Native schematic generation

- Generate editable native schematic pages from trace records. Page size follows the project setting and large circuits receive continuation pages.
- The generator draws a wire only when both terminal names exist on their source and destination symbols and the route can be placed. It does not infer a connection from circuit membership, physical proximity or control relationships.
- Unknown feeds, missing terminals, invalid mappings and unavailable routes remain visible as notes or markers.
- Append adds new trace content without replacing existing generated content. Regenerate replaces content scoped to the selected trace circuit after a confirmation. Cancel leaves it unchanged.
- Before regeneration, the choice dialog summarizes changed, removed and new observations plus manually changed or missing generated content. Manual drawing edits are not treated as trace-generated content.

## Floor plans, loads and reports

- Trace devices and shared boxes can be placed on floor plans by native identity and associated with project rooms.
- Generated native symbols take part in existing panel schedules, load and voltage-drop calculations and BOM processing. An unrecorded load is shown as unknown instead of using the project's general load default. Voltage drop remains unknown until both the load and run length are known.
- The Trace status report lists panel, circuit, device, room, verification, feed, shared-box membership, photo status, floor-plan placement, schematic generation and derived GFCI coverage. Export it as CSV.
- GFCI coverage is derived only from supported, known breaker or LOAD-side relationships. A device type or LINE-side connection alone does not establish downstream protection.

## Images and project files

- Add images to a device record; images are resized before they are stored. View or remove them from the device form or native device Properties.
- Image metadata and referenced project assets are retained in project save, export and import. Unreferenced photo assets are omitted.
- Server photo access is scoped to the project. Offline photo uploads remain queued with their related trace changes until the server confirms them.

## Offline work and conflicts

- The server is checked every 15 seconds for trace updates from other devices. Background synchronization preserves unfinished form entries, focus, text selection, expanded sections and scroll position. Submit a form to save its entries; unfinished entries are not synchronized.
- The trace view shows saved, pending, syncing, offline, conflict and error states. Use **Sync now** after reconnecting.
- Operation IDs make confirmed updates safe to retry. Local pending operations remain available until acknowledged.
- Independent field edits can merge. A same-field conflict shows both values and requires a choice. The application does not silently choose one.
- A relationship that would create invalid topology is rejected without changing the saved graph. The conflict shows the server and attempted values; choose **Use server values**, then edit the feed to a valid source.
- The trace cache is scoped to the signed-in account and project. Clear this device's trace cache only after checking for pending changes.

## Limits

- A captured feed is an observation, not an electrical safety certification.
- A circuit or control relationship does not prove that terminals are wired. Only explicit valid mappings produce conductors in generated pages.
- Unknown feeds, incomplete terminal data and unverified devices remain visibly incomplete in generated pages and reports.
