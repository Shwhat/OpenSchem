const TRACE_SCHEMA = 1;
const TRACE_DEVICE_TYPES = [
  ['receptacle', 'Receptacle', 'rout'],
  ['gfci', 'GFCI receptacle', 'routgf'],
  ['receptacle240', '240 V receptacle', 'rout240'],
  ['half-switched', 'Split / half-switched receptacle', 'routsw'],
  ['switch', 'Switch', 'rswt'],
  ['switch3', '3-way switch', 'rsw3'],
  ['switch4', '4-way switch', 'rsw4'],
  ['dimmer', 'Dimmer', 'rdim'],
  ['light', 'Light', 'rlgt'],
  ['fan', 'Fan', 'rfan'],
  ['fan-light', 'Fan/light combination', 'rfan'],
  ['junction', 'Junction box', 'rjbx'],
  ['smoke-co', 'Smoke/CO detector', 'rsmk'],
  ['appliance', 'Hardwired appliance', 'rapp'],
];
const TRACE_MAP = Object.fromEntries(TRACE_DEVICE_TYPES.map(([k, , sym]) => [k, sym]));
const TRACE_FIELD_ALLOW = {
  room: ['name', 'area', 'order', 'deleted'],
  panel: ['name', 'tag', 'nativeId', 'imported', 'deleted'],
  circuit: ['fn', 'panelId', 'slot', 'amps', 'poles', 'protection', 'protectionSource', 'description', 'breakerId', 'deleted'],
  device: ['circuitId', 'type', 'roomId', 'location', 'feed', 'verified', 'details', 'control', 'boxId', 'tag', 'nativeId', 'deleted'],
  box: ['roomId', 'location', 'members', 'gangCount', 'name', 'nativeId', 'deleted'],
};

let traceVisible = false;
let traceOps = [];
let traceOpsScope = '';
let traceConflicts = [];
let traceRemoteState = null;
let traceSyncState = 'saved';
let traceSyncMessage = '';
let traceSyncBusy = false;
let tracePoll = 0;
let traceProjectPoll = 0;
let traceDbPromise = null;
let traceProjectReady = Promise.resolve();
let traceImportChanged = false;
let traceCachedRemoteState = null;

function traceId() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (crypto && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.random() * 256;
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
function traceDeviceSnapshot(d) {
  const room = d.roomId && P.trace.rooms[d.roomId];
  const box = d.boxId && P.trace.boxes[d.boxId];
  return JSON.stringify([d, room && !room.deleted ? room : null, box && !box.deleted ? box : null]);
}
function traceGenerationIsStale(circuitId, gen = P.trace.generation[circuitId]) {
  if (!gen) return false;
  const snapshots = gen.snapshots || {};
  const circuit = traceCircuit(circuitId);
  if (snapshots.circuit && JSON.stringify(circuit) !== snapshots.circuit) return true;
  for (const id of Object.keys(gen.devices || {})) {
    const d = traceDevice(id);
    if (!d || snapshots.devices && snapshots.devices[id] && traceDeviceSnapshot(d) !== snapshots.devices[id]) return true;
  }
  for (const [id, snapshot] of Object.entries(gen.objectSnapshots || {})) {
    const pg = P.pages.find(p => p.id === snapshot.pageId);
    const item = pg && pg.items.find(it => it.id === id);
    if (!item || JSON.stringify(item) !== JSON.stringify(snapshot.item)) return true;
  }
  for (const [id, snapshot] of Object.entries(gen.wireSnapshots || {})) {
    const pg = P.pages.find(p => p.id === snapshot.pageId);
    const wire = pg && pg.wires.find(w => w.id === id);
    if (!wire || JSON.stringify(wire) !== JSON.stringify(snapshot.wire)) return true;
  }
  for (const [id, snapshot] of Object.entries(gen.pageSnapshots || {})) {
    const pg = P.pages.find(p => p.id === id);
    if (!pg || JSON.stringify([pg.fn, pg.loc, pg.num, pg.desc, pg.size, pg.tracePageLabel]) !== snapshot) return true;
  }
  return false;
}
function traceGenerationDifferences(circuitId, gen) {
  if (!gen) return [];
  const differences = [];
  const snapshots = gen.snapshots || {};
  const circuit = traceCircuit(circuitId);
  if (snapshots.circuit && JSON.stringify(circuit) !== snapshots.circuit) differences.push('Circuit details changed');
  const generated = new Set(Object.keys(gen.devices || {}));
  for (const id of generated) {
    const record = P.trace.devices[id];
    const label = record && (record.tag || record.type) || id;
    if (!record || record.deleted) differences.push(`Removed observation: ${label}`);
    else if (snapshots.devices && snapshots.devices[id] && traceDeviceSnapshot(record) !== snapshots.devices[id]) {
      differences.push(`Changed observation: ${label}`);
    }
  }
  for (const record of traceActive(P.trace.devices)) {
    if (record.circuitId === circuitId && !generated.has(record.id)) {
      differences.push(`New observation: ${record.tag || record.type || record.id}`);
    }
  }
  let generatedContentChanged = false;
  for (const [id, snapshot] of Object.entries(gen.objectSnapshots || {})) {
    const pg = P.pages.find(p => p.id === snapshot.pageId);
    const item = pg && pg.items.find(it => it.id === id);
    if (!item || JSON.stringify(item) !== JSON.stringify(snapshot.item)) generatedContentChanged = true;
  }
  for (const [id, snapshot] of Object.entries(gen.wireSnapshots || {})) {
    const pg = P.pages.find(p => p.id === snapshot.pageId);
    const wire = pg && pg.wires.find(w => w.id === id);
    if (!wire || JSON.stringify(wire) !== JSON.stringify(snapshot.wire)) generatedContentChanged = true;
  }
  for (const [id, snapshot] of Object.entries(gen.pageSnapshots || {})) {
    const pg = P.pages.find(p => p.id === id);
    if (!pg || JSON.stringify([pg.fn, pg.loc, pg.num, pg.desc, pg.size, pg.tracePageLabel]) !== snapshot) {
      generatedContentChanged = true;
    }
  }
  if (generatedContentChanged) differences.push('Generated schematic content changed manually or is missing');
  return differences;
}
function traceMergeRemoteAssets(response) {
  const assets = response.assets || {};
  Object.assign(P.assets, assets);
  for (const id of response.removedAssets || []) delete P.assets[id];
  const keep = new Set(Object.keys(assets));
  for (const op of traceOps) for (const id of Object.keys(op.attachments || {})) keep.add(id);
  for (const id of Object.keys(P.assets)) if (id.startsWith('trace-photo-') && !keep.has(id) &&
    !traceActive(P.trace.devices).some(d => (d.photos || []).some(photo => photo.asset === id))) delete P.assets[id];
}
function traceShowUpdateNotice() {
  let el = document.getElementById('trace-update-notice');
  if (!el) {
    el = document.createElement('div'); el.id = 'trace-update-notice';
    el.innerHTML = '<span>Residential trace records were updated on another device. Your schematic edits have not been reloaded.</span><button class="btn small primary" data-trace-notice="review">Review trace</button><button class="btn small" data-trace-notice="dismiss">Dismiss</button>';
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-trace-notice]');
      if (!b) return;
      if (b.dataset.traceNotice === 'review') traceOpen();
      el.remove();
    });
  }
}
async function traceProjectAttached() {
  traceConflicts = [];
  const scope = traceScopeKey();
  const queuedInMemory = traceOpsScope === scope ? traceOps : [];
  traceOpsScope = scope;
  traceRemoteState = traceCachedRemoteState && host.srv && traceCachedRemoteState.projectId === host.srv.id
    ? traceCachedRemoteState.state : null;
  traceCachedRemoteState = null;
  clearInterval(traceProjectPoll); traceProjectPoll = 0;
  try {
    await traceLoadQueue(queuedInMemory);
    traceReplayOps(traceOps);
    if (host.has && host.srv) {
      if (navigator.onLine) await traceSync(true);
      else traceSyncState = 'offline';
      traceProjectPoll = setInterval(() => { if (host.srv) traceSync(true); }, 15000);
    } else traceSyncState = 'saved';
  } catch (e) { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); }
}
function traceMap(t, type) { return type === 'generation' ? t.generation : t[type === 'box' ? 'boxes' : `${type}s`]; }
function traceActive(map) { return Object.values(map || {}).filter(r => r && !r.deleted); }
function traceCircuitSlots(slot, poles) {
  const values = String(slot || '').split(',').map(value => value.trim());
  if (!values.length || values.some(value => !/^\d+$/.test(value))) return null;
  const numbers = values.map(Number), count = Number(poles) === 2 ? 2 : 1;
  if (numbers.some(value => !Number.isSafeInteger(value) || value < 1) ||
      (count === 1 && numbers.length !== 1) || numbers.length > count) return null;
  if (count === 2 && numbers.length === 1) numbers.push(numbers[0] + 1);
  if (new Set(numbers).size !== count) return null;
  return numbers;
}
function traceTypeName(key) { return (TRACE_DEVICE_TYPES.find(x => x[0] === key) || ['', key])[1]; }
function traceControlUnresolved(d) {
  const control = d.control || {};
  const conductors = control.conductors || [];
  const linked = control.switchId || control.travelerFromId || control.travelerToId || control.separateFanLight || conductors.length;
  return !!linked && (!conductors.length || conductors.some(c => !c.fromId || !c.toId || !c.fromPort || !c.toPort));
}
function traceRoom(id, t = P.trace) { const r = id && t.rooms[id]; return r && !r.deleted ? r : null; }
function traceRoomName(id, t = P.trace) { const r = id && t.rooms[id]; return r && !r.deleted ? r.name : ''; }
function traceLinkFloorRoom(level, floorRoom) {
  if (!P.trace || !floorRoom) return '';
  let room = traceRoom(floorRoom.traceRoomId);
  if (!room) room = traceActive(P.trace.rooms).find(r =>
    String(r.name || '').toLowerCase() === String(floorRoom.name || '').toLowerCase() &&
    String(r.area || '').toLowerCase() === String(level.name || '').toLowerCase());
  if (!room) {
    if (!traceCanEdit()) return '';
    const id = traceCreate('room', { name: floorRoom.name, area: level.name || '', order: Object.keys(P.trace.rooms).length });
    room = traceRoom(id);
  }
  if (room && floorRoom.traceRoomId !== room.id) commit(() => { floorRoom.traceRoomId = room.id; }, { props: false });
  return room ? room.id : '';
}
function traceAssignFloorPlacement(level, itemId) {
  const item = itemById(itemId);
  const device = item && item.traceId && traceDevice(item.traceId);
  const box = item && item.traceBoxId && traceBox(item.traceBoxId);
  if (!device && !box) return;
  const placement = placeOf(itemId), floorRoom = placement && roomAt(level, [placement.pl.x, placement.pl.y]);
  const roomId = floorRoom ? traceLinkFloorRoom(level, floorRoom) : '';
  if (device && device.roomId !== roomId) traceEdit('device', device.id, { roomId });
  if (box && box.roomId !== roomId) traceEdit('box', box.id, { roomId });
}
function traceUpdateFloorRoom(level, floorRoom) {
  const id = traceLinkFloorRoom(level, floorRoom), room = traceRoom(id);
  if (room && (room.name !== floorRoom.name || room.area !== (level.name || ''))) {
    traceEdit('room', id, { name: floorRoom.name, area: level.name || '' });
  }
}
function traceAssociateMatchingFloorRooms(room) {
  const matches = [];
  for (const level of P.levels || []) for (const floorRoom of level.rooms || []) {
    if (floorRoom.traceRoomId && floorRoom.traceRoomId !== room.id && traceRoom(floorRoom.traceRoomId)) continue;
    if (String(floorRoom.name || '').toLowerCase() === String(room.name || '').toLowerCase() &&
      String(level.name || '').toLowerCase() === String(room.area || '').toLowerCase() &&
      floorRoom.traceRoomId !== room.id) matches.push(floorRoom);
  }
  if (matches.length) commit(() => { for (const floorRoom of matches) floorRoom.traceRoomId = room.id; }, { props: false });
}
function traceUpdateLinkedFloorRooms(room) {
  const linked = [];
  for (const level of P.levels || []) for (const floorRoom of level.rooms || []) {
    if (floorRoom.traceRoomId === room.id) linked.push({ level, floorRoom });
  }
  if (!linked.length) return;
  commit(() => {
    for (const { level, floorRoom } of linked) {
      floorRoom.name = room.name;
      for (const placement of level.places || []) {
        if (!inPoly([placement.x, placement.y], roomPoly(floorRoom))) continue;
        const item = itemById(placement.item);
        if (item) item.loc = room.name;
      }
    }
  }, { props: false });
}
function traceCircuit(id, t = P.trace) { const c = id && t.circuits[id]; return c && !c.deleted ? c : null; }
function traceDevice(id, t = P.trace) { const d = id && t.devices[id]; return d && !d.deleted ? d : null; }
function tracePanel(id, t = P.trace) { const p = id && t.panels[id]; return p && !p.deleted ? p : null; }
function traceBox(id, t = P.trace) { const b = id && t.boxes[id]; return b && !b.deleted ? b : null; }
function traceNewNativeId(kind, id) { return `trace-${kind}-${id}`; }

function ensureTraceProject(p) {
  const t = p.trace && typeof p.trace === 'object' ? p.trace : {};
  t.schema = TRACE_SCHEMA;
  t.revision = Number.isSafeInteger(t.revision) && t.revision >= 0 ? t.revision : 0;
  for (const k of ['rooms', 'panels', 'circuits', 'devices', 'boxes', 'generation', 'fieldRevisions', 'recordRevisions', 'applied']) {
    if (!t[k] || typeof t[k] !== 'object' || Array.isArray(t[k])) t[k] = {};
  }
  p.trace = t;
  for (const level of p.levels || []) for (const floorRoom of level.rooms || []) {
    if (floorRoom.traceRoomId && t.rooms[floorRoom.traceRoomId] && !t.rooms[floorRoom.traceRoomId].deleted) continue;
    const matched = traceActive(t.rooms).find(room =>
      String(room.name || '').toLowerCase() === String(floorRoom.name || '').toLowerCase() &&
      String(room.area || '').toLowerCase() === String(level.name || '').toLowerCase());
    if (matched) floorRoom.traceRoomId = matched.id;
  }
  traceImportPanels(p);
  traceImportCircuits(p);
  traceEnsureNativeStubs(p);
  return p;
}

function traceImportPanels(p) {
  const t = p.trace;
  const added = [];
  for (const pg of p.pages || []) for (const it of pg.items || []) {
    if (it.sym !== 'rpnl' || it.tracePanelId || it.traceGenerated) continue;
    let panel = Object.values(t.panels).find(x => x.nativeId === it.id || String(x.tag || '').toLowerCase() === String(it.tag || '').toLowerCase());
    if (!panel) {
      const id = 'panel-' + it.id;
      panel = { id, name: it.desc || 'Main panel', tag: it.tag || 'PNL1', nativeId: it.id, imported: true };
      t.panels[id] = panel;
      added.push(panel); traceImportChanged = true;
    } else if (!panel.nativeId) {
      panel.nativeId = it.id;
      panel.name = it.desc || panel.name;
      panel.imported = true;
    }
  }
  for (const it of p.pool || []) {
    if (it.sym !== 'rpnl' || it.tracePanelId || it.traceGenerated) continue;
    let panel = Object.values(t.panels).find(x => x.nativeId === it.id || String(x.tag || '').toLowerCase() === String(it.tag || '').toLowerCase());
    if (!panel) {
      const id = 'panel-' + it.id;
      panel = { id, name: it.desc || 'Main panel', tag: it.tag || 'PNL1', nativeId: it.id, imported: true };
      t.panels[id] = panel; added.push(panel); traceImportChanged = true;
    } else if (!panel.nativeId) {
      panel.nativeId = it.id;
      panel.name = it.desc || panel.name;
      panel.imported = true;
    }
  }
  return added;
}

function traceImportCircuits(p) {
  const t = p.trace, addedPanels = [], addedCircuits = [];
  const items = [...(p.pages || []).flatMap(pg => pg.items || []), ...(p.pool || [])];
  for (const it of items) {
    const sym = SYM[it.sym];
    if (!sym || !sym.brk || !it.fn || it.traceCircuitId || it.traceGenerated) continue;
    let circuit = Object.values(t.circuits).find(c => c.breakerId === it.id);
    if (circuit) continue;
    let panel = Object.values(t.panels).find(x => !x.deleted && (!it.panel || String(x.tag).toLowerCase() === String(it.panel).toLowerCase()));
    if (!panel && it.panel) {
      const id = 'panel-tag-' + it.panel.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      panel = t.panels[id] || { id, name: it.panel, tag: it.panel, imported: true };
      if (!t.panels[id]) { t.panels[id] = panel; addedPanels.push(panel); traceImportChanged = true; }
    }
    if (!panel) {
      panel = Object.values(t.panels).find(x => !x.deleted) || null;
      if (!panel) {
        const id = 'panel-tag-pnl1';
        panel = t.panels[id] || { id, name: 'Main panel', tag: 'PNL1', imported: true };
        if (!t.panels[id]) { t.panels[id] = panel; addedPanels.push(panel); traceImportChanged = true; }
      }
    }
    const id = it.traceCircuitId || `circuit-${it.id}`;
    circuit = {
      id, fn: it.fn, panelId: panel.id, slot: String(it.slot || ''), amps: String(it.amps || sym.amps || ''),
      poles: Number(sym.poles) || 1, protection: ['GFCI', 'AFCI', 'Dual function'].includes(sym.brk) ? sym.brk : 'Standard',
      protectionSource: 'observed', description: it.desc || '', breakerId: it.id, breakerTag: it.tag || '', imported: true,
    };
    t.circuits[id] = circuit; addedCircuits.push(circuit); traceImportChanged = true;
  }
  return { panels: addedPanels, circuits: addedCircuits };
}
function traceQueueNativeImports(imports) {
  for (const [type, records] of Object.entries(imports)) for (const rec of records) {
    if (traceOps.some(op => op.kind === 'create' && op.recordType === type && op.recordId === rec.id)) continue;
    traceOps.push(traceMakeOperation('create', type, rec.id, rec, null));
    traceOpsScope = traceScopeKey();
  }
}

function traceNativeObject(kind, rec, t, p = P) {
  const nativeId = kind === 'circuit' ? rec.breakerId : rec.nativeId;
  if (!nativeId || rec.deleted) return null;
  const c = kind === 'device' ? traceCircuit(rec.circuitId, t) : null;
  const sym = kind === 'device' ? TRACE_MAP[rec.type] : kind === 'panel' ? 'rpnl' : kind === 'box' ? 'rbox' : null;
  if (kind === 'circuit') {
    const existing = (p.pages || []).flatMap(pg => pg.items || []).concat(p.pool || []).find(it =>
      SYM[it.sym] && SYM[it.sym].brk && it.fn === rec.fn && String(it.slot || '') === String(rec.slot || '') &&
      (!rec.panelId || !it.panel || it.panel === ((tracePanel(rec.panelId, t) || {}).tag || '')));
    if (existing) { rec.breakerId = rec.breakerId || existing.id; return null; }
    return {
      id: rec.breakerId, sym: traceBreakerSymbol(rec), x: 0, y: 0, rot: 0,
      fn: rec.fn, loc: '', tag: rec.breakerTag || traceNextNativeTag('BRK', p),
      role: 'main', cl: (SYM[traceBreakerSymbol(rec)].conns || []).map(x => x[2]),
      desc: rec.description || '', amps: String(rec.amps || 15), slot: String(rec.slot || ''),
      panel: (tracePanel(rec.panelId, t) || {}).tag || '', traceCircuitId: rec.id, traceGenerated: true,
    };
  }
  if (!sym || !SYM[sym]) return null;
  const existing = (p.pages || []).flatMap(pg => pg.items || []).concat(p.pool || []).find(it => it.id === nativeId);
  if (existing) return null;
  const d = SYM[sym];
  if (kind === 'device') {
    const loadVA = rec.details && rec.details.loadVA;
    const hasObservedLoad = loadVA !== undefined && loadVA !== null && loadVA !== '' &&
      Number.isFinite(Number(loadVA)) && Number(loadVA) >= 0;
    return {
      id: rec.nativeId, sym, x: 0, y: 0, rot: 0, fn: c ? c.fn : '', loc: traceRoomName(rec.roomId, t) || rec.location || '',
      tag: rec.tag || '', role: d.role, cl: (d.conns || []).map(x => x[2]), desc: rec.details && rec.details.notes || '',
      ...(hasObservedLoad ? { va: String(loadVA) } : { traceLoadUnknown: true }),
      traceId: rec.id, traceGenerated: true,
    };
  }
  if (kind === 'panel') return {
    id: rec.nativeId, sym: 'rpnl', x: 0, y: 0, rot: 0, fn: '', loc: '', tag: rec.tag || 'PNL1',
    role: 'main', cl: (SYM.rpnl.conns || []).map(x => x[2]), desc: rec.name || 'Main panel', tracePanelId: rec.id,
  };
  return {
    id: rec.nativeId, sym: 'rbox', x: 0, y: 0, rot: 0, fn: '', loc: traceRoomName(rec.roomId, t) || rec.location || '',
    tag: rec.tag || '', role: 'main', cl: [], desc: rec.name || 'Shared device box', traceBoxId: rec.id,
  };
}

function traceBreakerSymbol(c) {
  if (Number(c.poles) === 2) return c.protection === 'GFCI' ? 'rbrk2gf' : c.protection === 'AFCI' ? 'rbrk2af' : c.protection === 'Dual function' ? 'rbrk2dual' : 'rbrk2';
  if (c.protection === 'GFCI') return 'rbrkgf';
  if (c.protection === 'AFCI') return 'rbrkaf';
  if (c.protection === 'Dual function') return 'rbrkdual';
  return 'rbrk1';
}
function traceNextNativeTag(prefix, p = P) {
  let max = 0; const re = new RegExp('^' + prefix + '(\\d+)$');
  if (p) for (const it of [...(p.pages || []).flatMap(pg => pg.items || []), ...(p.pool || [])]) {
    const m = re.exec(it.tag || ''); if (m) max = Math.max(max, +m[1]);
  }
  return prefix + (max + 1);
}
function traceEnsureNativeStubs(p = P) {
  if (!p || !p.trace) return;
  p.pool = p.pool || [];
  const present = new Set([...(p.pages || []).flatMap(pg => pg.items || []), ...p.pool].map(it => it.id));
  const add = (kind, rec) => {
    const id = kind === 'circuit' ? rec.breakerId : rec.nativeId;
    if (rec.deleted || !id || present.has(id)) return;
    const it = traceNativeObject(kind, rec, p.trace, p);
    if (it) { p.pool.push(it); present.add(it.id); }
  };
  for (const panel of Object.values(p.trace.panels)) add('panel', panel);
  for (const circuit of Object.values(p.trace.circuits)) {
    if (circuit.deleted) continue;
    const panel = tracePanel(circuit.panelId, p.trace);
    const panelTags = new Set([...(p.pages || []).flatMap(pg => pg.items || []), ...p.pool].filter(it => it.sym === 'rpnl').map(it => it.tag));
    const existing = [...(p.pages || []).flatMap(pg => pg.items || []), ...p.pool].find(it =>
      SYM[it.sym] && SYM[it.sym].brk && it.fn === circuit.fn && String(it.slot || '') === String(circuit.slot || '') &&
      (!panel || it.panel === panel.tag || (!it.panel && panelTags.size <= 1)));
    if (existing) { circuit.breakerId = existing.id; continue; }
    add('circuit', circuit);
  }
  for (const device of Object.values(p.trace.devices)) add('device', device);
  for (const box of Object.values(p.trace.boxes)) add('box', box);
}

function traceValidate(t = P.trace) {
  const issues = [];
  const circuits = traceActive(t.circuits), devices = traceActive(t.devices), boxes = traceActive(t.boxes);
  const add = (severity, message, id = '') => issues.push({ severity, message, id });
  const slots = new Map();
  for (const c of circuits) {
    const panel = tracePanel(c.panelId, t);
    if (!panel) add('error', `Circuit ${c.fn || c.id} has no valid panel`, `trace:circuit:${c.id}`);
    if (!c.fn || circuits.some(o => o !== c && o.fn === c.fn)) add('error', `Circuit identifier ${c.fn || '(blank)'} is missing or duplicated`, `trace:circuit:${c.id}`);
    const circuitSlots = traceCircuitSlots(c.slot, c.poles);
    if (!circuitSlots) add('error', `${c.fn}: enter valid panel slot(s)`, `trace:circuit:${c.id}`);
    else {
      for (const slot of circuitSlots) {
        const key = `${c.panelId}:${slot}`;
        if (slots.has(key)) add('error', `${c.fn}: panel slot ${slot} overlaps ${slots.get(key)}`, `trace:circuit:${c.id}`);
        else slots.set(key, c.fn);
      }
    }
  }
  const byId = new Map(devices.map(d => [d.id, d]));
  const next = new Map();
  for (const d of devices) {
    if (!traceCircuit(d.circuitId, t)) add('error', `Device ${d.tag || d.id} has no valid circuit`, `trace:device:${d.id}`);
    if (d.roomId && (!t.rooms[d.roomId] || t.rooms[d.roomId].deleted)) add('error', `Device ${d.tag || d.id} refers to a missing room`, `trace:device:${d.id}`);
    const loadVA = d.details && d.details.loadVA;
    if (loadVA !== undefined && loadVA !== null && loadVA !== '' &&
      (!Number.isFinite(Number(loadVA)) || Number(loadVA) < 0)) {
      add('error', `Device ${d.tag || d.id} has an invalid observed load`, `trace:device:${d.id}`);
    }
    if (d.feed && d.feed.sourceType === 'device') {
      const source = byId.get(d.feed.sourceId);
      if (!source || source.id === d.id) add('error', `Device ${d.tag || d.id} has a missing or self feed reference`, `trace:device:${d.id}`);
      else if (source.circuitId !== d.circuitId) add('error', `Device ${d.tag || d.id} has a cross-circuit feed`, `trace:device:${d.id}`);
      else next.set(d.id, source.id);
    } else if (d.feed && d.feed.sourceType === 'panel') {
      const circuit = traceCircuit(d.circuitId, t);
      const panel = tracePanel(d.feed.sourceId, t);
      if (!panel || !circuit || panel.id !== circuit.panelId) {
        add('error', `Device ${d.tag || d.id} refers to a missing or mismatched panel feed`, `trace:device:${d.id}`);
      }
    } else if (d.feed && d.feed.sourceType === 'unknown' && d.feed.sourceId) {
      add('error', `Device ${d.tag || d.id} has a source ID on an unknown feed`, `trace:device:${d.id}`);
    } else if (d.feed && !['unknown', 'panel'].includes(d.feed.sourceType)) {
      add('error', `Device ${d.tag || d.id} has an invalid feed source type`, `trace:device:${d.id}`);
    }
    if (d.boxId && (!t.boxes[d.boxId] || t.boxes[d.boxId].deleted || !(t.boxes[d.boxId].members || []).includes(d.id))) {
      add('error', `Device ${d.tag || d.id} has inconsistent shared-box membership`, `trace:device:${d.id}`);
    }
    const control = d.control || {};
    for (const id of [control.switchId, control.travelerFromId, control.travelerToId].filter(Boolean)) {
      const linked = byId.get(id);
      if (!linked) add('error', `Device ${d.tag || d.id} has a missing control reference`, `trace:device:${d.id}`);
      else if (linked.circuitId !== d.circuitId) add('error', `Device ${d.tag || d.id} has a cross-circuit control reference`, `trace:device:${d.id}`);
    }
    for (const conductor of control.conductors || []) {
      const source = byId.get(conductor.fromId), target = byId.get(conductor.toId);
      if (!source || !target || source.id === target.id) {
        add('error', `Device ${d.tag || d.id} has an invalid control conductor endpoint`, `trace:device:${d.id}`);
        continue;
      }
      if (source.circuitId !== d.circuitId || target.circuitId !== d.circuitId) {
        add('error', `Device ${d.tag || d.id} has a cross-circuit control conductor`, `trace:device:${d.id}`);
        continue;
      }
      const sourcePorts = ((SYM[TRACE_MAP[source.type]] || {}).conns || []).map(c => c[2]);
      const targetPorts = ((SYM[TRACE_MAP[target.type]] || {}).conns || []).map(c => c[2]);
      if (!conductor.fromPort || !sourcePorts.includes(conductor.fromPort) ||
        !conductor.toPort || !targetPorts.includes(conductor.toPort)) {
        add('warning', `Device ${d.tag || d.id} has an unmapped control terminal`, `trace:device:${d.id}`);
      }
    }
  }
  for (const b of boxes) for (const id of b.members || []) {
    const d = byId.get(id);
    if (!d || d.boxId !== b.id) add('error', `Shared box ${b.name || b.id} has inconsistent membership`, `trace:box:${b.id}`);
  }
  const done = new Set(), active = new Set();
  const visit = id => {
    if (active.has(id)) { add('error', `Supply cycle includes device ${byId.get(id).tag || id}`, `trace:device:${id}`); return; }
    if (done.has(id)) return;
    active.add(id); if (next.has(id)) visit(next.get(id)); active.delete(id); done.add(id);
  };
  for (const id of byId.keys()) visit(id);
  return issues;
}

function traceScopeKey() {
  const owner = host.user && host.user.id || 'local';
  const project = host.srv && host.srv.id || (filePath || 'workspace');
  return `${owner}:${project}`;
}
function traceDatabase() {
  if (!window.indexedDB) return Promise.reject(new Error('This browser does not support durable offline trace storage.'));
  if (!traceDbPromise) traceDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open('openschem-trace-v1', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('queues')) db.createObjectStore('queues', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open offline trace storage.'));
  });
  return traceDbPromise;
}
async function traceDbGet(store, key) {
  const db = await traceDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly'), req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error || new Error('Could not read offline trace storage.'));
  });
}
async function traceDbPut(store, value) {
  const db = await traceDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save offline trace data.'));
    tx.onabort = () => reject(tx.error || new Error('Offline trace storage quota was exceeded.'));
  });
}
async function traceDbDelete(store, key) {
  const db = await traceDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not clear offline trace storage.'));
  });
}
async function traceDbClearCache(queueKey, projectKey) {
  const db = await traceDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['queues', 'projects'], 'readwrite');
    tx.objectStore('queues').delete(queueKey);
    if (projectKey) tx.objectStore('projects').delete(projectKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not clear offline trace storage.'));
    tx.onabort = () => reject(tx.error || new Error('Could not clear offline trace storage.'));
  });
}
async function traceCacheProject(id, project, content) {
  if (!host.user || !id) return;
  await traceDbPut('projects', {
    key: `${host.user.id}:${id}`, project, content,
    traceState: clone(traceRemoteState || P.trace), cachedAt: Date.now(),
  });
}
async function traceCachedProject(id) {
  if (!host.user || !id) return null;
  const cached = await traceDbGet('projects', `${host.user.id}:${id}`);
  traceCachedRemoteState = cached && cached.traceState ? { projectId: id, state: clone(cached.traceState) } : null;
  return cached;
}
async function traceLoadQueue(preserve = []) {
  const item = await traceDbGet('queues', traceScopeKey());
  traceOps = [...new Map([...(item && Array.isArray(item.ops) ? item.ops : []), ...preserve]
    .map(op => [op.id, op])).values()];
}
async function traceSaveQueue() {
  const key = traceScopeKey();
  if (traceOps.length) await traceDbPut('queues', { key, ops: traceOps, updatedAt: Date.now() });
  else await traceDbDelete('queues', key);
}
function traceReplayOps(ops) {
  for (const op of ops) {
    const map = traceMap(P.trace, op.recordType); if (!map) continue;
    if (op.recordType === 'generation') {
      if (op.kind === 'delete') delete map[op.recordId];
      else if (op.fields && op.fields.snapshot) map[op.recordId] = op.fields.snapshot.value;
      continue;
    }
    if (op.kind === 'delete') { if (map[op.recordId]) map[op.recordId].deleted = true; continue; }
    if (!map[op.recordId]) map[op.recordId] = { id: op.recordId };
    if (op.kind === 'restore') map[op.recordId].deleted = false;
    for (const [k, change] of Object.entries(op.fields || {})) map[op.recordId][k] = change.value;
    for (const [id, data] of Object.entries(op.attachments || {})) P.assets[id] = data;
  }
  traceEnsureNativeStubs(P);
}
function traceMakeOperation(kind, type, id, fields, before, attachments, removeAttachments) {
  const pending = traceOps.filter(op => op.recordType === type && op.recordId === id);
  const recordRevision = Number(P.trace.recordRevisions[type] && P.trace.recordRevisions[type][id] && P.trace.recordRevisions[type][id].revision) || 0;
  const patch = {};
  for (const [k, value] of Object.entries(fields || {})) {
    const fieldRevision = Number(P.trace.fieldRevisions[type] && P.trace.fieldRevisions[type][id] && P.trace.fieldRevisions[type][id][k]) || 0;
    const clean = list => k === 'photos' && Array.isArray(list) ? list.map(photo => { const copy = { ...photo }; delete copy.status; return copy; }) : list;
    patch[k] = { base: clean(before && before[k] !== undefined ? before[k] : null),
      baseFieldRevision: fieldRevision + pending.filter(op => op.fields && op.fields[k]).length, value: clean(value) };
  }
  const op = { id: traceId(), baseRevision: (P.trace.revision || 0) + traceOps.length,
    baseRecordRevision: recordRevision + pending.length, kind, recordType: type, recordId: id, fields: patch };
  if (attachments && Object.keys(attachments).length) op.attachments = attachments;
  if (removeAttachments && removeAttachments.length) op.removeAttachments = removeAttachments;
  return op;
}
function tracePhotoStatus(photo) {
  if (traceOps.some(op => op.attachments && Object.prototype.hasOwnProperty.call(op.attachments, photo.asset))) return 'pending';
  return P.assets[photo.asset] ? 'available' : 'missing';
}
function traceEdit(type, id, fields, attachments, removeAttachments) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const map = traceMap(P.trace, type), before = map[id];
  if (!before || before.deleted) return;
  const op = traceMakeOperation('update', type, id, fields, clone(before), attachments, removeAttachments);
  Object.assign(before, fields);
  if (type === 'room' && ('name' in fields || 'area' in fields)) {
    traceUpdateLinkedFloorRooms(before);
    traceAssociateMatchingFloorRooms(before);
  }
  for (const [asset, data] of Object.entries(attachments || {})) P.assets[asset] = data;
  traceApplyEdit(op);
}
function traceCreate(type, record) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const id = record.id || traceId();
  const value = Object.assign({ id }, record);
  const op = traceMakeOperation('create', type, id, value, null);
  traceMap(P.trace, type)[id] = value;
  traceApplyEdit(op);
  if (type === 'room') traceAssociateMatchingFloorRooms(value);
  return id;
}
function traceDelete(type, id) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const rec = traceMap(P.trace, type)[id];
  if (!rec || rec.deleted) return;
  const op = traceMakeOperation('delete', type, id, {}, clone(rec));
  rec.deleted = true;
  traceApplyEdit(op);
  if (type === 'device') {
    P.pool = P.pool.filter(it => it.id !== rec.nativeId);
    for (const lv of P.levels || []) lv.places = lv.places.filter(pl => pl.item !== rec.nativeId);
  } else if (type === 'box') {
    P.pool = P.pool.filter(it => it.id !== rec.nativeId);
    for (const lv of P.levels || []) lv.places = lv.places.filter(pl => pl.item !== rec.nativeId);
  }
}
function traceCanEdit() {
  return !host.has || !!(host.srv && host.srv.access !== 'view');
}
function traceApplyEdit(op) {
  traceEnsureNativeStubs(P);
  const invalid = traceValidate().filter(x => x.severity === 'error');
  if (invalid.length && traceVisible) traceSyncMessage = invalid.map(x => x.message).join('; ');
  if (host.has && host.srv && host.srv.id) {
    traceOps.push(op);
    traceOpsScope = traceScopeKey();
    traceSaveQueue().then(() => {
      traceSyncState = navigator.onLine ? 'pending' : 'offline';
      traceRender();
      if (navigator.onLine) traceSync();
    }).catch(e => { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); });
  } else {
    P.trace.revision = (P.trace.revision || 0) + 1;
    markDirty(); render();
  }
  traceRender();
}
function traceQueueGeneration(circuitId, before) {
  if (!host.has || !host.srv || !host.srv.id) return;
  const after = clone(P.trace.generation[circuitId]);
  const op = traceMakeGenerationOperation(circuitId, before, after);
  traceOps.push(op);
  traceSaveGenerationQueue();
}
function traceMakeGenerationOperation(circuitId, before, after) {
  const hadBefore = before !== null && before !== undefined;
  const hasAfter = after !== null && after !== undefined;
  const kind = !hasAfter ? 'delete' : hadBefore ? 'update' : 'create';
  return traceMakeOperation(kind, 'generation', circuitId,
    { snapshot: hasAfter ? clone(after) : null }, hadBefore ? { snapshot: clone(before) } : null);
}
function traceSaveGenerationQueue() {
  traceSaveQueue().then(() => {
    traceSyncState = navigator.onLine ? 'pending' : 'offline';
    traceRender();
    if (navigator.onLine) traceSync();
  }).catch(e => { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); });
}
function traceGenerationStateRestored(before, after) {
  if (!host.has || !host.srv || !host.srv.id) return;
  const previous = before.generation || {}, desired = after.generation || {};
  const ids = [...new Set([...Object.keys(previous), ...Object.keys(desired)])]
    .filter(id => JSON.stringify(previous[id] || null) !== JSON.stringify(desired[id] || null));
  if (!ids.length) return;

  if (traceSyncBusy) {
    for (const id of ids) traceOps.push(traceMakeGenerationOperation(id, previous[id], desired[id]));
    traceOpsScope = traceScopeKey();
    traceReplayOps(traceOps);
    traceSaveGenerationQueue();
    return;
  }

  const remote = traceRemoteState;
  if (remote) {
    after.revision = remote.revision;
    after.fieldRevisions = { ...after.fieldRevisions, generation: clone(remote.fieldRevisions.generation || {}) };
    after.recordRevisions = { ...after.recordRevisions, generation: clone(remote.recordRevisions.generation || {}) };
    after.generation = clone(remote.generation || {});
  } else {
    after.revision = before.revision;
    after.fieldRevisions = { ...after.fieldRevisions, generation: clone(before.fieldRevisions && before.fieldRevisions.generation || {}) };
    after.recordRevisions = { ...after.recordRevisions, generation: clone(before.recordRevisions && before.recordRevisions.generation || {}) };
  }

  for (const id of ids) {
    const pending = traceOps.filter(op => op.recordType === 'generation' && op.recordId === id);
    const first = pending[0];
    let base = remote ? remote.generation[id] : first
      ? first.kind === 'create' ? undefined : first.fields.snapshot.base
      : previous[id];
    traceOps = traceOps.filter(op => op.recordType !== 'generation' || op.recordId !== id);
    const next = desired[id];
    if (JSON.stringify(base || null) === JSON.stringify(next || null)) continue;
    const op = traceMakeGenerationOperation(id, base, next);
    if (!remote && first) {
      op.baseRecordRevision = first.baseRecordRevision;
      op.fields.snapshot.baseFieldRevision = first.fields.snapshot.baseFieldRevision || 0;
    }
    traceOps.push(op);
    traceOpsScope = traceScopeKey();
    if (next === undefined) delete after.generation[id];
    else after.generation[id] = clone(next);
  }
  traceReplayOps(traceOps);
  traceSaveGenerationQueue();
}

async function traceSync(force = false) {
  if (!host.has || !host.srv || !host.srv.id || traceSyncBusy) return;
  if (!navigator.onLine) { traceSyncState = 'offline'; traceRender(true); return; }
  if (!traceOps.length && traceSyncState === 'saved' && !force) return;
  traceSyncBusy = true; traceSyncState = 'syncing'; traceSyncMessage = ''; traceRender(true);
  try {
    const before = P.trace.revision || 0;
    const remote = await api('GET', `/api/projects/${encodeURIComponent(host.srv.id)}/trace`);
    P.trace = clone(remote.trace);
    traceRemoteState = clone(remote.trace);
    traceReplayOps(traceOps);
    traceMergeRemoteAssets(remote);
    const importedPanels = traceImportPanels(P);
    const imported = traceImportCircuits(P);
    traceQueueNativeImports({ panel: [...importedPanels, ...imported.panels], circuit: imported.circuits });
    traceImportChanged = false;
    if (traceOps.length) {
      const result = await api('POST', `/api/projects/${encodeURIComponent(host.srv.id)}/trace/ops`, { operations: traceOps });
      const accepted = new Set((result.results || []).filter(r => r.accepted).map(r => r.id));
      traceOps = traceOps.filter(op => !accepted.has(op.id));
      traceConflicts = (result.results || []).filter(r => r.conflict).map(r => ({ operation: traceOps.find(o => o.id === r.id) || r.operation, details: r.conflict }));
      P.trace = clone(result.trace);
      traceRemoteState = clone(result.trace);
      traceMergeRemoteAssets(result);
      traceReplayOps(traceOps);
      await traceSaveQueue();
    }
    traceEnsureNativeStubs(P);
    traceSyncState = traceConflicts.length ? 'conflict' : traceOps.length ? 'pending' : 'saved';
    if ((P.trace.revision || 0) > before) {
      if (traceVisible) traceSyncMessage = 'Trace records changed on another device. This does not change your schematic edits.';
      else traceShowUpdateNotice();
    }
    if (filePath && host.srv) await traceCacheProject(host.srv.id, host.srv, projectJSON());
  } catch (e) {
    traceReplayOps(traceOps);
    traceSyncState = 'error';
    traceSyncMessage = e.message || 'Trace synchronization failed. Your local changes are still queued.';
  } finally {
    traceSyncBusy = false;
    traceRender(true);
    if (typeof render === 'function') render();
  }
}

function traceStatusText() {
  const n = traceOps.length;
  if (traceConflicts.length) return `${traceConflicts.length} conflict(s) need a choice`;
  if (traceSyncState === 'offline') return `${n} unsynced change(s), offline`;
  if (traceSyncState === 'syncing') return 'Syncing trace changes...';
  if (traceSyncState === 'pending') return `${n} change(s) waiting to sync`;
  if (traceSyncState === 'error') return traceSyncMessage || 'Sync failed; changes remain on this device';
  return host.has && host.srv ? 'Trace changes saved on the server' : dirty ? 'Changes saved in this project, not to disk yet' : 'Trace is saved';
}

function traceCreatePanel(tag) {
  const normalized = String(tag || 'PNL1').trim();
  if (!normalized || traceActive(P.trace.panels).some(p => p.tag.toLowerCase() === normalized.toLowerCase())) {
    flash('Panel tag is blank or already in use.');
    return '';
  }
  const id = traceId();
  return traceCreate('panel', { id, name: normalized === 'PNL1' ? 'Main panel' : normalized, tag: normalized, nativeId: traceNewNativeId('panel', id) });
}
function traceCircuitSlotConflict(c, panelOverride = null) {
  const candidateSlots = traceCircuitSlots(c.slot, c.poles);
  if (!candidateSlots) return 'Enter valid panel slot(s), separated by commas for a two-pole breaker.';
  const panel = tracePanel(c.panelId) || panelOverride;
  if (!panel) return 'Select a valid panel.';
  for (const other of traceActive(P.trace.circuits)) {
    if (other.id === c.id || other.panelId !== c.panelId || !other.slot) continue;
    const otherSlots = traceCircuitSlots(other.slot, other.poles);
    if (otherSlots && candidateSlots.some(slot => otherSlots.includes(slot))) return `Slot ${candidateSlots.join(',')} overlaps ${other.fn}.`;
  }
  const breakers = [...(P.pages || []).flatMap(pg => pg.items || []), ...(P.pool || [])];
  for (const it of breakers) {
    if (!SYM[it.sym] || !SYM[it.sym].brk || it.id === c.breakerId) continue;
    if (it.panel && it.panel !== panel.tag) continue;
    const otherSlots = traceCircuitSlots(it.slot, SYM[it.sym].poles || 1);
    if (it.fn === c.fn && it.slot === c.slot) continue;
    if (it.fn === c.fn) return `${c.fn} is already assigned to another breaker.`;
    if (otherSlots && candidateSlots.some(slot => otherSlots.includes(slot))) {
      return `Slot ${candidateSlots.join(',')} overlaps existing breaker ${it.tag || it.fn || ''}.`;
    }
  }
  return '';
}
function traceMoveDevice(id, circuitId, fields) {
  if (!traceCanEdit()) return 'This project is read-only.';
  const d = traceDevice(id), target = traceCircuit(circuitId);
  if (!d || !target) return 'Select an existing target circuit.';
  const incoming = d.feed || {};
  const source = incoming.sourceType === 'device' ? traceDevice(incoming.sourceId) : null;
  if (source && source.circuitId !== circuitId) fields.feed = { ...incoming, sourceType: 'unknown', sourceId: '' };
  else if (incoming.sourceType === 'panel') fields.feed = { ...incoming, sourceId: target.panelId };
  const dependents = traceActive(P.trace.devices).filter(x => x.feed && x.feed.sourceType === 'device' && x.feed.sourceId === id && x.circuitId !== circuitId);
  const controls = traceActive(P.trace.devices).filter(x => [x.control && x.control.switchId, x.control && x.control.travelerFromId, x.control && x.control.travelerToId].includes(id) && x.circuitId !== circuitId);
  const links = [...new Set([...dependents, ...controls])];
  if (links.length && !confirm(`Move this device to ${target.fn}?\n\n${links.map(x => {
    const changes = [];
    if (dependents.includes(x)) changes.push('feed becomes unknown');
    if (controls.includes(x)) changes.push('control link is removed');
    return `${x.tag || traceTypeName(x.type)}: ${changes.join('; ')}`;
  }).join('\n')}`)) return 'Move cancelled.';
  traceEdit('device', id, fields);
  for (const child of dependents) traceEdit('device', child.id, { feed: { ...child.feed, sourceType: 'unknown', sourceId: '' } });
  for (const child of controls) {
    const control = { ...child.control };
    for (const key of ['switchId', 'travelerFromId', 'travelerToId']) if (control[key] === id) control[key] = '';
    traceEdit('device', child.id, { control });
  }
  return '';
}
function traceMoveDialog(id) {
  const d = traceDevice(id); if (!d) return;
  const options = traceActive(P.trace.circuits).filter(c => c.id !== d.circuitId).map(c => [c.id, `${c.fn} · ${c.description || 'Circuit'}`]);
  if (!options.length) return flash('No other circuit is available.');
  dialog('Move device to another circuit', [['circuitId', 'Target circuit', options[0][0], 'select', options]], v => {
    const err = traceMoveDevice(id, v.circuitId, { circuitId: v.circuitId });
    if (err) flash(err);
    traceRender();
  }, 'Move', '<div class="note">Dependent feeds and controls are reviewed before the device moves. Any cross-circuit relationship that cannot remain valid is left unknown or unlinked.</div>');
}
function traceDeleteDevice(id, confirmUser = true) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const d = traceDevice(id); if (!d) return;
  const children = traceActive(P.trace.devices).filter(x => x.feed && x.feed.sourceType === 'device' && x.feed.sourceId === id);
  const controlUsers = traceActive(P.trace.devices).filter(x => [x.control && x.control.switchId, x.control && x.control.travelerFromId, x.control && x.control.travelerToId].includes(id));
  const box = traceBox(d.boxId);
  const impacts = [];
  if (children.length) impacts.push(`${children.map(x => x.tag || traceTypeName(x.type)).join(', ')} feed(s) become unknown`);
  if (controlUsers.length) impacts.push(`${controlUsers.map(x => x.tag || traceTypeName(x.type)).join(', ')} control link(s) are removed`);
  if (box) impacts.push(`${box.name || 'Shared box'} membership is updated`);
  if (P.trace.generation[d.circuitId]) impacts.push('Generated schematic content remains until you explicitly reconcile it');
  if (confirmUser && !confirm(`Delete ${d.tag || traceTypeName(d.type)}?\n\n${impacts.length ? impacts.join('\n') : 'This removes only its trace record.'}`)) return;
  for (const child of children) traceEdit('device', child.id, { feed: { ...child.feed, sourceType: 'unknown', sourceId: '' } });
  for (const child of controlUsers) {
    const control = { ...child.control };
    for (const key of ['switchId', 'travelerFromId', 'travelerToId']) if (control[key] === id) control[key] = '';
    traceEdit('device', child.id, { control });
  }
  if (box) {
    const members = (box.members || []).filter(x => x !== id);
    if (members.length) traceEdit('box', box.id, { members });
    else traceDelete('box', box.id);
  }
  const photoAssets = (d.photos || []).map(p => p.asset).filter(a => a && a.startsWith('trace-photo-'));
  for (const asset of photoAssets) delete P.assets[asset];
  const op = traceMakeOperation('delete', 'device', id, {}, clone(d), null, photoAssets);
  traceMap(P.trace, 'device')[id].deleted = true;
  traceApplyEdit(op);
  P.pool = P.pool.filter(it => it.id !== d.nativeId);
  for (const lv of P.levels || []) lv.places = lv.places.filter(pl => pl.item !== d.nativeId);
}
function traceDeleteCircuit(id) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const c = traceCircuit(id); if (!c) return;
  const devices = traceActive(P.trace.devices).filter(d => d.circuitId === id);
  if (!confirm(`Delete ${c.fn} and its ${devices.length} trace device(s)?\n\nGenerated schematic objects are retained and marked for reconciliation.`)) return;
  for (const d of devices) traceDeleteDevice(d.id, false);
  traceDelete('circuit', id);
}
function traceEditRoom(id) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const room = P.trace.rooms[id]; if (!room || room.deleted) return;
  dialog('Edit room', [['name', 'Room name', room.name], ['area', 'Floor / area', room.area || '']], v => {
    const duplicate = traceActive(P.trace.rooms).some(r => r.id !== id && r.name.toLowerCase() === v.name.toLowerCase() && (r.area || '').toLowerCase() === v.area.toLowerCase());
    if (duplicate) return flash('That room already exists in this area.');
    traceEdit('room', id, { name: v.name.trim(), area: v.area.trim() });
    traceRender();
  }, 'Save');
}
function traceDeleteRoom(id) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const room = P.trace.rooms[id]; if (!room || room.deleted) return;
  const linked = traceActive(P.trace.devices).filter(d => d.roomId === id);
  const options = [['', 'Leave devices unassigned'], ...traceActive(P.trace.rooms).filter(r => r.id !== id).map(r => [r.id, [r.area, r.name].filter(Boolean).join(' · ')])];
  if (!confirm(`Remove ${room.name}?\n\n${linked.length} linked device(s) will be reassigned to the selected room or left explicitly unassigned.`)) return;
  dialog('Reassign room devices', [['roomId', 'New room for linked devices', '', 'select', options]], v => {
    for (const d of linked) traceEdit('device', d.id, { roomId: v.roomId || '' });
    traceDelete('room', id);
    traceRender();
  }, 'Remove room');
}
function traceMoveOrder(id, direction) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const d = traceDevice(id); if (!d) return;
  const list = traceActive(P.trace.devices).filter(x => x.circuitId === d.circuitId).sort((a, b) => (a.order || 0) - (b.order || 0) || natCmp(a.tag, b.tag));
  const i = list.findIndex(x => x.id === id), other = list[i + direction]; if (!other) return;
  const dOrder = d.order || 0, otherOrder = other.order || 0;
  traceEdit('device', d.id, { order: otherOrder });
  traceEdit('device', other.id, { order: dOrder });
}
function traceShareBox(id) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const d = traceDevice(id); if (!d) return;
  const existing = traceBox(d.boxId);
  const candidates = traceActive(P.trace.devices).filter(x => x.id !== id && (!x.boxId || x.boxId === d.boxId));
  const members = new Set(existing && existing.members || [id]);
  const checks = candidates.map(x => `<label class="trace-member"><input type="checkbox" name="traceMember" value="${esc(x.id)}" ${members.has(x.id) ? 'checked' : ''}><span>${esc(x.tag || traceTypeName(x.type))} · ${esc((traceCircuit(x.circuitId) || {}).fn || '')} · ${esc(traceRoomName(x.roomId) || 'Unassigned')}</span></label>`).join('');
  dialog(existing ? 'Edit shared box' : 'Share a physical box', [
    ['name', 'Box name', existing && existing.name || 'Shared box'],
    ['location', 'Location note', existing && existing.location || d.location || ''],
    ['gangCount', 'Gang count', String(existing && existing.gangCount || Math.max(2, members.size)), 'number', null, 'min="1" max="12"'],
  ], v => {
    const selected = [id, ...[...$('#dlgbody').querySelectorAll('input[name=traceMember]:checked')].map(x => x.value)];
    if (new Set(selected).size < 2) {
      if (!existing) return flash('Select at least one other device to share a box.');
      for (const member of existing.members || []) if (!selected.includes(member)) {
        const x = traceDevice(member); if (x) traceEdit('device', x.id, { boxId: '' });
      }
      traceEdit('box', existing.id, { members: selected });
      traceRender();
      return flash('Device unlinked. The remaining box and device records are preserved.');
    }
    let boxId = existing && existing.id;
    if (boxId) traceEdit('box', boxId, { name: v.name.trim() || 'Shared box', location: v.location.trim(), gangCount: Math.max(1, Number(v.gangCount) || selected.length), members: selected });
    else boxId = traceCreate('box', { name: v.name.trim() || 'Shared box', location: v.location.trim(), gangCount: Math.max(1, Number(v.gangCount) || selected.length), members: selected, roomId: d.roomId || '', nativeId: traceNewNativeId('box', traceId()) });
    for (const member of selected) { const x = traceDevice(member); if (x && x.boxId !== boxId) traceEdit('device', member, { boxId }); }
    if (existing) for (const member of existing.members || []) if (!selected.includes(member)) { const x = traceDevice(member); if (x) traceEdit('device', member, { boxId: '' }); }
    traceRender();
  }, 'Save', `<div class="note">Membership is physical only. It never creates an electrical connection.</div><div class="trace-members">${checks || '<p class="note">No other devices can be added.</p>'}</div>`);
  const gang = $('#dlgbody input[name=gangCount]');
  if (gang) { gang.type = 'number'; gang.min = '1'; gang.max = '12'; }
}
function traceResolveConflict(index, keepLocal) {
  const c = traceConflicts[index]; if (!c) return;
  if (keepLocal && (c.details || []).some(x => x.field === 'topology')) {
    return flash('This relationship creates invalid topology and cannot be kept. Use server values, then edit the feed to a valid source.');
  }
  const op = c.operation;
  if (!op) return flash('Conflict details are missing. Sync again before resolving.');
  if (traceRemoteState) P.trace = clone(traceRemoteState);
  traceConflicts.splice(index, 1);
  const original = traceOps.find(x => x.id === op.id);
  if (original) traceOps = traceOps.filter(x => x.id !== op.id);
  if (keepLocal && original) {
    const map = traceMap(P.trace, original.recordType), current = map && map[original.recordId];
    if (original.kind === 'delete') {
      if (current && (original.recordType === 'generation' || !current.deleted)) traceOps.push({ ...original, id: traceId(), baseRevision: P.trace.revision || 0,
        baseRecordRevision: Number(P.trace.recordRevisions[original.recordType] && P.trace.recordRevisions[original.recordType][original.recordId] && P.trace.recordRevisions[original.recordType][original.recordId].revision) || 0 });
    } else if (current && (!current.deleted || original.recordType === 'generation')) {
      const fields = {};
      for (const [field, change] of Object.entries(original.fields || {})) {
        const fieldRevisions = P.trace.fieldRevisions[original.recordType] && P.trace.fieldRevisions[original.recordType][original.recordId] || {};
        fields[field] = { base: original.recordType === 'generation' ? current : current[field] === undefined ? null : current[field],
          baseFieldRevision: Number(fieldRevisions[field]) || 0, value: change.value };
      }
      traceOps.push({ ...original, id: traceId(), baseRevision: P.trace.revision || 0,
        baseRecordRevision: Number(P.trace.recordRevisions[original.recordType] && P.trace.recordRevisions[original.recordType][original.recordId] && P.trace.recordRevisions[original.recordType][original.recordId].revision) || 0,
        kind: 'update', fields });
    } else if (current && current.deleted) {
      const fields = {};
      for (const [field, change] of Object.entries(original.fields || {})) {
        const fieldRevisions = P.trace.fieldRevisions[original.recordType] && P.trace.fieldRevisions[original.recordType][original.recordId] || {};
        fields[field] = { base: current[field] === undefined ? null : current[field],
         baseFieldRevision: Number(fieldRevisions[field]) || 0, value: change.value };
      }
      traceOps.push({ ...original, id: traceId(), baseRevision: P.trace.revision || 0,
        baseRecordRevision: Number(P.trace.recordRevisions[original.recordType] && P.trace.recordRevisions[original.recordType][original.recordId] && P.trace.recordRevisions[original.recordType][original.recordId].revision) || 0,
        kind: 'restore', fields });
    } else {
      traceSyncMessage = 'The record no longer exists on the server. Create a new record instead of overwriting it.';
    }
  }
  traceReplayOps(traceOps);
  traceSaveQueue().then(() => { traceSyncState = traceOps.length ? 'pending' : 'saved'; traceRender(); if (navigator.onLine) traceSync(); })
    .catch(e => { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); });
}
async function traceClearCache() {
  if (traceOps.length && !confirm(`Discard ${traceOps.length} unsynced trace operation(s) on this device? This cannot be undone.`)) return;
  try {
    let remoteState = traceRemoteState && clone(traceRemoteState), response = null;
    if (host.srv && host.srv.id && navigator.onLine) {
      response = await api('GET', `/api/projects/${encodeURIComponent(host.srv.id)}/trace`);
      remoteState = clone(response.trace);
    }
    if (traceOps.length && !remoteState) {
      throw new Error('The saved trace is not available on this device. Reconnect before discarding pending changes.');
    }
    const projectKey = host.user && host.srv && host.srv.id ? `${host.user.id}:${host.srv.id}` : '';
    await traceDbClearCache(traceScopeKey(), projectKey);
    if (remoteState) {
      const active = (records, id) => records && records[id] && !records[id].deleted;
      P.pool = (P.pool || []).filter(it =>
        !(it.tracePanelId && !active(remoteState.panels, it.tracePanelId)) &&
        !(it.traceCircuitId && !active(remoteState.circuits, it.traceCircuitId)) &&
        !(it.traceId && !active(remoteState.devices, it.traceId)) &&
        !(it.traceBoxId && !active(remoteState.boxes, it.traceBoxId)));
      P.trace = remoteState;
      traceRemoteState = clone(remoteState);
    }
    traceOps = []; traceOpsScope = traceScopeKey(); traceConflicts = [];
    traceReplayOps([]);
    traceMergeRemoteAssets(response || {});
    traceSyncState = 'saved'; traceSyncMessage = 'This device’s trace cache was cleared.';
  } catch (e) { traceSyncState = 'error'; traceSyncMessage = e.message; }
  traceRender();
}

async function traceAddPhotos(deviceId, files) {
  const d = traceDevice(deviceId);
  if (!d || !traceCanEdit()) return flash('Save the device first and confirm edit access before adding photos.');
  const attachments = {}, photos = [...(d.photos || [])];
  try {
    for (const file of [...files]) {
      if (!file.type || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) throw new Error(`${file.name || 'File'} is not a supported image.`);
      let bitmap;
      try { bitmap = await createImageBitmap(file); } catch { throw new Error(`${file.name || 'Image'} could not be decoded.`); }
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      let data = canvas.toDataURL('image/jpeg', 0.84);
      if (data.length > 1_300_000) data = canvas.toDataURL('image/jpeg', 0.68);
      if (data.length > 1_500_000) throw new Error(`${file.name || 'Image'} is too large after compression.`);
      const id = `trace-photo-${traceId()}`;
      const size = Math.floor((data.length - data.indexOf(',') - 1) * 0.75);
      attachments[id] = data;
      photos.push({ id: traceId(), asset: id, name: String(file.name || 'Device photo').slice(0, 120), size });
    }
    traceEdit('device', deviceId, { photos }, attachments);
    traceRender();
    if (!traceVisible && typeof renderProps === 'function') renderProps();
  } catch (e) { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); }
}
function traceRemovePhoto(deviceId, photoId) {
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const d = traceDevice(deviceId); if (!d) return;
  const photo = (d.photos || []).find(p => p.id === photoId); if (!photo) return;
  if (!confirm(`Remove photo ${photo.name || ''}?`)) return;
  const photos = d.photos.filter(p => p.id !== photoId);
  const remove = [photo.asset].filter(a => a && a.startsWith('trace-photo-'));
  for (const asset of remove) delete P.assets[asset];
  traceEdit('device', deviceId, { photos }, {}, remove);
  traceRender();
}

function traceCircuitFingerprint(circuitId) {
  const c = traceCircuit(circuitId);
  const devices = traceActive(P.trace.devices).filter(d => d.circuitId === circuitId).sort((a, b) => a.id.localeCompare(b.id));
  const rooms = [...new Set(devices.map(d => d.roomId).filter(Boolean))].sort().map(id => {
    const r = P.trace.rooms[id]; return r && !r.deleted ? [id, r.name, r.area] : [id, null];
  });
  const boxes = [...new Set(devices.map(d => d.boxId).filter(Boolean))].sort().map(id => {
    const b = P.trace.boxes[id]; return b && !b.deleted ? [id, b.name, b.gangCount, b.members] : [id, null];
  });
  return JSON.stringify([c, devices, rooms, boxes]);
}
function traceDeviceOrder(circuitId) {
  const devices = traceActive(P.trace.devices).filter(d => d.circuitId === circuitId);
  const children = new Map(), roots = [];
  for (const d of devices) {
    const src = d.feed && d.feed.sourceType === 'device' ? traceDevice(d.feed.sourceId) : null;
    if (src && src.circuitId === circuitId) {
      if (!children.has(src.id)) children.set(src.id, []);
      children.get(src.id).push(d);
    } else roots.push(d);
  }
  const cmp = (a, b) => (a.order || 0) - (b.order || 0) || natCmp(a.tag, b.tag) || a.id.localeCompare(b.id);
  roots.sort(cmp); for (const list of children.values()) list.sort(cmp);
  const out = [], seen = new Set();
  const walk = d => { if (seen.has(d.id)) return; seen.add(d.id); out.push(d); for (const child of children.get(d.id) || []) walk(child); };
  for (const root of roots) walk(root);
  for (const d of devices.sort(cmp)) walk(d);
  return out;
}
function traceNativeItem(kind, record, page, x, y) {
  const found = findItem(kind === 'circuit' ? record.breakerId : record.nativeId);
  if (found && found.pg) return null;
  const src = traceNativeObject(kind, record, P.trace, P);
  let it = src || (found && found.it);
  if (!it) return null;
  P.pool = P.pool.filter(x => x.id !== it.id);
  it.x = x; it.y = y; it.traceGeneratedBy = page.traceCircuitId;
  if (kind === 'device') { it.traceId = record.id; it.fn = (traceCircuit(record.circuitId) || {}).fn || ''; it.loc = traceRoomName(record.roomId) || record.location || ''; it.tag = record.tag || it.tag; }
  if (kind === 'circuit') {
    it.traceCircuitId = record.id;
    it.fn = record.fn; it.slot = String(record.slot || ''); it.amps = String(record.amps || '15');
    it.panel = (tracePanel(record.panelId) || {}).tag || it.panel;
    it.desc = record.description || it.desc;
  }
  page.items.push(it);
  return it;
}
function tracePageNumber(circuitId) {
  const p = P.trace.generation[circuitId];
  const pages = p && p.pageIds ? p.pageIds.map(id => P.pages.find(pg => pg.id === id)).filter(Boolean) : [];
  const nums = pages.map(pg => Number(pg.tracePageNo || pg.num) || 0);
  if (nums.length) return Math.max(...nums) + 1;
  const existing = P.pages.filter(pg => !pg.kind && pg.fn === (traceCircuit(circuitId) || {}).fn).map(pg => Number(pg.num) || 0);
  return Math.max(0, ...existing) + 1;
}
function traceNewPage(circuit, number, size) {
  const pg = newPage(circuit.fn, '', String(number), number === 1 ? (circuit.description || `Circuit ${circuit.fn}`) : `${circuit.description || `Circuit ${circuit.fn}`} (continued)`);
  pg.traceCircuitId = circuit.id; pg.tracePageNo = number; pg.tracePageLabel = `${circuit.fn}.${number}`; pg.traceGenerated = true;
  if (size) pg.size = size;
  P.pages.push(pg);
  return pg;
}
function traceAddMarker(pg, name, x, y, circuitId) {
  const it = { id: traceId(), sym: 'ip', x, y, rot: 0, fn: traceCircuit(circuitId).fn, loc: '', ipName: name, traceGeneratedBy: circuitId };
  pg.items.push(it);
  return it;
}
function traceHasPort(it, port) {
  const index = (it && it.cl || []).indexOf(port);
  return index >= 0 && !!connPts(it)[index];
}
function traceWirePath(pg, from, fromPort, to, toPort, conductor, circuitId, laneIndex) {
  const fromSym = from.sym, toSym = to.sym;
  const fromIndex = (from.cl || []).findIndex(x => x === fromPort);
  const toIndex = (to.cl || []).findIndex(x => x === toPort);
  if (fromIndex < 0 || toIndex < 0) return false;
  const fp = connPts(from)[fromIndex], tp = connPts(to)[toIndex];
  if (!fp || !tp) return false;
  const fconn = symConns(from)[fromIndex], tconn = symConns(to)[toIndex];
  const fdir0 = connDir(symBox(from), fconn[0], fconn[1]), tdir0 = connDir(symBox(to), tconn[0], tconn[1]);
  const [frx, fry] = xf(from, ...fdir0), [trx, try_] = xf(to, ...tdir0);
  const fdir = [Math.sign(frx), Math.sign(fry)], tdir = [Math.sign(trx), Math.sign(try_)];
  const escape = 6;
  const a = [r2(fp.x + fdir[0] * escape), r2(fp.y + fdir[1] * escape)];
  const b = [r2(tp.x + tdir[0] * escape), r2(tp.y + tdir[1] * escape)];
  const sheet = sheetOf(pg), laneX = traceWireLaneX(sheet, laneIndex);
  if (laneX === null || laneX < Math.max(fp.x, tp.x) + 10) return false;
  const pts = simplify([[fp.x, fp.y], a, [laneX, a[1]], [laneX, b[1]], b, [tp.x, tp.y]]);
  const wire = { id: traceId(), pts, traceGeneratedBy: circuitId, traceConductor: conductor.role || 'unknown' };
  if (conductor.color) wire.color = conductor.color;
  if (conductor.awg) wire.awg = conductor.awg;
  pg.wires.push(wire);
  return true;
}
function traceWireToMarker(pg, from, port, marker, conductor, circuitId, laneIndex) {
  const index = (from.cl || []).findIndex(x => x === port);
  if (index < 0) return false;
  const fp = connPts(from)[index], mp = connPts(marker)[0];
  if (!fp || !mp) return false;
  const conn = symConns(from)[index], dir0 = connDir(symBox(from), conn[0], conn[1]);
  const [rx, ry] = xf(from, ...dir0), escape = [r2(fp.x + Math.sign(rx) * 6), r2(fp.y + Math.sign(ry) * 6)];
  const sheet = sheetOf(pg), laneX = traceWireLaneX(sheet, laneIndex);
  if (laneX === null || laneX < fp.x + 10) return false;
  const wire = { id: traceId(), pts: simplify([[fp.x, fp.y], escape, [laneX, escape[1]], [laneX, mp.y], [mp.x, mp.y]]),
    traceGeneratedBy: circuitId, traceConductor: conductor.role || 'unknown' };
  if (conductor.color) wire.color = conductor.color;
  if (conductor.awg) wire.awg = conductor.awg;
  pg.wires.push(wire);
  return true;
}
function traceMarkerToWire(pg, marker, target, port, conductor, circuitId, laneIndex) {
  const index = (target.cl || []).findIndex(x => x === port);
  if (index < 0) return false;
  const mp = connPts(marker)[0], tp = connPts(target)[index];
  if (!mp || !tp) return false;
  const conn = symConns(target)[index], dir0 = connDir(symBox(target), conn[0], conn[1]);
  const [rx, ry] = xf(target, ...dir0), escape = [r2(tp.x + Math.sign(rx) * 6), r2(tp.y + Math.sign(ry) * 6)];
  const sheet = sheetOf(pg), laneX = traceWireLaneX(sheet, laneIndex);
  if (laneX === null || laneX < target.x + 10) return false;
  const wire = { id: traceId(), pts: simplify([[mp.x, mp.y], [laneX, mp.y], [laneX, escape[1]], escape, [tp.x, tp.y]]), traceGeneratedBy: circuitId, traceConductor: conductor.role || 'unknown' };
  if (conductor.color) wire.color = conductor.color;
  if (conductor.awg) wire.awg = conductor.awg;
  pg.wires.push(wire);
  return true;
}
function traceWireLaneX(sheet, laneIndex) {
  const x = r2(sheet.x1 - 18 - laneIndex * 2.8);
  return x > sheet.x0 + 8 && x < sheet.x1 - 8 ? x : null;
}
function traceTakeWireLane(pg, lanes) {
  const index = lanes.get(pg.id) || 0;
  lanes.set(pg.id, index + 1);
  return index;
}
function traceMarkerPosition(pg, index) {
  const sheet = sheetOf(pg), y = sheet.hdr + 16 + index * 8;
  return y + 4.5 < sheet.tb - 5 ? { x: sheet.x1 - 25, y } : null;
}
function traceTakeMarkerPair(sourcePage, targetPage, slots) {
  const sourceIndex = slots.get(sourcePage.id) || 0, targetIndex = slots.get(targetPage.id) || 0;
  const source = traceMarkerPosition(sourcePage, sourceIndex), target = traceMarkerPosition(targetPage, targetIndex);
  if (!source || !target) return null;
  slots.set(sourcePage.id, sourceIndex + 1); slots.set(targetPage.id, targetIndex + 1);
  return { source, target };
}
function traceDrawControlConnection(circuitId, owner, conductor, gen, locations, wireLanes, markerSlots) {
  const source = locations.get(conductor.fromId) || (gen.devices[conductor.fromId] && findItem(gen.devices[conductor.fromId]));
  const target = locations.get(conductor.toId) || (gen.devices[conductor.toId] && findItem(gen.devices[conductor.toId]));
  const ownerLocation = locations.get(owner.id) || (gen.devices[owner.id] && findItem(gen.devices[owner.id]));
  const missing = message => {
    const loc = target && target.it ? target : ownerLocation && ownerLocation.it ? ownerLocation : source;
    const pg = target && target.pg || ownerLocation && ownerLocation.pg || source && source.pg ||
      P.pages.find(page => page.traceCircuitId === circuitId);
    if (!pg) return;
    const sheet = sheetOf(pg);
    const x = loc && loc.it ? loc.it.x + 17 : sheet.x0 + 122;
    const y = loc && loc.it ? loc.it.y + 5 : sheet.hdr + 27;
    const note = traceAddStatusText(pg, owner, x, y, message, circuitId, gen.objectIds.length);
    gen.objectIds.push(note.id);
  };
  if (!source || !source.pg || !target || !target.pg || !conductor.fromPort || !conductor.toPort ||
    !traceHasPort(source.it, conductor.fromPort) || !traceHasPort(target.it, conductor.toPort)) {
    missing('CONTROL CONNECTION NOT DRAWN: terminal mapping unavailable');
    return false;
  }
  if (source.pg === target.pg) {
    if (!traceWirePath(target.pg, source.it, conductor.fromPort, target.it, conductor.toPort, conductor, circuitId,
      traceTakeWireLane(target.pg, wireLanes))) {
      missing('CONTROL CONNECTION NOT DRAWN: sheet clearance unavailable');
      return false;
    }
    gen.wireIds.push(target.pg.wires[target.pg.wires.length - 1].id);
    return true;
  }
  const serial = `${traceCircuit(circuitId).fn}-${owner.tag || owner.id}-${conductor.role || 'control'}-${gen.wireIds.length}`;
  const name = serial.replace(/[^A-Za-z0-9._-]/g, '_');
  const markers = traceTakeMarkerPair(source.pg, target.pg, markerSlots);
  if (!markers) { missing('CONTROL CONNECTION NOT DRAWN: continuation marker capacity unavailable'); return false; }
  const sourceMarker = traceAddMarker(source.pg, name, markers.source.x, markers.source.y, circuitId);
  const targetMarker = traceAddMarker(target.pg, name, markers.target.x, markers.target.y, circuitId);
  const sourceWireCount = source.pg.wires.length, targetWireCount = target.pg.wires.length;
  const sourceConnected = traceWireToMarker(source.pg, source.it, conductor.fromPort, sourceMarker, conductor, circuitId,
    traceTakeWireLane(source.pg, wireLanes));
  const targetConnected = traceMarkerToWire(target.pg, targetMarker, target.it, conductor.toPort, conductor, circuitId,
    traceTakeWireLane(target.pg, wireLanes));
  if (!sourceConnected || !targetConnected) {
    source.pg.wires.splice(sourceWireCount);
    target.pg.wires.splice(targetWireCount);
    source.pg.items = source.pg.items.filter(it => it !== sourceMarker);
    target.pg.items = target.pg.items.filter(it => it !== targetMarker);
    missing('CONTROL CONNECTION NOT DRAWN: cross-page route unavailable');
    return false;
  }
  gen.wireIds.push(...source.pg.wires.slice(sourceWireCount).map(w => w.id));
  gen.objectIds.push(sourceMarker.id);
  gen.pageIds = [...new Set([...gen.pageIds, source.pg.id])];
  gen.objectIds.push(targetMarker.id);
  gen.wireIds.push(...target.pg.wires.slice(targetWireCount).map(w => w.id));
  return true;
}
function traceAddStatusText(pg, d, x, y, text, circuitId, index) {
  const it = { id: traceId(), sym: 'text', x, y, size: 2.6, text, color: '#b3261e', traceGeneratedBy: circuitId, traceDeviceId: d.id, traceStatusIndex: index };
  pg.items.push(it);
  return it;
}
function traceGenerationScope(circuitId, pages) {
  return pages.map(pg => `${pageName(pg)}: ${pg.items.filter(it => it.traceGeneratedBy === circuitId).length} generated symbol(s), ${pg.wires.filter(w => w.traceGeneratedBy === circuitId).length} generated wire(s)`).join('\n');
}
function traceConflictDescription(conflict) {
  const details = conflict.details || [];
  if (details.some(x => x.field === 'topology')) {
    return `Topology conflict: ${details.map(x => `${x.field}: server has "${x.current}", your edit has "${x.value}"`).join('; ')}. The relationship was not saved. Use server values, then edit the feed to a valid source.`;
  }
  return details.map(x => `${x.field}: server has "${x.current}", your edit has "${x.value}"`).join('; ') ||
    'This edit conflicts with a newer change.';
}
function traceConflictHTML() {
  if (!traceConflicts.length) return '';
  return `<section class="trace-conflicts"><h2>Resolve trace conflicts</h2>${traceConflicts.map((c, i) => {
    const topology = (c.details || []).some(x => x.field === 'topology');
    return `<article><p>${esc(traceConflictDescription(c))}</p><button class="btn" data-trace="resolve-remote" data-index="${i}">Use server values</button>${topology ? '' : `<button class="btn primary" data-trace="resolve-local" data-index="${i}">Keep my changes</button>`}</article>`;
  }).join('')}</section>`;
}
async function traceGeneratePrompt(circuitId) {
  const c = traceCircuit(circuitId); if (!c) return;
  const gen = P.trace.generation[circuitId];
  if (!gen) return traceGenerate(circuitId, 'initial');
  const existing = new Set(Object.keys(gen.devices || {}));
  const newDevices = traceActive(P.trace.devices).filter(d => d.circuitId === circuitId && !existing.has(d.id));
  const pages = (gen.pageIds || []).map(id => P.pages.find(pg => pg.id === id)).filter(Boolean);
  const stale = traceGenerationIsStale(circuitId, gen);
  const differences = traceGenerationDifferences(circuitId, gen);
  const differenceSummary = differences.length
    ? `${differences.slice(0, 5).map(x => `- ${x}`).join('\n')}${differences.length > 5 ? `\n- and ${differences.length - 5} more` : ''}`
    : 'None';
  const choice = await choose(`Generate ${c.fn}`, [
    `New devices: ${newDevices.length}. Existing generated page(s): ${pages.map(pageName).join(', ') || 'none'}.`,
    stale ? `Pending differences:\n${differenceSummary}\n\nExisting geometry is not changed by append-only generation.` : 'No earlier trace or generated-content changes are pending.',
    traceGenerationScope(circuitId, pages),
    'Add new devices only preserves every existing schematic object.',
    'Regenerate replaces this circuit’s generated objects only, including any manual edits made to those generated objects. Unrelated manual objects remain.',
  ].filter(Boolean).join('\n\n'), [['append', 'Add new devices only'], ['replace', 'Regenerate page(s)']]);
  if (choice) traceGenerate(circuitId, choice);
}
function traceGenerate(circuitId, mode) {
  const c = traceCircuit(circuitId); if (!c) return;
  if (host.has && host.srv && host.srv.readOnly) return flash('Schematic generation requires the project edit lock. Trace capture can continue without it.');
  const errors = traceValidate().filter(x => x.severity === 'error' && x.id.includes(circuitId));
  if (errors.length && !confirm(`${errors.length} trace relationship error(s) exist for ${c.fn}.\n\nGeneration will leave invalid or unknown connections visibly unresolved. Continue?`)) return;
  const old = P.trace.generation[circuitId] || { devices: {}, pageIds: [], objectIds: [], wireIds: [] };
  if (mode === 'append') {
    const known = new Set(Object.keys(old.devices || {}));
    const add = traceDeviceOrder(circuitId).filter(d => !known.has(d.id));
    if (!add.length) { flash(traceGenerationIsStale(circuitId, old) ? 'No new devices. Existing changes remain pending reconciliation.' : 'No new devices to add.'); traceRender(); return; }
    const before = clone(old);
    commit(() => traceGenerateItems(circuitId, add, old, true));
    traceQueueGeneration(circuitId, before);
    traceRender();
    return;
  }
  if (mode === 'replace') {
    if (!confirm(`Replace generated content for ${c.fn}?\n\nThis action can be undone with Ctrl+Z. Hand-drawn objects on the same pages are preserved.`)) return;
    const before = clone(old);
    const pages = new Set(old.pageIds || []);
    commit(() => {
      for (const pg of P.pages) {
        if (!pages.has(pg.id)) continue;
        pg.items = pg.items.filter(it => it.traceGeneratedBy !== circuitId);
        pg.wires = pg.wires.filter(w => w.traceGeneratedBy !== circuitId);
      }
      const empty = P.pages.filter(pg => pages.has(pg.id) && !pg.items.length && !pg.wires.length && !(pg.gfx || []).length);
      P.pages = P.pages.filter(pg => !empty.includes(pg));
      P.trace.generation[circuitId] = { devices: {}, pageIds: [], objectIds: [], wireIds: [] };
      traceGenerateItems(circuitId, traceDeviceOrder(circuitId), P.trace.generation[circuitId], false, true);
      sortPages();
    });
    traceQueueGeneration(circuitId, before);
    flash(`Regenerated ${c.fn}. Use Undo to restore the previous pages.`);
    traceRender();
    return;
  }
  const before = P.trace.generation[circuitId] ? clone(P.trace.generation[circuitId]) : null;
  commit(() => traceGenerateItems(circuitId, traceDeviceOrder(circuitId), old, false, true));
  traceQueueGeneration(circuitId, before);
  traceRender();
  flash(`Generated ${Object.keys(old.devices || {}).length} device(s) in native schematic pages.`);
}
function traceGenerateItems(circuitId, devices, gen, appendOnly, includeBreaker = false) {
  const circuit = traceCircuit(circuitId); if (!circuit) return;
  gen.devices = gen.devices || {}; gen.pageIds = gen.pageIds || []; gen.objectIds = gen.objectIds || []; gen.wireIds = gen.wireIds || [];
  gen.snapshots = gen.snapshots || { devices: {} }; gen.snapshots.devices = gen.snapshots.devices || {};
  const priorObjects = new Set(gen.objectIds), priorWires = new Set(gen.wireIds), priorPages = new Set(gen.pageIds);
  if (includeBreaker) gen.snapshots.circuit = JSON.stringify(circuit);
  const prevSheet = SH, size = P.size || 'A3L', sheet = SHEETS[size] || SHEETS.A3L;
  const firstNo = tracePageNumber(circuitId);
  const rows = Math.max(1, Math.floor((sheet.tb - sheet.hdr - 50) / 30));
  const capacity = rows;
  const groups = [];
  for (let i = 0; i < Math.max(1, devices.length); i += capacity) groups.push(devices.slice(i, i + capacity));
  if (!devices.length) groups.push([]);
  const createdPages = groups.map((_, i) => traceNewPage(circuit, firstNo + i, size));
  const locations = new Map();
  const wireLanes = new Map(), markerSlots = new Map();
  for (let pi = 0; pi < groups.length; pi++) {
    const pg = createdPages[pi], sh = sheetOf(pg), y0 = sh.hdr + 22;
    if (includeBreaker && pi === 0) {
      const breaker = traceNativeItem('circuit', circuit, pg, sh.x0 + 25, y0 + 10);
      if (breaker) {
        gen.breakerId = breaker.id; gen.objectIds.push(breaker.id);
        const label = { id: traceId(), sym: 'text', x: sh.x0 + 25, y: y0 + 25, size: 2.6, text: `${circuit.fn} · ${circuit.slot || '?'} · ${circuit.amps || '?'} A · ${circuit.protection || 'Protection unknown'}`, traceGeneratedBy: circuitId };
        pg.items.push(label); gen.objectIds.push(label.id);
      } else {
        gen.breakerId = circuit.breakerId;
        const found = circuit.breakerId && findItem(circuit.breakerId);
        const status = { id: traceId(), sym: 'text', x: sh.x0 + 25, y: y0 + 15, size: 2.6,
          text: found && found.pg ? `Existing breaker ${found.it.tag || circuit.fn} on ${pageName(found.pg)}` : `Breaker ${circuit.fn} not placed`,
          traceGeneratedBy: circuitId };
        pg.items.push(status); gen.objectIds.push(status.id);
      }
    }
    groups[pi].forEach((d, row) => {
      const x = sh.x0 + 105, y = y0 + row * 30 + (appendOnly ? 8 : 0);
      const native = d.nativeId && findItem(d.nativeId);
      if (native && native.pg && !oldGeneratedItem(native.it, circuitId)) {
        gen.devices[d.id] = native.it.id;
        gen.snapshots.devices[d.id] = traceDeviceSnapshot(d);
        locations.set(d.id, { pg: native.pg, it: native.it });
        return;
      }
      const it = traceNativeItem('device', d, pg, x, y);
      if (!it) {
        const note = traceAddStatusText(pg, d, x, y, `${d.tag}: native symbol unavailable`, circuitId, gen.objectIds.length);
        gen.objectIds.push(note.id);
        gen.devices[d.id] = '';
        gen.snapshots.devices[d.id] = traceDeviceSnapshot(d);
        return;
      }
      it.x = x; it.y = y; if (!pg.items.includes(it)) pg.items.push(it); it.traceGeneratedBy = circuitId;
      it.traceId = d.id; it.fn = circuit.fn; it.loc = traceRoomName(d.roomId) || d.location || ''; it.tag = d.tag || it.tag;
      locations.set(d.id, { pg, it }); gen.devices[d.id] = it.id;
      gen.snapshots.devices[d.id] = traceDeviceSnapshot(d);
      if (!gen.objectIds.includes(it.id)) gen.objectIds.push(it.id);
      const completeness = traceDeviceUnresolved(d);
      if (completeness.length) {
        const note = traceAddStatusText(pg, d, x + 17, y + 1, completeness.join('\n'), circuitId, gen.objectIds.length);
        gen.objectIds.push(note.id);
      }
    });
    gen.pageIds = [...new Set([...(gen.pageIds || []), pg.id])];
  }
  for (const d of devices) {
    const target = locations.get(d.id);
    if (!target) continue;
    const feed = d.feed || {};
    const source = feed.sourceType === 'device' ? traceDevice(feed.sourceId) : null;
    let sourcePage, sourceItem;
    if (source) {
      const mapped = (gen.devices || {})[source.id];
      const f = mapped && findItem(mapped);
      sourcePage = f && f.pg; sourceItem = f && f.it;
    } else if (feed.sourceType === 'panel') {
      const breakerId = gen.breakerId || circuit.breakerId;
      const f = breakerId && findItem(breakerId);
      sourcePage = f && f.pg; sourceItem = f && f.it;
    }
    if (feed.sourceType === 'unknown') continue;
    if (!sourceItem) {
      const sourceName = feed.sourceType === 'panel' ? 'BREAKER' : 'SOURCE DEVICE';
      const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5, `${sourceName} NOT PLACED`, circuitId, gen.objectIds.length);
      gen.objectIds.push(note.id);
      continue;
    }
    const conductors = feed.conductors || [];
    for (const conductor of conductors) {
      if (!conductor.fromPort || !conductor.toPort || !traceHasPort(sourceItem, conductor.fromPort) || !traceHasPort(target.it, conductor.toPort)) {
        const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5,
          'CONNECTION NOT DRAWN: terminal mapping unavailable', circuitId, gen.objectIds.length);
        gen.objectIds.push(note.id);
        continue;
      }
      if (sourcePage === target.pg) {
        if (traceWirePath(target.pg, sourceItem, conductor.fromPort, target.it, conductor.toPort, conductor, circuitId,
          traceTakeWireLane(target.pg, wireLanes))) {
          gen.wireIds.push(target.pg.wires[target.pg.wires.length - 1].id);
        } else {
          const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5,
            'CONNECTION NOT DRAWN: sheet clearance unavailable', circuitId, gen.objectIds.length);
          gen.objectIds.push(note.id);
        }
      } else {
        if (!sourcePage) {
          const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5,
            'SOURCE TERMINAL NOT PLACED', circuitId, gen.objectIds.length);
          gen.objectIds.push(note.id);
          continue;
        }
        const markers = traceTakeMarkerPair(sourcePage, target.pg, markerSlots);
        if (!markers) {
          const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5,
            'CONNECTION NOT DRAWN: continuation marker capacity unavailable', circuitId, gen.objectIds.length);
          gen.objectIds.push(note.id);
          continue;
        }
        const serial = `${circuit.fn}-${d.tag || d.id}-${conductor.role || 'wire'}-${gen.wireIds.length}`;
        const name = serial.replace(/[^A-Za-z0-9._-]/g, '_');
        const sourceMarker = traceAddMarker(sourcePage, name, markers.source.x, markers.source.y, circuitId);
        const targetMarker = traceAddMarker(target.pg, name, markers.target.x, markers.target.y, circuitId);
        const sourceWireCount = sourcePage.wires.length, targetWireCount = target.pg.wires.length;
        const sourceConnected = traceWireToMarker(sourcePage, sourceItem, conductor.fromPort, sourceMarker, conductor, circuitId,
          traceTakeWireLane(sourcePage, wireLanes));
        const targetConnected = traceMarkerToWire(target.pg, targetMarker, target.it, conductor.toPort, conductor, circuitId,
          traceTakeWireLane(target.pg, wireLanes));
        if (!sourceConnected || !targetConnected) {
          sourcePage.wires.splice(sourceWireCount);
          target.pg.wires.splice(targetWireCount);
          sourcePage.items = sourcePage.items.filter(it => it !== sourceMarker);
          target.pg.items = target.pg.items.filter(it => it !== targetMarker);
          const note = traceAddStatusText(target.pg, d, target.it.x + 17, target.it.y + 5,
            'CONNECTION NOT DRAWN: cross-page route unavailable', circuitId, gen.objectIds.length);
          gen.objectIds.push(note.id);
          continue;
        }
        gen.wireIds.push(...sourcePage.wires.slice(sourceWireCount).map(w => w.id));
        gen.objectIds.push(sourceMarker.id);
        gen.pageIds = [...new Set([...(gen.pageIds || []), sourcePage.id])];
        gen.objectIds.push(targetMarker.id);
        gen.wireIds.push(...target.pg.wires.slice(targetWireCount).map(w => w.id));
      }
    }
  }
  for (const d of devices) {
    for (const conductor of d.control && d.control.conductors || []) {
      traceDrawControlConnection(circuitId, d, conductor, gen, locations, wireLanes, markerSlots);
    }
  }
  gen.generatedAt = new Date().toISOString();
  gen.schema = TRACE_SCHEMA;
  gen.objectSnapshots = gen.objectSnapshots || {};
  gen.wireSnapshots = gen.wireSnapshots || {};
  gen.pageSnapshots = gen.pageSnapshots || {};
  for (const pg of P.pages) {
    if (pg.traceGenerated && pg.traceCircuitId === circuitId) {
      if (!appendOnly || !priorPages.has(pg.id)) gen.pageSnapshots[pg.id] = JSON.stringify([pg.fn, pg.loc, pg.num, pg.desc, pg.size, pg.tracePageLabel]);
    }
    for (const it of pg.items.filter(x => x.traceGeneratedBy === circuitId)) {
      if (!appendOnly || !priorObjects.has(it.id)) gen.objectSnapshots[it.id] = { pageId: pg.id, item: clone(it) };
    }
    for (const wire of pg.wires.filter(x => x.traceGeneratedBy === circuitId)) {
      if (!appendOnly || !priorWires.has(wire.id)) gen.wireSnapshots[wire.id] = { pageId: pg.id, wire: clone(wire) };
    }
  }
  if (!appendOnly) P.trace.generation[circuitId] = gen;
  sortPages();
  SH = prevSheet;
}
function oldGeneratedItem(item, circuitId) { return item.traceGeneratedBy === circuitId; }
function traceDeviceUnresolved(d) {
  const out = [];
  if (!d.verified) out.push('NOT VERIFIED');
  if (!d.feed || d.feed.sourceType === 'unknown') out.push('FEED UNKNOWN');
  else if (!(d.feed.conductors || []).some(c => c.fromPort && c.toPort)) out.push('TERMINALS UNRECORDED');
  if ((d.feed && d.feed.conductors || []).some(c => !c.role)) out.push('CONDUCTOR ROLE UNKNOWN');
  if (traceControlUnresolved(d)) {
    out.push('CONTROL WIRING UNRESOLVED');
  }
  if ((d.control && d.control.conductors || []).some(c => !c.role)) out.push('CONTROL CONDUCTOR ROLE UNKNOWN');
  return out;
}

function traceOptions(list, value, emptyLabel = '(select)') {
  return `<option value="">${esc(emptyLabel)}</option>` + list.map(([k, label]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(label)}</option>`).join('');
}
function traceRoomOptions(value) {
  const rooms = traceActive(P.trace.rooms).slice().sort((a, b) => natCmp(a.area, b.area) || natCmp(a.name, b.name));
  return traceOptions(rooms.map(r => [r.id, [r.area, r.name].filter(Boolean).join(' · ')]), value, '(unassigned)');
}
function traceCircuitOptions(value) {
  return traceOptions(traceActive(P.trace.circuits).map(c => [c.id, `${c.fn} · ${c.description || 'Circuit'}`]), value, '(select circuit)');
}
function traceRoomForm() {
  return `<details class="trace-room-add"><summary>Add a room or area</summary><form data-trace-form="room">
    <label>Room name<input name="name" required maxlength="80"></label><label>Floor / area<input name="area" maxlength="80" placeholder="Main, Upstairs, Garage"></label>
    <button class="btn small primary">Add room</button></form></details>`;
}
function traceCircuitForm() {
  const panels = traceActive(P.trace.panels).map(p => [p.id, `${p.tag} · ${p.name}`]);
  const free = traceNextSlot('', 1);
  const fn = traceNextCircuitName();
  return `<details class="trace-add"><summary>New circuit</summary><form data-trace-form="circuit">
    <label>Panel<select name="panelId">${traceOptions(panels, panels[0] && panels[0][0], '(create PNL1)')}</select></label>
    <label>New panel tag<input name="newPanelTag" value="${esc(panels.length ? '' : 'PNL1')}" maxlength="24" placeholder="${esc(traceNextPanelName())}"></label>
    <label>Circuit ID<input name="fn" value="${esc(fn)}" required maxlength="32"></label>
    <label>Slot(s)<input name="slot" type="text" inputmode="numeric" value="${free}" placeholder="1 or 1,3" required></label>
    <label>Rating<select name="amps">${traceOptions(['15','20','25','30','40','50','60'].map(x => [x, `${x} A`]), '15')}</select></label>
    <label>Poles<select name="poles">${traceOptions([['1','1 pole'],['2','2 pole']], '1')}</select></label>
    <label>Protection<select name="protection">${traceOptions([['unknown','Unknown'],['Standard','Standard'],['GFCI','GFCI'],['AFCI','AFCI'],['Dual function','Dual function']], 'unknown')}</select></label>
    <label>Protection source<select name="protectionSource">${traceOptions([['unknown','Unknown'],['observed','Observed'],['declared','Declared']], 'unknown')}</select></label>
    <label class="wide">Description<input name="description" maxlength="160"></label>
    <button class="btn primary">Add circuit</button></form></details>`;
}
function traceNextCircuitName() {
  let n = 1; const used = new Set([...traceActive(P.trace.circuits).map(c => c.fn), ...allCircuits()]);
  while (used.has(`CKT${n}`)) n++;
  return `CKT${n}`;
}
function traceNextPanelName() {
  const used = new Set(traceActive(P.trace.panels).map(p => String(p.tag || '').toLowerCase()));
  let n = 1; while (used.has(`pnl${n}`)) n++;
  return `PNL${n}`;
}
function traceNextSlot(panelId, poles) {
  const panel = panelId || (traceActive(P.trace.panels)[0] || {}).id || '';
  const used = new Set();
  for (const c of traceActive(P.trace.circuits)) if (c.panelId === panel && c.slot) {
    for (const slot of traceCircuitSlots(c.slot, c.poles) || []) used.add(slot);
  }
  for (const it of allItems()) if (SYM[it.sym] && SYM[it.sym].brk && it.panel === (tracePanel(panel) || {}).tag && it.slot) {
    for (const slot of traceCircuitSlots(it.slot, SYM[it.sym].poles || 1) || []) used.add(slot);
  }
  let n = 1; while (used.has(n) || (Number(poles) === 2 && used.has(n + 1))) n++;
  return String(n);
}
function traceFeedOptions(device, value) {
  const c = traceCircuit(device.circuitId);
  const items = [['panel', `${(tracePanel(c && c.panelId) || {}).tag || 'Panel'} breaker`], ['unknown', 'Unknown feed']];
  for (const d of traceActive(P.trace.devices).filter(x => x.id !== device.id && x.circuitId === device.circuitId)) {
    items.push([`device:${d.id}`, `${d.tag || traceTypeName(d.type)} · ${traceRoomName(d.roomId) || 'Unassigned'}`]);
  }
  return traceOptions(items, value, '(select feed)');
}
function traceControlDeviceOptions(device, currentId) {
  const devices = traceActive(P.trace.devices).filter(x => x.id !== currentId && x.circuitId === device.circuitId);
  return [['__self__', 'This device'], ...devices.map(x => [x.id, `${x.tag || traceTypeName(x.type)} · ${traceRoomName(x.roomId) || 'Unassigned'}`])];
}
function traceControlPorts(id, device) {
  const record = id === '__self__' ? device : traceDevice(id);
  const sym = record && TRACE_MAP[record.type];
  return ((SYM[sym] || {}).conns || []).map(c => [c[2], c[2] || `Point ${c[0] + 1}`]);
}
function traceControlConductorRow(i, conductor, options, device, defaultFrom) {
  const fromId = conductor.fromId === device.id ? '__self__' : conductor.fromId || defaultFrom || '__self__';
  const toId = conductor.toId === device.id ? '__self__' : conductor.toId || '__self__';
  const roles = [['hot','Hot'],['neutral','Neutral'],['ground','Ground / PE'],['traveler','Traveler'],['other','Other']];
  const colors = [['BK','Black'],['WH','White'],['GN','Green'],['BARE','Bare'],['RD','Red'],['BL','Blue'],['YL','Yellow']];
  const sizes = ['14','12','10','8','6'];
  return `<div class="trace-conductor trace-control-conductor" data-control-conductor="${i}">
    <label>From device<select data-control-from-device>${traceOptions(options, fromId, '(select device)')}</select></label>
    <label>From terminal<select data-control-from>${traceOptions(traceControlPorts(fromId, device), conductor.fromPort || '', '(unrecorded)')}</select></label>
    <label>To device<select data-control-to-device>${traceOptions(options, toId, '(select device)')}</select></label>
    <label>To terminal<select data-control-to>${traceOptions(traceControlPorts(toId, device), conductor.toPort || '', '(unrecorded)')}</select></label>
    <label>Role<select data-control-role>${traceOptions(roles, conductor.role || '')}</select></label>
    <label>Color<select data-control-color>${traceOptions(colors, conductor.color || '', '(unknown)')}</select></label>
    <label>AWG<select data-control-awg>${traceOptions(sizes.map(x => [x, `${x} AWG`]), conductor.awg || '', '(unknown)')}</select></label>
    <button type="button" class="link" data-trace="remove-control-conductor" aria-label="Remove control conductor">Remove</button>
  </div>`;
}
function traceUpdateControlConductorPorts(form) {
  const device = traceDevice(form.dataset.id) || { id: '', type: form.querySelector('[name=type]').value, circuitId: form.dataset.circuit };
  for (const row of form.querySelectorAll('.trace-control-conductor')) {
    const from = row.querySelector('[data-control-from-device]'), to = row.querySelector('[data-control-to-device]');
    const fromPort = row.querySelector('[data-control-from]'), toPort = row.querySelector('[data-control-to]');
    const fromValue = fromPort.value, toValue = toPort.value;
    fromPort.innerHTML = traceOptions(traceControlPorts(from.value, device), fromValue, '(unrecorded)');
    toPort.innerHTML = traceOptions(traceControlPorts(to.value, device), toValue, '(unrecorded)');
  }
}
function traceDeviceForm(circuitId, record = null) {
  const d = record || {};
  const type = d.type || 'receptacle';
  const sym = TRACE_MAP[type] || 'rout';
  const feed = d.feed || {};
  const previous = !record && traceActive(P.trace.devices).filter(x => x.circuitId === circuitId).sort((a, b) => (a.order || 0) - (b.order || 0)).pop();
  const feedValue = feed.sourceType === 'unknown' ? 'unknown' : feed.sourceType === 'device' ? `device:${feed.sourceId}` : record ? 'panel' : previous ? `device:${previous.id}` : 'panel';
  const controls = d.control || {};
  const roomList = traceActive(P.trace.rooms).map(r => [r.id, [r.area, r.name].filter(Boolean).join(' · ')]);
  const devices = traceActive(P.trace.devices).filter(x => x.id !== d.id && x.circuitId === (d.circuitId || circuitId));
  const deviceOpts = devices.map(x => [x.id, `${x.tag || traceTypeName(x.type)} · ${traceRoomName(x.roomId) || 'Unassigned'}`]);
  const feedSource = feed.sourceType === 'device' ? traceDevice(feed.sourceId) : !record && previous ? previous : null;
  const fromSym = feed.sourceType === 'unknown' ? '' : feedSource ? TRACE_MAP[feedSource.type] : traceCircuit(circuitId) ? traceBreakerSymbol(traceCircuit(circuitId)) : 'rbrk1';
  const fromPorts = ((SYM[fromSym] || {}).conns || []).map(c => [c[2], c[2] || `Point ${c[0] + 1}`]);
  const toPorts = ((SYM[sym] || {}).conns || []).map(c => [c[2], c[2] || `Point ${c[0] + 1}`]);
  const conductors = feed.conductors || [];
  const conductorRows = (conductors.length ? conductors : [{ role: '', fromPort: '', toPort: '', color: '', awg: '' }]).map((x, i) => traceConductorRow(i, x, fromPorts, toPorts)).join('');
  const controlDevices = traceControlDeviceOptions({ circuitId: d.circuitId || circuitId }, d.id);
  const controlConductors = controls.conductors || [];
  const controlRows = controlConductors.map((x, i) => traceControlConductorRow(i, x, controlDevices, d, controls.switchId)).join('');
  const details = d.details || {};
  return `<form class="trace-device-form" data-trace-form="device" data-id="${esc(d.id || '')}" data-circuit="${esc(d.circuitId || circuitId)}">
    <div class="trace-form-grid">
      <label>Device type<select name="type">${traceOptions(TRACE_DEVICE_TYPES.map(x => [x[0], x[1]]), type)}</select></label>
      <label>Room<select name="roomId">${traceOptions(roomList, d.roomId, '(unassigned)')}</select></label>
      <label>Feed from<select name="feedSource">${traceFeedOptions({ id: d.id, circuitId: d.circuitId || circuitId }, feedValue)}</select></label>
      <label class="trace-verified"><input type="checkbox" name="verified" ${d.verified ? 'checked' : ''}> Verified by observation</label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched">Receptacle rating<select name="rating">${traceOptions([['unknown','Unknown / not applicable'],['15','15 A'],['20','20 A'],['other','Other']], details.rating || 'unknown')}</select></label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched,light,fan,fan-light,smoke-co,appliance">Observed load (VA)<input name="loadVA" type="number" min="0" step="1" value="${esc(details.loadVA || '')}" placeholder="Blank if unknown"></label>
      <label>Incoming cable<select name="cable">${traceOptions(['unknown','14/2','12/2','14/3','12/3','10/2','10/3','other'].map(x => [x, x === 'unknown' ? 'Unknown' : x]), details.cable || 'unknown')}</select></label>
      <label>Termination<select name="termination">${traceOptions(['unknown','pigtail','LINE/LOAD screws','backstab','feed-through','other'].map(x => [x, x === 'unknown' ? 'Unknown' : x]), details.termination || 'unknown')}</select></label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched">GFCI protection<select name="gfci">${traceOptions([['unknown','Unknown'],['not-protected','Not protected'],['breaker','Breaker protected'],['upstream-gfci','Upstream GFCI'],['self','Self protected']], details.gfci || 'unknown')}</select></label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched">Protection source<input name="gfciSource" value="${esc(details.gfciSource || '')}" maxlength="80" placeholder="Observed device / breaker"></label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched">Tamper resistant<select name="tamper">${traceOptions([['unknown','Unknown'],['yes','Yes'],['no','No']], details.tamper || 'unknown')}</select></label>
      <label data-trace-types="receptacle,gfci,receptacle240,half-switched">Color<input name="color" value="${esc(details.color || '')}" maxlength="40"></label>
      <label>Mounting height<input name="height" value="${esc(details.height || '')}" maxlength="24" placeholder="Leave blank if unknown"></label>
      <label>Height unit<select name="heightUnit">${traceOptions([['in','in'],['ft','ft'],['mm','mm'],['cm','cm']], details.heightUnit || 'in')}</select></label>
      <label>Location note<input name="location" value="${esc(d.location || '')}" maxlength="120"></label>
      <label data-trace-types="half-switched">Split outlet selection<select name="split">${traceOptions([['unknown','Not applicable / unknown'],['top','Top half switched'],['bottom','Bottom half switched']], details.split || 'unknown')}</select></label>
      <label data-trace-types="half-switched,light,fan,fan-light">Controlled by<select name="switchId">${traceOptions(deviceOpts.filter(x => ['switch','switch3','switch4','dimmer'].includes((traceDevice(x[0]) || {}).type)), controls.switchId || '', '(unknown / none recorded)')}</select></label>
      <label data-trace-types="switch3,switch4">Traveler from<select name="travelerFromId">${traceOptions(deviceOpts.filter(x => (traceDevice(x[0]) || {}).type === 'switch3'), controls.travelerFromId || '', '(unknown)')}</select></label>
      <label data-trace-types="switch3,switch4">Traveler to<select name="travelerToId">${traceOptions(deviceOpts.filter(x => ['switch3','switch4'].includes((traceDevice(x[0]) || {}).type)), controls.travelerToId || '', '(unknown)')}</select></label>
      <label class="trace-verified" data-trace-types="fan-light"><input type="checkbox" name="separateFanLight" ${controls.separateFanLight ? 'checked' : ''}> Separate fan and light controls</label>
      <label class="wide">General notes<textarea name="notes" maxlength="1000">${esc(details.notes || '')}</textarea></label>
    </div>
    <details class="trace-conductors" data-trace-types="switch,switch3,switch4,dimmer,half-switched,light,fan,fan-light" data-control-connections>
      <summary>Known control terminal connections (optional)</summary>
      <p class="note">Select both devices and observed terminals. A control relationship alone never creates a wire.</p>
      <div data-control-conductor-list>${controlRows}</div>
      <button type="button" class="btn small" data-trace="add-control-conductor">Add control conductor</button>
    </details>
    <details class="trace-conductors"><summary>Known terminal / conductor connections (optional)</summary>
      <p class="note">Only selected terminal relationships become schematic wires. Cable type alone never determines terminal roles.</p>
      <div data-conductor-list>${conductorRows}</div>
      <button type="button" class="btn small" data-trace="add-conductor">Add conductor</button>
    </details>
    <div class="trace-photo-tools"><label class="btn small">Add photo<input type="file" accept="image/*" capture="environment" data-trace-photo="${esc(d.id || '')}" hidden multiple></label>
      <span class="note">Photos are resized before saving.</span></div>
    ${d.id ? `<div class="trace-photos">${(d.photos || []).map(p => `<figure><button type="button" class="trace-photo-open" data-trace="view-photo" data-asset="${esc(p.asset)}" aria-label="View ${esc(p.name || 'device photo')}"><img src="${esc(P.assets[p.asset] || '')}" alt="${esc(p.name || 'Device photo')}"></button><figcaption>${esc(p.name || 'Photo')} · ${Math.round((p.size || 0) / 1024)} KB · ${tracePhotoStatus(p)} <button type="button" class="link" data-trace="remove-photo" data-device="${esc(d.id)}" data-photo="${esc(p.id)}">Remove</button></figcaption></figure>`).join('')}</div>` : ''}
    <div class="trace-form-actions"><button class="btn primary">${d.id ? 'Save device' : 'Add device'}</button>${d.id ? `<button type="button" class="btn" data-trace="move-device" data-device="${esc(d.id)}">Move circuit</button><button type="button" class="btn danger" data-trace="delete-device" data-device="${esc(d.id)}">Delete device</button>` : ''}</div>
  </form>`;
}
function traceConductorRow(i, c, fromPorts, toPorts) {
  const roles = [['hot','Hot'],['neutral','Neutral'],['ground','Ground / PE'],['traveler','Traveler'],['other','Other']];
  const colors = [['BK','Black'],['WH','White'],['GN','Green'],['BARE','Bare'],['RD','Red'],['BL','Blue'],['YL','Yellow']];
  const sizes = ['14','12','10','8','6'];
  return `<div class="trace-conductor" data-conductor="${i}">
    <label>Role<select data-role>${traceOptions(roles, c.role || '')}</select></label>
    <label>From terminal<select data-from>${traceOptions(fromPorts, c.fromPort || '', '(unrecorded)')}</select></label>
    <label>To terminal<select data-to>${traceOptions(toPorts, c.toPort || '', '(unrecorded)')}</select></label>
    <label>Color<select data-color>${traceOptions(colors, c.color || '', '(unknown)')}</select></label>
    <label>AWG<select data-awg>${traceOptions(sizes.map(x => [x, `${x} AWG`]), c.awg || '', '(unknown)')}</select></label>
    <button type="button" class="link" data-trace="remove-conductor" aria-label="Remove conductor">Remove</button>
  </div>`;
}

const traceFormDefaults = new WeakMap();
function traceFormValues(form) {
  return JSON.stringify([...form.querySelectorAll('input, select, textarea')].map(el =>
    [el.name, el.type, el.value, el.checked]));
}
function traceViewKey(el) {
  const circuit = el.closest('[data-circuit]'), device = el.closest('[data-device]');
  const form = el.closest('form[data-trace-form]');
  return JSON.stringify([el.tagName, el.className, el.dataset.traceForm, el.dataset.id,
    circuit && circuit.dataset.circuit, device && device.dataset.device,
    form && form.dataset.traceForm, form && form.dataset.id,
    el.hasAttribute('data-control-connections')]);
}
function traceRender(preserveDrafts = false) {
  const root = document.getElementById('trace-app');
  if (!root || !traceVisible) return;
  const focused = preserveDrafts && root.contains(document.activeElement) ? document.activeElement : null;
  const selection = focused && typeof focused.selectionStart === 'number'
    ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  const drafts = new Map(), expanded = new Map();
  const scroll = [root.scrollLeft, root.scrollTop];
  if (preserveDrafts) {
    for (const form of root.querySelectorAll('form[data-trace-form]')) {
      if (form.contains(focused) || traceFormDefaults.has(form) && traceFormDefaults.get(form) !== traceFormValues(form)) {
        drafts.set(traceViewKey(form), form);
      }
    }
    for (const el of root.querySelectorAll('details')) expanded.set(traceViewKey(el), el.open);
  }
  const canEdit = traceCanEdit();
  const rooms = traceActive(P.trace.rooms).slice().sort((a, b) => natCmp(a.area, b.area) || natCmp(a.name, b.name));
  const circuits = traceActive(P.trace.circuits).slice().sort((a, b) => natCmp(a.fn, b.fn));
  const checks = traceValidate();
  const roomGroups = new Map();
  for (const r of rooms) { const key = r.area || 'Unassigned area'; if (!roomGroups.has(key)) roomGroups.set(key, []); roomGroups.get(key).push(r); }
  const conflictHTML = traceConflictHTML();
  const roomHTML = [...roomGroups.entries()].map(([area, list]) => `<div class="trace-room-group"><h3>${esc(area)}</h3>${list.map(r => `<div class="trace-room-row"><span>${esc(r.name)}</span><button class="link" data-trace="edit-room" data-id="${esc(r.id)}">Edit</button><button class="link danger" data-trace="delete-room" data-id="${esc(r.id)}">Remove</button></div>`).join('')}</div>`).join('') || '<p class="note">No rooms yet.</p>';
  const circuitHTML = circuits.map(c => {
    const devices = traceActive(P.trace.devices).filter(d => d.circuitId === c.id).sort((a, b) => (a.order || 0) - (b.order || 0) || natCmp(a.tag, b.tag));
    const nUnverified = devices.filter(d => !d.verified).length;
    const nUnknown = devices.filter(d => !d.feed || d.feed.sourceType === 'unknown').length;
    const gen = P.trace.generation[c.id];
    const stale = traceGenerationIsStale(c.id, gen);
    return `<section class="trace-circuit" data-circuit="${esc(c.id)}">
      <header><div><h2>${esc(c.fn)} <span>${esc(c.description || 'Circuit')}</span></h2><p>${esc((tracePanel(c.panelId) || {}).tag || 'No panel')} · Slot ${esc(c.slot || '?')} · ${esc(c.amps || '?')} A · ${Number(c.poles) === 2 ? '2 pole' : '1 pole'} · ${devices.length} device(s) · ${nUnverified} not verified · ${nUnknown} unknown feed${stale ? ' · generated pages need reconciliation' : ''}</p></div>
      <button class="btn" data-trace="generate" data-id="${esc(c.id)}">Finish / Generate</button></header>
      ${canEdit ? `<details class="trace-edit-circuit"><summary>Circuit settings</summary><form data-trace-form="edit-circuit" data-id="${esc(c.id)}">
        <label>Description<input name="description" value="${esc(c.description || '')}" maxlength="160"></label>
        <label>Slot(s)<input name="slot" type="text" inputmode="numeric" value="${esc(c.slot || '')}" placeholder="1 or 1,3" required></label>
        <label>Rating<select name="amps">${traceOptions(['15','20','25','30','40','50','60'].map(x => [x, `${x} A`]), String(c.amps || '15'))}</select></label>
        <label>Poles<select name="poles">${traceOptions([['1','1 pole'],['2','2 pole']], String(c.poles || 1))}</select></label>
        <label>Protection<select name="protection">${traceOptions([['unknown','Unknown'],['Standard','Standard'],['GFCI','GFCI'],['AFCI','AFCI'],['Dual function','Dual function']], c.protection || 'unknown')}</select></label>
        <label>Protection source<select name="protectionSource">${traceOptions([['unknown','Unknown'],['observed','Observed'],['declared','Declared']], c.protectionSource || 'unknown')}</select></label>
        <button class="btn small primary">Save circuit</button><button type="button" class="btn small danger" data-trace="delete-circuit" data-id="${esc(c.id)}">Delete circuit</button>
      </form></details>` : ''}
      <div class="trace-device-list">${devices.map((d, i) => {
        const typ = traceTypeName(d.type), room = traceRoomName(d.roomId) || 'Unassigned';
        const feed = d.feed && d.feed.sourceType === 'unknown' ? 'Feed unknown' : d.feed && d.feed.sourceType === 'device' ? `Fed from ${(traceDevice(d.feed.sourceId) || {}).tag || 'missing device'}` : `Fed from ${(tracePanel(c.panelId) || {}).tag || 'panel'}`;
        const photos = (d.photos || []).length;
        const box = traceBox(d.boxId);
        return `<details class="trace-device" data-device="${esc(d.id)}"><summary><span class="trace-tag">${esc(d.tag || typ)}</span><span>${esc(typ)} · ${esc(room)}</span><span class="${d.verified ? 'trace-ok' : 'trace-warn'}">${d.verified ? 'Verified' : 'Not verified'}</span><span class="${!d.feed || d.feed.sourceType === 'unknown' ? 'trace-warn' : ''}">${esc(feed)}</span><span>${photos} photo(s)${box ? ` · ${esc(box.name || 'Shared box')} (${box.members.length})` : ''}</span></summary>
          ${canEdit ? `<div class="trace-reorder"><button class="link" data-trace="move-order" data-id="${esc(d.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>Move up</button><button class="link" data-trace="move-order" data-id="${esc(d.id)}" data-dir="1" ${i === devices.length - 1 ? 'disabled' : ''}>Move down</button>
          <button class="link" data-trace="share-box" data-id="${esc(d.id)}">${box ? 'Edit shared box' : 'Shares a box...'}</button></div>${traceDeviceForm(c.id, d)}` : ''}
        </details>`;
      }).join('') || '<p class="note">No devices recorded yet.</p>'}</div>
      ${canEdit ? `<details class="trace-add"><summary>Add device</summary>${traceDeviceForm(c.id)}</details>` : ''}
    </section>`;
  }).join('') || '<p class="note">No circuits recorded. Add a circuit to begin.</p>';
  const invalid = checks.filter(x => x.severity === 'error');
  root.innerHTML = `<div class="trace-shell">
    <header class="trace-top"><div><p class="trace-kicker">OpenSchem · Residential</p><h1>Trace circuits</h1><p>${esc(P.name || 'Untitled project')} · ${esc(host.fileLabel(filePath))}</p></div>
      <div class="trace-actions"><span class="trace-status ${esc(traceSyncState)}" role="status">${esc(traceStatusText())}</span><button class="btn" data-trace="sync">Sync now</button><button class="btn" data-trace="clear-cache">Clear this device's trace cache</button><button class="btn" data-trace="close">Close</button></div></header>
    ${host.has && !host.srv ? '<div class="trace-banner"><span>Choose or save a server project before recording trace data.</span><button class="btn small primary" data-trace="select-project">Choose project</button><button class="btn small" data-trace="new-project">Create project</button></div>' : ''}
    ${host.srv && host.srv.access === 'view' ? '<div class="trace-banner">This project is view only. You can inspect trace records but cannot change them.</div>' : ''}
    ${traceSyncMessage ? `<div class="trace-banner ${traceSyncState === 'error' ? 'error' : ''}" role="alert">${esc(traceSyncMessage)}</div>` : ''}
    ${conflictHTML}
    <div class="trace-layout">
      <aside class="trace-sidebar"><section><h2>Project rooms</h2>${roomHTML}${canEdit ? traceRoomForm() : ''}</section>
        ${canEdit ? traceCircuitForm() : ''}
        <section><h2>Checks</h2><p>${invalid.length} invalid relationship(s), ${checks.filter(x => x.severity !== 'error').length} incomplete item(s).</p><button class="btn small" data-trace="checks">Review trace checks</button></section>
        <section><h2>Trace report</h2><button class="btn small" data-trace="report">Open Trace status report</button><button class="btn small" data-trace="export">Export Trace status CSV</button></section>
    </aside>
    <main class="trace-circuits">${circuitHTML}</main></div>
    <footer><span>${traceOps.length} unsynced operation(s)</span><span>Unknown connections are never treated as verified wiring.</span></footer>
  </div>`;
  root.classList.add('trace-open');
  root.setAttribute('aria-label', 'Residential circuit tracing');
  for (const form of root.querySelectorAll('form[data-trace-form]')) {
    const draft = drafts.get(traceViewKey(form));
    if (draft) form.replaceWith(draft);
    else traceFormDefaults.set(form, traceFormValues(form));
  }
  if (preserveDrafts) {
    for (const el of root.querySelectorAll('details')) {
      const key = traceViewKey(el);
      if (expanded.has(key)) el.open = expanded.get(key);
    }
    if (focused && root.contains(focused)) {
      focused.focus({ preventScroll: true });
      if (selection) focused.setSelectionRange(...selection);
    }
    root.scrollLeft = scroll[0]; root.scrollTop = scroll[1];
  }
  traceUpdateFieldVisibility(root);
}
function traceUpdateFieldVisibility(root) {
  for (const form of root.querySelectorAll('form[data-trace-form=device]')) {
    const type = form.querySelector('[name=type]').value;
    for (const el of form.querySelectorAll('[data-trace-types]')) el.classList.toggle('hidden', !el.dataset.traceTypes.split(',').includes(type));
  }
}
function traceUpdateConductorPorts(form) {
  const feed = form.querySelector('[name=feedSource]'), type = form.querySelector('[name=type]');
  const circuitId = form.dataset.circuit;
  const source = feed.value.startsWith('device:') ? traceDevice(feed.value.slice(7)) : null;
  const fromSym = feed.value === 'unknown' ? '' : source ? TRACE_MAP[source.type] : traceCircuit(circuitId) ? traceBreakerSymbol(traceCircuit(circuitId)) : 'rbrk1';
  const fromPorts = ((SYM[fromSym] || {}).conns || []).map(c => [c[2], c[2] || `Point ${c[0] + 1}`]);
  const toPorts = ((SYM[TRACE_MAP[type.value]] || {}).conns || []).map(c => [c[2], c[2] || `Point ${c[0] + 1}`]);
  for (const row of form.querySelectorAll('.trace-conductor')) {
    for (const [selector, options] of [['[data-from]', fromPorts], ['[data-to]', toPorts]]) {
      const el = row.querySelector(selector), prior = el.value;
      el.innerHTML = traceOptions(options, options.some(x => x[0] === prior) ? prior : '', '(unrecorded)');
      if (prior && !options.some(x => x[0] === prior)) {
        const warning = form.querySelector('[data-trace-port-warning]') || form.querySelector('[data-conductor-list]').insertAdjacentHTML('beforebegin', '<p class="note" data-trace-port-warning>Terminal selection cleared because the selected device type or feed source changed.</p>') || form.querySelector('[data-trace-port-warning]');
        void warning;
      }
    }
  }
}

function traceDerivedGFCI(d) {
  const c = traceCircuit(d.circuitId);
  if (c && ['GFCI', 'Dual function'].includes(c.protection)) return { state: 'protected', source: `${c.fn} breaker` };
  if (d.type === 'gfci' && d.details && d.details.gfci === 'self') return { state: 'protected', source: d.tag || 'self-protected receptacle' };
  const seen = new Set();
  let current = d;
  while (current && current.feed && current.feed.sourceType === 'device' && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = traceDevice(current.feed.sourceId);
    if (!parent) break;
    if (parent.type === 'gfci' && (current.feed.conductors || []).some(w => /LOAD/i.test(w.fromPort || ''))) {
      return { state: 'protected', source: `${parent.tag || 'upstream GFCI'} LOAD terminals` };
    }
    current = parent;
  }
  return { state: 'unknown', source: '' };
}
function traceChecks() {
  const out = traceValidate().map(x => ({ severity: 'error', message: x.message, id: x.id }));
  const floorsExist = P.pages.some(pg => pg.kind === 'floor');
  for (const d of traceActive(P.trace.devices)) {
    const label = d.tag || traceTypeName(d.type), id = `trace:device:${d.id}`;
    if (!d.verified) out.push({ severity: 'warning', message: `${label}: not verified by observation`, id });
    if (!d.feed || d.feed.sourceType === 'unknown') out.push({ severity: 'warning', message: `${label}: feed is unknown`, id });
    else if (!(d.feed.conductors || []).some(w => w.fromPort && w.toPort)) out.push({ severity: 'info', message: `${label}: terminal connections are not recorded`, id });
    if (!d.details || !d.details.cable || d.details.cable === 'unknown') out.push({ severity: 'info', message: `${label}: incoming cable is unknown`, id });
    if (!d.details || !d.details.termination || d.details.termination === 'unknown') out.push({ severity: 'info', message: `${label}: termination method is unknown`, id });
    if (['receptacle', 'gfci', 'receptacle240', 'half-switched', 'light', 'fan', 'fan-light', 'smoke-co', 'appliance'].includes(d.type) &&
      (d.details == null || d.details.loadVA == null || d.details.loadVA === '')) {
      out.push({ severity: 'info', message: `${label}: load is unknown`, id });
    }
    if (['receptacle', 'gfci', 'receptacle240', 'half-switched'].includes(d.type)) {
      const coverage = traceDerivedGFCI(d);
      if ((!d.details || d.details.gfci === 'unknown') && coverage.state === 'unknown') out.push({ severity: 'warning', message: `${label}: GFCI protection is unknown`, id });
      if (coverage.state === 'protected' && d.details && d.details.gfci === 'not-protected') out.push({ severity: 'error', message: `${label}: recorded GFCI status conflicts with known upstream protection`, id });
    }
    if (d.type === 'half-switched' && (!d.details || d.details.split === 'unknown')) out.push({ severity: 'warning', message: `${label}: switched receptacle half is not recorded`, id });
    if (['light', 'fan', 'fan-light', 'half-switched'].includes(d.type) && !(d.control && d.control.switchId)) out.push({ severity: 'info', message: `${label}: controlling switch is not recorded`, id });
    if (['switch3', 'switch4'].includes(d.type) && !(d.control && (d.control.travelerFromId || d.control.travelerToId))) out.push({ severity: 'info', message: `${label}: traveler relationships are not recorded`, id });
    if (traceControlUnresolved(d)) {
      out.push({ severity: 'warning', message: `${label}: control relationship is recorded but its terminal wiring is unresolved`, id });
    }
    if ((d.control && d.control.conductors || []).some(c => !c.role)) {
      out.push({ severity: 'warning', message: `${label}: control conductor role is unknown`, id });
    }
    if ((d.photos || []).some(p => !P.assets[p.asset])) out.push({ severity: 'warning', message: `${label}: one or more photos are unavailable on this device`, id });
    const native = d.nativeId && findItem(d.nativeId);
    if (floorsExist && SYM[TRACE_MAP[d.type]] && SYM[TRACE_MAP[d.type]].fp && (!native || !placeOf(d.nativeId))) {
      out.push({ severity: 'info', message: `${label}: not placed on a floor plan`, id });
    }
  }
  for (const c of traceActive(P.trace.circuits)) {
    const gen = P.trace.generation[c.id];
    if (gen && traceGenerationIsStale(c.id, gen)) out.push({ severity: 'warning', message: `${c.fn}: generated schematic content needs reconciliation`, id: `trace:circuit:${c.id}` });
  }
  return out;
}
function traceShowChecks() {
  const checks = traceChecks();
  const counts = ['error', 'warning', 'info'].map(k => `${checks.filter(x => x.severity === k).length} ${k}(s)`).join(', ');
  const body = checks.length ? checks.map(x => `<div class="trace-check-row"><span class="lv ${x.severity === 'error' ? 'e' : x.severity === 'warning' ? 'w' : 'i'}">${esc(x.severity)}</span><span>${esc(x.message)}</span><button type="button" class="link" data-trace-check="${esc(x.id)}">Open</button></div>`).join('') : '<p class="note">No trace findings.</p>';
  dialog('Trace checks', [], null, 'Close', `<p class="sub">${counts}. Unknown connections remain unresolved.</p><div class="trace-check-list">${body}</div>`);
}
function traceReportRows() {
  const rows = [];
  const floorsExist = P.pages.some(pg => pg.kind === 'floor');
  const circuits = traceActive(P.trace.circuits);
  for (const c of circuits) {
    const devices = traceActive(P.trace.devices).filter(d => d.circuitId === c.id).sort((a, b) => natCmp(a.tag, b.tag) || a.id.localeCompare(b.id));
    const generation = P.trace.generation[c.id];
    const generated = !generation ? 'Not generated' : traceGenerationIsStale(c.id, generation) ? 'Needs reconciliation' : 'Current';
    const circuitFields = [(tracePanel(c.panelId) || {}).tag || '', c.fn, c.slot || '', `${c.amps || '?'} A / ${c.poles || 1} pole`, `${c.protection || 'Unknown'} (${c.protectionSource || 'source unknown'})`, c.description || ''];
    if (!devices.length) rows.push([...circuitFields, ...Array(12).fill('')]);
    for (const d of devices) {
      const room = traceRoomName(d.roomId);
      const box = traceBox(d.boxId);
      const photos = d.photos || [];
      const missing = photos.filter(p => !P.assets[p.asset]).length;
      const pending = photos.filter(p => tracePhotoStatus(p) === 'pending').length;
      const native = d.nativeId && findItem(d.nativeId);
      const placement = !floorsExist ? 'No floor plan' : native && placeOf(d.nativeId) ? placeOf(d.nativeId).lv.name : 'Unplaced';
      const feed = !d.feed || d.feed.sourceType === 'unknown' ? 'Unknown' : d.feed.sourceType === 'panel' ? 'Panel home run' : `From ${(traceDevice(d.feed.sourceId) || {}).tag || 'missing device'}`;
      const boxText = box ? `${box.name || 'Shared box'} (${box.gangCount || (box.members || []).length} gang, ${(box.members || []).map(x => (traceDevice(x) || {}).tag || x).join(', ')})` : '';
      const photoStates = [...new Set(photos.map(tracePhotoStatus))].join(', ');
      const photoText = `${photos.length} photo(s)${photoStates ? `, ${photoStates}` : ''}${pending ? `, ${pending} pending` : ''}${missing ? `, ${missing} unavailable` : ''}`;
      const generationText = `${generated}${native && native.pg ? ` · ${pageName(native.pg)}` : ''}`;
      const coverage = ['receptacle', 'gfci', 'receptacle240', 'half-switched'].includes(d.type) ? traceDerivedGFCI(d).state : 'Not applicable';
      rows.push([...circuitFields, d.tag || '', traceTypeName(d.type), (P.trace.rooms[d.roomId] || {}).area || '', room, d.location || '', d.verified ? 'Verified' : 'Not verified', feed, boxText, photoText, placement, generationText, coverage]);
    }
  }
  return rows;
}
const TRACE_REPORT_HEAD = ['Panel', 'Circuit', 'Slot', 'Rating / poles', 'Protection / source', 'Circuit description', 'Device tag', 'Device type', 'Floor / area', 'Room', 'Location', 'Verification', 'Feed', 'Shared box / gang members', 'Photos', 'Floor-plan placement', 'Schematic generation', 'GFCI coverage'];
function traceOpenReport() {
  const rows = traceReportRows();
  const table = `<div class="trace-report-scroll"><table class="trace-report"><thead><tr>${TRACE_REPORT_HEAD.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${TRACE_REPORT_HEAD.length}">No circuits recorded.</td></tr>`}</tbody></table></div>`;
  dialog('Trace status report', [], null, 'Close', `${table}<div class="btnrow"><button type="button" class="btn primary" data-trace-report-export>Export CSV</button></div>`);
}
async function traceExportReport() {
  const csv = toCSV(TRACE_REPORT_HEAD, traceReportRows());
  const path = await host.saveText(csv, (P.name || 'project').replace(/[\\/:*?"<>|]/g, '_') + ' Trace status.csv');
  if (path) flash('Exported ' + path);
}
function traceOpen(changeHash = true) {
  if (!P || !P.pages) return;
  const root = document.getElementById('trace-app') || document.body.appendChild(document.createElement('div'));
  root.id = 'trace-app';
  traceVisible = true;
  if (changeHash && location.hash !== '#trace') location.hash = 'trace';
  traceRender();
  traceProjectReady.then(() => {
    traceReplayOps(traceOps);
    if (host.has && host.srv) traceSync(true);
    else { traceSyncState = navigator.onLine ? 'saved' : 'offline'; traceRender(); }
  }).catch(e => { traceSyncState = 'error'; traceSyncMessage = e.message; traceRender(); });
  if (navigator.serviceWorker && host.has) navigator.serviceWorker.register('/sw.js').catch(e => {
    traceSyncState = 'error'; traceSyncMessage = `Offline app shell could not be cached: ${e.message}`; traceRender();
  });
}
function traceClose(changeHash = true) {
  traceVisible = false;
  const root = document.getElementById('trace-app'); if (root) root.classList.remove('trace-open');
  clearInterval(tracePoll); tracePoll = 0;
  if (changeHash && location.hash === '#trace') history.replaceState(null, '', location.pathname + location.search);
}
function traceOpenRecord(id) {
  const [kind, recordId] = String(id).split(':').slice(1);
  const box = kind === 'box' ? traceBox(recordId) : null;
  const member = box && (box.members || []).map(id => traceDevice(id)).find(device => device && !device.deleted)
    || kind === 'box' && traceActive(P.trace.devices).find(device => device.boxId === recordId);
  if (kind === 'box' && !member) return flash('This shared box has no active device to open.');
  const targetKind = kind === 'box' ? 'device' : kind;
  const targetId = member ? member.id : recordId;
  traceOpen(true);
  const focusRecord = (attempts = 100) => {
    if (traceSyncBusy) {
      if (attempts > 0) setTimeout(() => focusRecord(attempts - 1), 20);
      else flash('Trace is still syncing; open the record again when sync finishes.');
      return;
    }
    traceRender();
    const el = document.querySelector(targetKind === 'device' ? `[data-device="${CSS.escape(targetId)}"]` : `[data-circuit="${CSS.escape(targetId)}"]`);
    if (el) { if (targetKind === 'device') el.open = true; el.scrollIntoView({ block: 'center' }); }
  };
  traceProjectReady.then(() => setTimeout(focusRecord, 0));
}

document.addEventListener('submit', e => {
  const form = e.target.closest('#trace-app form[data-trace-form]');
  if (!form) return;
  e.preventDefault();
  if (!traceCanEdit()) return flash('This project is read-only. You cannot change its trace.');
  const fd = new FormData(form), value = name => String(fd.get(name) || '').trim();
  const bool = name => fd.get(name) === 'on';
  const kind = form.dataset.traceForm;
  if (kind === 'room') {
    const name = value('name'), area = value('area');
    if (!name) return;
    const duplicate = traceActive(P.trace.rooms).some(r => r.name.toLowerCase() === name.toLowerCase() && (r.area || '').toLowerCase() === area.toLowerCase());
    if (duplicate) return flash('That room already exists in this area.');
    traceCreate('room', { name, area, order: Object.keys(P.trace.rooms).length });
  } else if (kind === 'circuit') {
    const requestedPanel = value('panelId'), newPanelTag = value('newPanelTag') || traceNextPanelName();
    const panel = requestedPanel ? tracePanel(requestedPanel) : null;
    const c = { id: traceId(), fn: value('fn'), panelId: requestedPanel, slot: value('slot'), amps: value('amps'), poles: Number(value('poles')) || 1,
      protection: value('protection'), protectionSource: value('protectionSource'), description: value('description'), breakerId: traceNewNativeId('breaker', traceId()) };
    c.breakerId = traceNewNativeId('breaker', c.id);
    if (!c.fn || traceActive(P.trace.circuits).some(x => x.fn.toLowerCase() === c.fn.toLowerCase())) return flash('Circuit identifier is blank or already in use.');
    const existingPanelTag = panel ? panel.tag : newPanelTag;
    const overlap = traceCircuitSlotConflict(c, panel || { id: '', tag: existingPanelTag });
    if (overlap) return flash(overlap);
    if (!panel) {
      c.panelId = traceCreatePanel(newPanelTag);
      if (!c.panelId) return;
    }
    traceCreate('circuit', c);
  } else if (kind === 'edit-circuit') {
    const id = form.dataset.id, c = traceCircuit(id);
    if (!c) return;
    const fields = { slot: value('slot'), amps: value('amps'), poles: Number(value('poles')) || 1, protection: value('protection'), protectionSource: value('protectionSource'), description: value('description') };
    const conflict = traceCircuitSlotConflict(Object.assign({}, c, fields));
    if (conflict) return flash(conflict);
    traceEdit('circuit', id, fields);
  } else if (kind === 'device') {
    const id = form.dataset.id, old = id ? traceDevice(id) : null;
    const recId = id || traceId();
    const circuitId = value('circuitId') || form.dataset.circuit;
    const type = value('type'), roomId = value('roomId') || '';
    const loadVA = value('loadVA').trim();
    if (loadVA && (!Number.isFinite(Number(loadVA)) || Number(loadVA) < 0)) return flash('Observed load must be a non-negative number of VA.');
    const feedValue = value('feedSource') || 'unknown';
    const [sourceType, sourceId] = feedValue === 'unknown' ? ['unknown', ''] : feedValue === 'panel' ? ['panel', traceCircuit(circuitId).panelId] : ['device', feedValue.slice(7)];
    const conductors = [...form.querySelectorAll('.trace-conductor:not(.trace-control-conductor)')].map(row => ({
      role: row.querySelector('[data-role]').value, fromPort: row.querySelector('[data-from]').value,
      toPort: row.querySelector('[data-to]').value, color: row.querySelector('[data-color]').value,
      awg: row.querySelector('[data-awg]').value,
    })).filter(c => c.role || c.fromPort || c.toPort || c.color || c.awg);
    const details = { cable: value('cable'), termination: value('termination'), gfci: value('gfci'), gfciSource: value('gfciSource'),
      rating: value('rating'), loadVA, tamper: value('tamper'), color: value('color'), height: value('height'), heightUnit: value('heightUnit'),
      split: value('split'), notes: value('notes') };
    const controlConductors = [...form.querySelectorAll('.trace-control-conductor')].map(row => ({
      fromId: row.querySelector('[data-control-from-device]').value === '__self__' ? recId : row.querySelector('[data-control-from-device]').value,
      toId: row.querySelector('[data-control-to-device]').value === '__self__' ? recId : row.querySelector('[data-control-to-device]').value,
      fromPort: row.querySelector('[data-control-from]').value, toPort: row.querySelector('[data-control-to]').value,
      role: row.querySelector('[data-control-role]').value, color: row.querySelector('[data-control-color]').value,
      awg: row.querySelector('[data-control-awg]').value,
    })).filter(c => c.role || c.fromPort || c.toPort || c.color || c.awg);
    const control = { switchId: value('switchId'), travelerFromId: value('travelerFromId'), travelerToId: value('travelerToId'),
      separateFanLight: bool('separateFanLight'), conductors: controlConductors };
    const feed = { sourceType, sourceId, conductors };
    const fields = { circuitId, type, roomId, location: value('location'), feed, verified: bool('verified'), details, control };
    if (old) {
      if (old.circuitId !== circuitId) {
        const err = traceMoveDevice(id, circuitId, fields);
        if (err) return flash(err);
      } else traceEdit('device', id, fields);
    } else {
      const c = traceCircuit(circuitId);
      if (!c) return flash('Select a valid circuit.');
      const tag = traceNextNativeTag(TRACE_MAP[type] ? SYM[TRACE_MAP[type]].prefix : 'OUT');
      traceCreate('device', { id: recId, nativeId: traceNewNativeId('device', recId), tag, order: traceActive(P.trace.devices).filter(x => x.circuitId === circuitId).length, ...fields });
    }
  }
  traceRender();
});

document.addEventListener('click', e => {
  const check = e.target.closest('[data-trace-check]');
  if (check) { $('#dlg').close(); traceOpenRecord(check.dataset.traceCheck); return; }
  if (e.target.closest('[data-trace-report-export]')) { traceExportReport(); return; }
  const btn = e.target.closest('[data-trace]');
  if (!btn) return;
  const act = btn.dataset.trace, id = btn.dataset.id || btn.dataset.device;
  if (act === 'close') traceClose();
  else if (act === 'sync') traceSync();
  else if (act === 'add-conductor') {
    const form = btn.closest('form'), id = form.dataset.id, device = traceDevice(id);
    const selectedFeed = form.querySelector('[name=feedSource]') && form.querySelector('[name=feedSource]').value;
    const feed = device && device.feed, sourceId = selectedFeed && selectedFeed.startsWith('device:') ? selectedFeed.slice(7) : feed && feed.sourceId;
    const source = sourceId && traceDevice(sourceId);
    const fromSym = selectedFeed === 'unknown' ? '' : source ? TRACE_MAP[source.type] : traceCircuit(form.dataset.circuit) ? traceBreakerSymbol(traceCircuit(form.dataset.circuit)) : '';
    const from = (SYM[fromSym] || {}).conns || [];
    const to = (SYM[TRACE_MAP[form.querySelector('[name=type]').value]] || {}).conns || [];
    const wrap = form.querySelector('[data-conductor-list]');
    wrap.insertAdjacentHTML('beforeend', traceConductorRow(wrap.children.length, {}, from.map(c => [c[2], c[2] || 'Point']), to.map(c => [c[2], c[2] || 'Point'])));
  } else if (act === 'add-control-conductor') {
    const form = btn.closest('form'), id = form.dataset.id;
    const device = traceDevice(id) || { id: '', type: form.querySelector('[name=type]').value, circuitId: form.dataset.circuit };
    const options = traceControlDeviceOptions(device, device.id);
    const fromId = form.querySelector('[name=switchId]').value || '__self__';
    const wrap = form.querySelector('[data-control-conductor-list]');
    wrap.insertAdjacentHTML('beforeend', traceControlConductorRow(wrap.children.length,
      { fromId, toId: '__self__' }, options, device, fromId));
    traceUpdateControlConductorPorts(form);
  } else if (act === 'remove-conductor' || act === 'remove-control-conductor') btn.closest('.trace-conductor, .trace-control-conductor').remove();
  else if (act === 'generate') traceGeneratePrompt(btn.dataset.id);
  else if (act === 'checks') traceShowChecks();
  else if (act === 'report') traceOpenReport();
  else if (act === 'export') traceExportReport();
  else if (act === 'move-order') traceMoveOrder(btn.dataset.id, Number(btn.dataset.dir));
  else if (act === 'delete-device') traceDeleteDevice(id);
  else if (act === 'delete-circuit') traceDeleteCircuit(id);
  else if (act === 'edit-room') traceEditRoom(id);
  else if (act === 'delete-room') traceDeleteRoom(id);
  else if (act === 'share-box') traceShareBox(id);
  else if (act === 'move-device') traceMoveDialog(id);
  else if (act === 'remove-photo') traceRemovePhoto(btn.dataset.device, btn.dataset.photo);
  else if (act === 'view-photo') {
    const data = P.assets[btn.dataset.asset];
    if (data) window.open(data, '_blank', 'noopener');
    else flash('This photo is not available on this device.');
  }
  else if (act === 'clear-cache') traceClearCache();
  else if (act === 'select-project') { traceClose(false); openFile(); }
  else if (act === 'new-project') { traceClose(false); fileNew(); }
  else if (act === 'resolve-local' || act === 'resolve-remote') traceResolveConflict(Number(btn.dataset.index), act === 'resolve-local');
  if (!traceVisible && typeof renderProps === 'function' && ['remove-photo', 'view-photo'].includes(act)) renderProps();
});
document.addEventListener('change', e => {
  const input = e.target.closest('input[data-trace-photo]');
  if (input && input.files && input.files.length) traceAddPhotos(input.dataset.tracePhoto, input.files);
  const form = e.target.closest('#trace-app form[data-trace-form=device]');
  if (form && (e.target.name === 'type' || e.target.name === 'feedSource')) {
    traceUpdateFieldVisibility(document.getElementById('trace-app'));
    traceUpdateConductorPorts(form);
  }
  if (form && (e.target.name === 'type' || e.target.name === 'switchId' || e.target.closest('.trace-control-conductor'))) {
    traceUpdateControlConductorPorts(form);
  }
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#trace' && !traceVisible) traceOpen(false);
  else if (location.hash !== '#trace' && traceVisible) traceClose(false);
});
window.addEventListener('online', () => { if (traceOps.length) traceSync(); else { traceSyncState = 'saved'; traceRender(true); } });
window.addEventListener('offline', () => { traceSyncState = 'offline'; traceRender(true); });
window.addEventListener('beforeunload', e => {
  if (traceOps.length) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && traceVisible && !$('#dlg').open) { e.preventDefault(); traceClose(); return; }
  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 't') return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || $('#dlg').open) return;
  e.preventDefault(); traceOpen();
});
