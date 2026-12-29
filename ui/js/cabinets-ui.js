// ---------- cabinets: commands, dialogs, Properties and dragging on the cabinet page ----------
Object.assign(RI, {
  cab: '<svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="6" fill="#dfe6ee" stroke="#2b3442" stroke-width="1.1"/><path d="M10 2v6" stroke="#2b3442"/><rect x="2" y="11" width="16" height="7" fill="#ecd3a6" stroke="#2b3442" stroke-width="1.1"/><path d="M10 11v7M2 13.4h16" stroke="#2b3442"/></svg>',
  cabnew: '<svg viewBox="0 0 20 20"><rect x="2" y="7" width="12" height="11" fill="#ecd3a6" stroke="#2b3442" stroke-width="1.1"/><path d="M8 10v8M2 10h12" stroke="#2b3442"/><path d="M13.5 3.5h5M16 1v5" stroke="#2f7d32" stroke-width="1.6"/></svg>',
  cabbase: '<svg viewBox="0 0 20 20"><rect x="4" y="6" width="12" height="10" fill="#ecd3a6" stroke="#2b3442" stroke-width="1.1"/><path d="M4 9h12M10 9v7" stroke="#2b3442"/><path d="M5.5 16v2h9v-2M2.5 4.8h15" stroke="#2b3442" fill="none" stroke-width="1.2"/></svg>',
  cabwall: '<svg viewBox="0 0 20 20"><path d="M2 2.5h16" stroke="#2b3442" stroke-width="1.6"/><rect x="4" y="4" width="12" height="10" fill="#dfe6ee" stroke="#2b3442" stroke-width="1.1"/><path d="M10 4v10" stroke="#2b3442"/></svg>',
  cabfill: '<svg viewBox="0 0 20 20"><path d="M2 3v14M18 3v14" stroke="#2b3442" stroke-width="1.6"/><path d="M4 10h12M6.5 7.5L4 10l2.5 2.5M13.5 7.5L16 10l-2.5 2.5" fill="none" stroke="#1f5fbf" stroke-width="1.3"/></svg>',
  cableft: '<svg viewBox="0 0 20 20"><rect x="9" y="5" width="8" height="10" fill="#ecd3a6" stroke="#2b3442"/><path d="M7 10H2M4.5 7.5L2 10l2.5 2.5" fill="none" stroke="#1f5fbf" stroke-width="1.4"/></svg>',
  cabright: '<svg viewBox="0 0 20 20"><rect x="3" y="5" width="8" height="10" fill="#ecd3a6" stroke="#2b3442"/><path d="M13 10h5M15.5 7.5L18 10l-2.5 2.5" fill="none" stroke="#1f5fbf" stroke-width="1.4"/></svg>',
});
Object.assign(CMDS, {
  newCabinets: ['New cabinets', 'cabnew', 'newCabinets'], cabFromFloor: ['Cabinets on wall', 'cab', 'cabFromFloor'], cabFromFrame: ['Cabinets on this wall', 'cab', 'cabFromFrame'],
  cabSizeDlg: ['Wall and sizes', 'cab', 'cabSizeDlg'], cabBoxDlg: ['Construction', 'cabbase', 'cabBoxDlg'], cabFrontDlg: ['Doors and drawers', 'cabwall', 'cabFrontDlg'], cabSheetDlg: ['Sheets and boards', 'report', 'cabSheetDlg'],
  cabAddBase: ['Add base cabinet', 'cabbase', 'cabAddBase'], cabAddWall: ['Add wall cabinet', 'cabwall', 'cabAddWall'], cabLeft: ['Move left', 'cableft', 'cabLeft'], cabRight: ['Move right', 'cabright', 'cabRight'],
  cabFill: ['Fill the wall', 'cabfill', 'cabFill'], cabMatch: ['Line up wall cabinets', 'cab', 'cabMatch'],
  cabGoPlans: ['Build plans', 'report', 'cabGoPlans'], cabGoCuts: ['Cut list', 'report', 'cabGoCuts'], cabGoMat: ['Materials', 'report', 'cabGoMat'], cabExportXlsx: ['Cabinet Excel', 'xlsx', 'cabExportXlsx'],
});
const cabGoReport = kind => { const C = cabOf(page()) || (P.cabinets || []).find(c => c.id === page().cab) || (P.cabinets || [])[0]; if (!C) { flash('No cabinets in the project yet'); return; } const r = REPORTS.find(x => x.report === kind && x.cab === C.id); if (r) goPage(r.id); else flash('That report is turned off in Project properties'); };
Object.assign(ACTIONS, {
  newCabinets: () => newCabDlg(), cabFromFloor, cabFromFrame, cabSizeDlg: () => cabSectionDlg('size'), cabBoxDlg: () => cabSectionDlg('box'), cabFrontDlg: () => cabSectionDlg('front'), cabSheetDlg: () => cabSectionDlg('sheet'),
  cabAddBase: () => cabAdd('base'), cabAddWall: () => cabAdd('wall'), cabLeft: () => cabShift(-1), cabRight: () => cabShift(1), cabFill: cabRefill, cabMatch,
  cabGoPlans: () => cabGoReport('cabplan'), cabGoCuts: () => cabGoReport('cabcut'), cabGoMat: () => cabGoReport('cabmat'), cabExportXlsx,
});

// ---------- settings fields, shared by the dialogs and Properties ----------
const CAB_SECTIONS = { size: 'Wall and sizes', box: 'Construction', front: 'Doors and drawers', sheet: 'Sheets and boards' };
function cabFields(C, section) {
  const F = [], f = (k, label, type, o) => F.push(Object.assign({ k, label, type: type || 'len' }, o || {}));
  if (section === 'size') {
    f('name', 'Name', 'text');
    if (!C.src) { f('len', 'Wall length'); f('ceil', 'Ceiling height'); }
    f('fillL', 'Filler at the left end', 'len0'); f('fillR', 'Filler at the right end', 'len0');
    f('base.on', 'Base cabinets', 'check');
    if (C.base.on) { f('base.d', 'Base depth'); f('base.h', 'Base height'); f('base.kickH', 'Toe kick height', 'len0'); f('base.kickD', 'Toe kick depth', 'len0'); f('top.on', 'Countertop', 'check'); if (C.top.on) { f('top.t', 'Countertop thickness'); f('top.over', 'Countertop overhang', 'len0'); } }
    f('wall.on', 'Wall cabinets', 'check');
    if (C.wall.on) { f('wall.d', 'Wall cabinet depth'); f('wall.h', 'Wall cabinet height'); f('wall.z', 'Bottom above the floor'); }
  } else if (section === 'box') {
    f('box.build', 'Construction', 'sel', { opts: [['frame', 'Face frame'], ['frameless', 'Frameless']] });
    f('box.t', 'Box plywood thickness', 'thick'); f('box.back', 'Back thickness', 'thick'); f('box.drawer', 'Drawer box thickness', 'thick');
    if (C.box.build === 'frame') { f('box.frameW', 'Face frame width'); f('box.frameT', 'Face frame thickness', 'thick'); }
  } else if (section === 'front') {
    f('front.style', 'Door style', 'sel', { opts: [['slab', 'Slab (flat)'], ['shaker', 'Shaker (frame and panel)']] });
    f('front.t', 'Front thickness', 'thick'); f('front.drawerH', 'Top drawer front height');
    f('front.gap', 'Gap between fronts', 'len0'); if (C.box.build === 'frame') f('front.over', 'Overlay on the frame'); if (C.front.style === 'shaker') f('front.rail', 'Shaker frame width');
  } else if (section === 'sheet') { f('sheet.l', 'Sheet length'); f('sheet.w', 'Sheet width'); f('sheet.board', 'Board length'); f('sheet.kerf', 'Saw cut width', 'len0'); }
  return F;
}
const cabShow = (C, fd) => { const v = getPath(C, fd.k); return fd.type === 'check' ? !!v : fd.type === 'thick' ? cabThick(v) : fd.type.startsWith('len') ? fmtCut(v) : String(v ?? ''); };
function cabSet(C, fd, raw) {
  let v = raw;
  if (fd.type === 'thick' || fd.type.startsWith('len')) { v = parseLength(raw); if (v == null || v < 0 || (v === 0 && fd.type !== 'len0')) return `Could not read "${raw}" as a length for ${fd.label.toLowerCase()}.`; }
  else if (fd.type === 'check') v = !!raw; else if (fd.k === 'name' && !v) return 'Enter a name.';
  setPath(C, fd.k, v);
  if (fd.k === 'base.on' && v && !C.base.units.length) C.base.units = cabFillRow(C, 'base');
  if (fd.k === 'wall.on' && v && !C.wall.units.length) C.wall.units = cabFillRow(C, 'wall');
  return '';
}
function cabSectionDlg(section) {
  const C = cabOf(page()); if (!C) { flash('Open a cabinet page first'); return; }
  const fields = cabFields(C, section);
  dialog(`${C.name}: ${CAB_SECTIONS[section]}`, fields.map(fd => [fd.k, fd.label, cabShow(C, fd), fd.type === 'check' ? 'check' : fd.opts ? 'select' : 'text', fd.opts]), v => {
    const tmp = clone(C); for (const fd of fields) { if (fd.type !== 'check' && v[fd.k] === cabShow(C, fd)) continue; const e = cabSet(tmp, fd, v[fd.k]); if (e) { alert(e); return false; } }
    commit(() => Object.assign(C, tmp)); flash(CAB_SECTIONS[section] + ' updated');
  }, 'OK', section === 'size' ? '<div class="note">Cabinets without a width of their own share what is left of the wall. Depths and heights are the box with its face frame, without doors.</div>' : section === 'box' ? '<div class="note">Plywood is often thinner than its name. Measure yours and enter the real thickness, for example 23/32"; every piece follows.</div>' : '');
}
function cabUnitFields(C, row, u) {
  const F = [], f = (k, label, type, o) => F.push(Object.assign({ k, label, type }, o || {}));
  const olen = (k, label, ph, min) => f(k, label, 'olen', { ph, get: () => u[k] ? fmtCut(u[k]) : '', set: (x, raw) => { if (raw === '') { x[k] = null; return ''; } const v = parseLength(raw); if (v == null || v <= 0) return `Could not read "${raw}" as a length.`; if (min && v < min - 0.01) return `${label} must be at least ${fmtCut(min)}.`; x[k] = v; return ''; } });
  const q = cabLayout(C).rows[row] && cabLayout(C).rows[row].list.find(x => x.u.id === u.id);
  f('type', 'Type', 'sel', { opts: CAB_TYPES[row], get: () => u.type, set: (x, v) => { x.type = v; return ''; } });
  olen('w', 'Width', q ? 'shared, ' + fmtCut(q.w) : 'shared', cabGap(u) ? 0 : cabMinW());
  if (cabGap(u)) { f('label', 'Label', 'text', { get: () => u.label || '', set: (x, v) => { x.label = v; return ''; } }); return F; }
  olen('d', 'Depth', fmtCut(C[row].d)); if (row === 'wall') olen('h', 'Height', fmtCut(C.wall.h));
  if (u.type === 'drawers') f('drawers', 'Drawers', 'sel', { opts: [1, 2, 3, 4, 5, 6].map(n => [String(n), String(n)]), get: () => String(u.drawers || 3), set: (x, v) => { x.drawers = +v; return ''; } });
  else {
    if (u.type !== 'open') f('doors', 'Doors', 'sel', { opts: [['0', 'Automatic'], ['1', '1'], ['2', '2']], get: () => String(u.doors || 0), set: (x, v) => { x.doors = +v; return ''; } });
    f('shelves', 'Shelves', 'num', { ph: 'automatic', get: () => u.shelves == null ? '' : String(u.shelves), set: (x, v) => { if (v === '') { x.shelves = null; return ''; } const n = Math.round(+v); if (!(n >= 0 && n <= 8)) return 'Enter 0 to 8 shelves, or leave it empty.'; x.shelves = n; return ''; } });
  }
  return F;
}
function cabFind(C, id) { for (const row of ['base', 'wall']) { const i = C[row].units.findIndex(u => u.id === id); if (i >= 0) return { row, i, u: C[row].units[i] }; } return null; }

// ---------- new cabinets ----------
function addCabinets(C) {
  commit(() => { if (!P.cabinets) P.cabinets = []; P.cabinets.push(C); const pg = syncCabPages(C); sortPages(); curId = pg.id; sel.clear(); });
  zoomFit(); flash(C.name + ' added');
}
const cabCommon = d => [['bd', 'Base cabinet depth', fmtCut(d.base.d)], ['wd', 'Wall cabinet depth', fmtCut(d.wall.d)], ['rows', 'Cabinets', 'both', 'select', [['both', 'Base and wall cabinets'], ['base', 'Base cabinets only'], ['wall', 'Wall cabinets only']]],
  ['build', 'Construction', d.box.build, 'select', [['frame', 'Face frame'], ['frameless', 'Frameless']]], ['style', 'Door style', 'slab', 'select', [['slab', 'Slab (flat)'], ['shaker', 'Shaker (frame and panel)']]]];
function cabApply(C, v) {
  const bd = parseLength(v.bd), wd = parseLength(v.wd); if (!(bd > 0) || !(wd > 0)) { alert('Enter the depth of the cabinets, for example 24".'); return false; }
  C.base.d = bd; C.wall.d = wd; C.base.on = v.rows !== 'wall'; C.wall.on = v.rows !== 'base'; C.box.build = v.build; C.front.style = v.style;
  const g = cabGeom(C); if (g.len - C.fillL - C.fillR < cabMinW()) { alert('The wall is too short for a cabinet.'); return false; }
  if (C.base.on) C.base.units = cabFillRow(C, 'base'); if (C.wall.on) C.wall.units = cabFillRow(C, 'wall');
  addCabinets(C); return true;
}
const CAB_NOTE = 'The wall is filled with equal cabinets. Then click a cabinet to change its width, type, depth, doors or drawers, or drag the line between two cabinets; the others share the rest of the wall.';
function newCabDlg() {
  const d = newCabinets('x');
  dialog('New cabinets', [['name', 'Name', 'Cabinets ' + ((P.cabinets || []).length + 1)], ['len', 'Wall length', cmet() ? '3600' : "12'"], ['ceil', 'Ceiling height', cmet() ? '2400' : "8'"], ...cabCommon(d)], v => {
    const len = parseLength(v.len), ceil = parseLength(v.ceil); if (!(len > 0) || !(ceil > 0)) { alert("Enter the length of the wall and the ceiling height, for example 12'6\"."); return false; }
    return cabApply(newCabinets(v.name || 'Cabinets', { len, ceil }), v);
  }, 'Create', `<div class="note">${CAB_NOTE} For a wall that is already drawn, select it on the floor plan and use Cabinets on wall.</div>`);
}
function cabFromFloor() {
  const pg = page(); if (!isFloor(pg)) { flash('Select a wall on a floor plan first'); return; }
  const f = [...sel].map(findFp).find(x => x && x.kind === 'shape' && isWall(x.s)); if (!f) { flash('Select a wall on the floor plan first'); return; }
  const rooms = cabWallRooms(f.lv, f.s), d = newCabinets('x');
  if (!rooms.length) { const ax = wallAxis(f.s), k = lvScale(f.lv), at = ax.len * k / 2; for (const side of ['L', 'R']) { const [x0, x1] = cabWallSpan(f.lv, f.s, side, at); rooms.push({ side, at, x0, x1, name: side === 'L' ? 'Side 1' : 'Side 2' }); } }
  dialog('Cabinets on a wall', [['name', 'Name', rooms[0].name + ' cabinets'], ['room', 'Room', '0', 'select', rooms.map((r, i) => [String(i), `${r.name}, ${formatLength(r.x1 - r.x0)} wall`])], ...cabCommon(d)], v => {
    const r = rooms[+v.room]; return cabApply(newCabinets(v.name || r.name, { src: { kind: 'wall', level: f.lv.id, wall: f.s.id, side: r.side, at: r.at } }), v);
  }, 'Create', `<div class="note">The length is measured from wall face to wall face and follows the floor plan. Cabinets leave doors and windows free. ${CAB_NOTE}</div>`);
}
function cabFromFrame() {
  const pg = page(), b = bldOf(pg); if (!b || !isFrame(pg) || isDeck(b) || ['plan', 'floor', 'roof'].includes(pg.view)) { flash('Open a framing wall elevation first'); return; }
  const key = frameWallKey(pg);
  dialog('Cabinets on this wall', [['name', 'Name', b.name + ' cabinets'], ...cabCommon(newCabinets('x'))], v => cabApply(newCabinets(v.name || 'Cabinets', { src: { kind: 'fwall', bld: b.id, wall: key } }), v),
    'Create', `<div class="note">The cabinets go on the inside of the wall and follow its length. ${CAB_NOTE}</div>`);
}

// ---------- changing the cabinets ----------
function cabAdd(row) {
  const C = cabOf(page()); if (!C) { flash('Open a cabinet page first'); return; }
  const f = [...sel].map(id => cabFind(C, id)).find(x => x && x.row === row), u = cabU(row);
  commit(() => { C[row].on = true; C[row].units.splice(f ? f.i + 1 : C[row].units.length, 0, u); sel = new Set([u.id]); });
  const L = cabLayout(C); flash(L.errs[0] || (row === 'base' ? 'Base' : 'Wall') + ' cabinet added');
}
function cabShift(d) {
  const C = cabOf(page()), f = C && [...sel].map(id => cabFind(C, id)).find(Boolean); if (!f) { flash('Select a cabinet first'); return; }
  const a = C[f.row].units, j = f.i + d; if (j < 0 || j >= a.length) return;
  commit(() => { [a[f.i], a[j]] = [a[j], a[f.i]]; });
}
function cabRefill() {
  const C = cabOf(page()); if (!C) { flash('Open a cabinet page first'); return; }
  if (!confirm('Replace the cabinets on this page with equal ones that fill the wall?')) return;
  commit(() => { for (const row of ['base', 'wall']) if (C[row].on) C[row].units = cabFillRow(C, row); sel.clear(); }); flash('Wall filled');
}
function cabMatch() {
  const C = cabOf(page()); if (!C || !C.base.on || !C.wall.on) { flash('Open a page with base and wall cabinets first'); return; }
  commit(() => { C.wall.units = C.base.units.map((b, i) => { const w = C.wall.units[i]; return b.type === 'range' ? cabU('wall', 'gap', b.w, { label: b.label === 'Range' ? 'Hood' : b.label }) : Object.assign(w && !cabGap(w) ? w : cabU('wall'), { w: b.w }); }); sel.clear(); });
  flash('Wall cabinets lined up with the base cabinets');
}
function cabDelete() {
  const C = cabOf(page()); if (!C) return; const ids = [...sel].filter(id => cabFind(C, id)); if (!ids.length) return;
  commit(() => { for (const row of ['base', 'wall']) C[row].units = C[row].units.filter(u => !ids.includes(u.id)); sel.clear(); });
  flash(ids.length > 1 ? ids.length + ' cabinets deleted' : 'Cabinet deleted');
}
function cabDeletePage(pg) {
  const C = cabOf(pg); if (!P.pages.some(p => p !== pg)) { alert('A project needs at least one page besides these cabinets.'); return; }
  if (!confirm(`Delete the cabinets "${C ? C.name : ''}" with their build plans and cut lists?`)) return;
  commit(() => { const i = pageIdx(pg); P.cabinets = (P.cabinets || []).filter(x => x !== C); P.pages = P.pages.filter(p => p !== pg); curId = P.pages[Math.min(Math.max(0, i - 1), P.pages.length - 1)].id; sel.clear(); });
}
function cabDuplicate(pg) {
  const C = cabOf(pg); if (!C) return;
  commit(() => { const n = clone(C); n.id = uid(); n.name = C.name + ' copy'; for (const r of ['base', 'wall']) for (const u of n[r].units) u.id = uid(); P.cabinets.push(n); const np = syncCabPages(n); sortPages(); curId = np.id; sel.clear(); });
  flash('Cabinets duplicated');
}

// ---------- mouse: select a cabinet, drag the line between two ----------
let cabdrag = null;
function cabDown(e, pg, mx) {
  const C = cabOf(pg); if (!C) return;
  const ed = e.target.closest('[data-cabedge]');
  if (ed) {
    const [row, i] = ed.dataset.cabedge.split(':'), list = cabLayout(C).rows[row].list;
    cabdrag = { C, row, i: +i, start: mx, w0: list[+i].w, w1: list[+i + 1] ? list[+i + 1].w : null, pre: snapshot(), moved: false }; return;
  }
  const id = hitId(e);
  if (id && cabFind(C, id)) { if (e.shiftKey || e.ctrlKey) { sel.has(id) ? sel.delete(id) : sel.add(id); } else sel = new Set([id]); render(); return; }
  if (sel.size) { sel.clear(); render(); }
}
function cabMove(pg, mx) {
  if (!cabdrag) { $('#st-pos').textContent = 'Page ' + pageName(pg); return; }
  const d = cabdrag, xf = FRAME_XF.get(pg.id), us = d.C[d.row].units, a = us[d.i], b = us[d.i + 1], step = PREFS.snap ? (cmet() ? 10 : IN_MM / 2) : cmet() ? 1 : IN_MM / 16, lo = cabMinW();
  let w = Math.round((d.w0 + (mx - d.start) * xf.k) / step) * step; w = Math.max(lo, d.w1 != null ? Math.min(d.w0 + d.w1 - lo, w) : w);
  if (Math.abs(w - d.w0) < 0.01 && !d.moved) return;
  a.w = w; if (b) b.w = d.w0 + d.w1 - w; d.moved = true; renderCanvas();
  $('#st-pos').textContent = b ? `Widths ${fmtCut(a.w)} and ${fmtCut(b.w)}` : `Width ${fmtCut(a.w)}`;
}
function cabUp() {
  if (!cabdrag) return false; const d = cabdrag; cabdrag = null;
  if (d.moved) { pushUndo(d.pre); markDirty(); sel = new Set([d.C[d.row].units[d.i].id]); render(); }
  return true;
}

// ---------- Properties ----------
function renderCabProps(pg) {
  const el = $('#props'), C = cabOf(pg);
  if (!C) { el.innerHTML = '<div class="ident">Cabinets</div><div class="note">The cabinets for this page were deleted.</div>'; return; }
  const L = cabLayout(C), fs = [...sel].map(id => cabFind(C, id)).filter(Boolean);
  const inp = (scope, fd, val) => {
    const id = scope + '.' + fd.k;
    if (fd.type === 'check') return `<div class="prow"><label>${esc(fd.label)}</label><input type="checkbox" data-k="${esc(id)}" ${val ? 'checked' : ''} style="width:auto"></div>`;
    if (fd.opts) return row(id, esc(fd.label), '', 'select', fd.opts.map(([v, l]) => `<option value="${esc(v)}" ${String(val) === v ? 'selected' : ''}>${esc(l)}</option>`).join(''));
    return row(id, esc(fd.label), val, 'text', fd.ph ? `placeholder="${esc(fd.ph)}"` : '');
  };
  const note = (t, c) => `<div class="note" style="color:var(--${c})">${esc(t)}</div>`;
  if (fs.length) {
    const f = fs[0], q = L.rows[f.row] && L.rows[f.row].list.find(x => x.u === f.u || x.u.id === f.u.id);
    const title = fs.length > 1 ? fs.length + ' cabinets' : q && q.label ? 'Cabinet ' + q.label : f.u.label || 'Open space';
    const mine = q && q.label ? L.errs.map(t => [t, 'err']).concat(L.warns.map(t => [t, 'warn'])).filter(([t]) => t.startsWith(q.label + ' ')).map(([t, c]) => note(t, c)).join('') : '';
    el.innerHTML = `<div class="ident">${esc(title)}</div><div class="sub">${esc(C.name)}${q && q.B ? ` · ${fmtCut(q.B.W)} x ${fmtCut(q.B.H)} x ${fmtCut(q.B.D)}` : ''}</div>${mine}
      ${fs.length === 1 ? `<div class="pgrp"><h4>Cabinet</h4>${cabUnitFields(C, f.row, f.u).map(fd => inp('cbu', fd, fd.get())).join('')}<div class="note">Leave the width empty to share what is left of the wall.</div></div>` : ''}
      <div class="btnrow">${fs.length === 1 ? '<button class="btn small" data-act="cabLeft">Move left</button><button class="btn small" data-act="cabRight">Move right</button>' : ''}<button class="btn small" data-act="${f.row === 'base' ? 'cabAddBase' : 'cabAddWall'}">Add beside it</button><button class="btn small" data-act="delSel">Delete</button></div>`;
    return;
  }
  const src = C.src ? (L.geom.lost ? 'wall deleted' : C.src.kind === 'wall' ? 'follows a floor plan wall' : 'follows a framing wall') : 'typed wall length';
  el.innerHTML = `<div class="ident">${esc(C.name)}</div><div class="sub">Cabinets · ${src}</div>
    <div class="note">${L.cabs.length} cabinets on ${fmtLong(L.len)} of wall, ${L.sheets.length} plywood sheets${L.boards.length ? ` and ${L.boards.length} boards` : ''}. Click a cabinet to change it, or drag the line between two.</div>
    ${L.errs.map(t => note(t, 'err')).join('')}${L.warns.map(t => note(t, 'warn')).join('')}
    <div class="btnrow"><button class="btn small" data-act="cabAddBase">Add base cabinet</button><button class="btn small" data-act="cabAddWall">Add wall cabinet</button><button class="btn small" data-act="cabGoPlans">Build plans</button><button class="btn small" data-act="cabGoCuts">Cut list</button></div>
    ${Object.keys(CAB_SECTIONS).map(s => `<div class="pgrp"><h4>${CAB_SECTIONS[s]}</h4>${cabFields(C, s).map(fd => inp('cb', fd, cabShow(C, fd))).join('')}</div>`).join('')}`;
}
function cabPropChange(scope, key, v) {
  if (scope !== 'cb' && scope !== 'cbu') return false;
  const C = cabOf(page()); if (!C) return true; const tmp = clone(C); let e = '';
  if (scope === 'cb') { const fd = Object.keys(CAB_SECTIONS).flatMap(s => cabFields(C, s)).find(x => x.k === key); if (!fd) return true; e = cabSet(tmp, fd, v); }
  else { const f = [...sel].map(id => cabFind(C, id)).find(Boolean); if (!f) return true; const fd = cabUnitFields(C, f.row, f.u).find(x => x.k === key); if (!fd) return true; e = fd.set(cabFind(tmp, f.u.id).u, v); }
  if (e) { flash(e); renderProps(); return true; }
  commit(() => Object.assign(C, tmp)); return true;
}
