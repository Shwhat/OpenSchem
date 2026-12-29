// ---------- state changes ----------
function snapshot() { return JSON.stringify(P, (k, v) => k === 'assets' ? undefined : v); }
function restore(json) { const as = P.assets; P = JSON.parse(json); P.assets = as; ensureProject(P); }
function pushUndo(snap) { undoStack.push(snap || snapshot()); if (undoStack.length > 150) undoStack.shift(); redoStack = []; }
function commit(fn, o = {}) { pushUndo(); fn(); markDirty(); render(o); }
function markDirty() { dirty = true; P.modified = today(); const r = activeRev(); const pg = page(); if (r && pg && !pg.report) { pg.revs = pg.revs || []; if (!pg.revs.includes(r)) pg.revs.push(r); } }
function undo() {
  if (!undoStack.length) return;
  const traceBefore = P.trace ? JSON.parse(JSON.stringify(P.trace)) : null;
  redoStack.push(snapshot()); restore(undoStack.pop());
  if (traceBefore && typeof traceGenerationStateRestored === 'function') traceGenerationStateRestored(traceBefore, P.trace);
  afterLoadState(); markDirty(); render(); flash('Undo');
}
function redo() {
  if (!redoStack.length) return;
  const traceBefore = P.trace ? JSON.parse(JSON.stringify(P.trace)) : null;
  undoStack.push(snapshot()); restore(redoStack.pop());
  if (traceBefore && typeof traceGenerationStateRestored === 'function') traceGenerationStateRestored(traceBefore, P.trace);
  afterLoadState(); markDirty(); render(); flash('Redo');
}
function afterLoadState() { if (!P.pages.find(p => p.id === curId)) curId = P.pages[0].id; const C = cabOf(page()); for (const id of [...sel]) if (!findItem(id) && !(C && cabFind(C, id))) sel.delete(id); }

let flashT;
function flash(m) { $('#st-msg').textContent = m; clearTimeout(flashT); flashT = setTimeout(() => $('#st-msg').textContent = '', 2600); }

// ---------- main render ----------
let symKey = '', lastSchemId = null;
function render0(o = {}) {
  buildIndex(); if (syncDeviceBoxes()) buildIndex(); NETS = computeNets(); WN = computeWireNumbers(); REPORTS = buildReports();
  applyLayerStyles(); renderCanvas();
  renderPages(); renderPageTabs(); renderToolbar();
  const sk = `${isFloor(page())}|${S().industrial}|${S().fpSymbols}|${projStd()}|${isPneuPage(page())}`; if (sk !== symKey) { symKey = sk; renderSymbols(); }
  if (!$('#tab-devices').classList.contains('hidden')) renderDevices();
  if (o.props !== false) renderProps();
  renderTodo();
  renderStatus(); updateTitle();
}
function renderCanvas() { useSheet(page()); $('#content').innerHTML = pageSVG(page()); applyView(); }
function updateTitle() {
  const n = host.fileLabel(filePath) + (dirty ? ' *' : '');
  $('#docname').textContent = `${P.name}  |  ${n}`;
  host.title(`${dirty ? '* ' : ''}${P.name} - OpenSchem`);
  host.setDirty(dirty);
}

function render(o) { if (P && typeof refreshAutoRooms === 'function') refreshAutoRooms(); return render0(o); }
