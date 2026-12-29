// ---------- cabinets: a wall of base and wall cabinets, their parts, sheet layouts and materials ----------
// A cabinet run in P.cabinets: { id, name, len, ceil, src, last, fillL, fillR, base, wall, top, box, front, base.units, wall.units }.
// len is the wall length typed in; src links the run to a wall and replaces it:
//   { kind: 'wall', level, wall, side: 'L'|'R', at }   a floor plan wall, face to face of the room around the point at
//   { kind: 'fwall', bld, wall }                       the inside of a framing wall
// last keeps the last wall found, so a run whose wall is deleted keeps working. All lengths are real mm.
// A unit is { id, type, w, d, h, doors, drawers, shelves, label }. w null: the cabinet shares what is left of the wall
// with the others that have no width of their own. d and h (wall cabinets, tops lined up) null: the size of the row.
// Coordinates of one cabinet: x from its left side, y from the front of the box to the wall, z up from its bottom.
const isCab = pg => pg && pg.kind === 'cab';
const cabOf = pg => pg && (P.cabinets || []).find(c => c.id === pg.cab);
const cmet = () => unitsOf() === 'metric';
const CAB_TYPES = {
  base: [['door', 'Drawer over doors'], ['doors', 'Doors'], ['drawers', 'Drawers'], ['sink', 'Sink (no drawer)'], ['open', 'Open shelves'], ['gap', 'Appliance under the counter'], ['range', 'Open space (range, refrigerator)']],
  wall: [['doors', 'Doors'], ['open', 'Open shelves'], ['gap', 'Open space (hood, window)']],
};
const cabTypeName = (row, t) => (CAB_TYPES[row].find(x => x[0] === t) || ['', t])[1];
const cabGap = u => u.type === 'gap' || u.type === 'range';
const CABCACHE = new Map();
// cut sizes stay on the ruler: 1/16 inch or 1 mm, rounded down so parts never come out too long
const cabFl = v => { const s = cmet() ? 1 : IN_MM / 16; return Math.floor(v / s + 1e-6) * s; };
const cabU = (row, type, w, o) => Object.assign({ id: uid(), type: type || (row === 'base' ? 'door' : 'doors'), w: w == null ? null : w, d: null, h: null, doors: 0, drawers: 3, shelves: null, label: '' }, o || {});
function newCabinets(name, o = {}) {
  const m = cmet(), v = (mm, i) => m ? mm : i * IN_MM;
  const C = { id: uid(), name, len: v(3600, 144), ceil: v(2400, 96), src: null, last: null, fillL: v(40, 1.5), fillR: v(40, 1.5),
    base: { on: true, d: v(600, 24), h: v(870, 34.5), kickH: v(100, 4), kickD: v(75, 3), units: [] },
    wall: { on: true, d: v(350, 12), h: v(720, 30), z: v(1400, 54), units: [] },
    top: { on: true, t: v(30, 1.5), over: v(38, 1.5) },
    box: { build: m ? 'frameless' : 'frame', t: v(18, 0.75), back: v(6, 0.25), drawer: v(12, 0.5), frameW: v(40, 1.5), frameT: v(18, 0.75) },
    front: { style: 'slab', t: v(18, 0.75), gap: v(3, 0.125), over: v(12, 0.5), drawerH: v(150, 6), rail: v(60, 2.25) },
    sheet: { l: v(2440, 96), w: v(1220, 48), kerf: v(3, 0.125), board: v(2400, 96) } };
  return Object.assign(C, o);
}
function syncCabPages(C) {
  let pg = P.pages.find(p => isCab(p) && p.cab === C.id);
  if (!pg) { pg = { id: uid(), kind: 'cab', cab: C.id, num: '1', desc: 'Cabinets', fn: '', loc: '', items: [], wires: [], cables: [], gfx: [] }; P.pages.push(pg); }
  pg.desc = 'Cabinets'; return pg;
}

// ---------- the wall ----------
// the clear stretch of one side of a floor plan wall around a point (real mm along the wall): from the face of the wall
// on one side to the face of the wall on the other
function cabWallSpan(lv, w, side, at) {
  const k = lvScale(lv), ax = wallAxis(w), sg = side === 'L' ? 1 : -1, off = (side === 'L' ? ax.L : ax.R) + sg * 300 / k, s0 = at / k;
  let lo = 0, hi = ax.len;
  const loc = p => [(p[0] - w.a[0]) * ax.u[0] + (p[1] - w.a[1]) * ax.u[1], (p[0] - w.a[0]) * ax.n[0] + (p[1] - w.a[1]) * ax.n[1] - off];
  for (const o of lvWalls(lv)) {
    if (o === w) continue; const ps = wallPoly(o).map(loc);
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = ps[i], [x1, y1] = ps[(i + 1) % 4]; if ((y0 > 0) === (y1 > 0)) continue;
      const x = x0 + (x1 - x0) * y0 / (y0 - y1); if (x <= s0) lo = Math.max(lo, x); else hi = Math.min(hi, x);
    }
  }
  return [lo * k, hi * k];
}
// the rooms along both sides of a floor plan wall: { side, at, x0, x1, name }
function cabWallRooms(lv, w) {
  const k = lvScale(lv), ax = wallAxis(w), out = [];
  for (const side of ['L', 'R']) for (let i = 0; i < 40; i++) {
    const s = ax.len * (i + 0.5) / 40, off = (side === 'L' ? ax.L : ax.R) + (side === 'L' ? 1 : -1) * 150 / k, r = roomAt(lv, axPt(w, ax, s, off));
    if (!r) continue; const [x0, x1] = cabWallSpan(lv, w, side, s * k);
    if (!out.some(q => q.side === side && Math.abs(q.x0 - x0) < 5)) out.push({ side, at: s * k, x0, x1, name: r.name || 'Room' });
  }
  return out;
}
function cabSourceGeom(C) {
  const s = C.src; if (!s) return { len: C.len, H: C.ceil, holes: [] };
  const g = tileSourceGeom({ src: s.kind === 'fwall' ? Object.assign({ face: 'in' }, s) : s }); if (!g || !g.len) return null;
  let x0 = 0, x1 = g.len;
  if (s.kind === 'wall') { const lv = P.levels.find(l => l.id === s.level), w = wallById(lv, s.wall), sp = cabWallSpan(lv, w, s.side, s.at); [x0, x1] = wallSideFlip(w, s.side) ? [g.len - sp[1], g.len - sp[0]] : sp; }
  const holes = g.holes.filter(h => ['Door', 'Window', 'Opening'].includes(h.label)).map(h => { const b = bboxOf([h.pts]); return { x0: Math.max(0, b[0] - x0), x1: Math.min(x1 - x0, b[2] - x0), y0: b[1], y1: b[3], label: h.label }; }).filter(h => h.x1 - h.x0 > 1);
  return { len: cabFl(x1 - x0), H: g.H, holes };
}
function cabGeom(C) {
  const g = cabSourceGeom(C);
  if (g) { if (C.src) C.last = clone(g); return g; }
  return Object.assign({}, C.last || { len: C.len, H: C.ceil, holes: [] }, { lost: true });
}

// ---------- filling the wall ----------
const cabMaxW = () => cmet() ? 900 : 36 * IN_MM;
const cabMinW = () => cmet() ? 150 : 6 * IN_MM;
const cabCount = len => Math.max(1, Math.ceil((len - 1) / cabMaxW()));
const cabRowBand = (C, row) => row === 'base' ? [0, C.base.h + (C.top.on ? C.top.t : 0)] : [C.wall.z, C.wall.z + C.wall.h];
// cabinets for one row: equal widths over the whole wall, or on each side of the doors and windows in the way
function cabFillRow(C, row, n) {
  const g = cabGeom(C), [z0, z1] = cabRowBand(C, row), x0 = C.fillL, x1 = g.len - C.fillR, units = [];
  const bl = g.holes.filter(h => h.y0 < z1 - 1 && h.y1 > z0 + 1).map(h => ({ a: Math.max(x0, h.x0), b: Math.min(x1, h.x1), label: h.label })).filter(h => h.b > h.a + 1).sort((p, q) => p.a - q.a);
  if (!bl.length) { for (let i = 0, c = n || cabCount(x1 - x0); i < c; i++) units.push(cabU(row)); return units; }
  let cur = x0; const min = cmet() ? 230 : 9 * IN_MM, gapT = row === 'base' ? 'range' : 'gap';
  for (const b of bl) {
    if (b.b <= cur) continue; let at = cur; const len = b.a - cur;
    if (len >= min) { const c = cabCount(len), w = cabFl(len / c); for (let i = 0; i < c; i++) { units.push(cabU(row, '', w)); at += w; } }
    units.push(cabU(row, gapT, b.b - at, { label: b.label })); cur = b.b;
  }
  const rest = x1 - cur;
  if (rest >= min) for (let i = 0, c = cabCount(rest); i < c; i++) units.push(cabU(row));
  else if (rest > 1) units[units.length - 1].w += rest;
  return units;
}

// ---------- one cabinet: parts, fronts and solids ----------
const CCOL = { side: '#ecd3a6', panel: '#e2c48f', back: '#c9b68e', frame: '#c4914f', shelf: '#f1dfbd', kick: '#8a6a44', front: '#dfe6ee', drawer: '#d9b37a', top: '#8d949c', filler: '#c4914f' };
const CAB_MATS = ['box', 'front', 'drawer', 'thin', 'solid'];
function cabMatName(C, m) {
  const T = v => cabThick(v);
  return { box: T(C.box.t) + ' plywood, cabinet boxes', front: T(C.front.t) + ' plywood, doors and drawer fronts', drawer: T(C.box.drawer) + ' plywood, drawer boxes', thin: T(C.box.back) + ' plywood, backs, drawer bottoms and door panels', solid: 'Solid wood boards' }[m];
}
// thicknesses keep their fraction (23/32") whatever the project rounds to
function cabThick(v) { if (cmet()) return +v.toFixed(1) + ' mm'; const n = Math.round(v / IN_MM * 64), g = gcd(n, 64); return n % 64 ? (n > 64 ? Math.floor(n / 64) + ' ' : '') + (n % 64) / g + '/' + 64 / g + '"' : n / 64 + '"'; }
const cabSlides = () => cmet() ? [250, 300, 350, 400, 450, 500, 550, 600] : [10, 12, 14, 16, 18, 20, 22, 24].map(v => v * IN_MM);
function cabBuild(C, row, u, W) {
  const m = cmet(), V = (mm, i) => m ? mm : i * IN_MM, base = row === 'base', D = u.d || C[row].d, H = base ? C.base.h : u.h || C.wall.h;
  const T = C.box.t, BK = C.box.back, ff = C.box.build === 'frame' ? C.box.frameT : 0, fw = C.box.frameW, FT = C.front.t, g = C.front.gap, ov = C.front.over;
  const z0 = base ? C.base.kickH : 0, kd = base ? Math.max(0, C.base.kickD - ff) : 0, bd = D - ff - BK, yb = D - BK, inW = W - 2 * T;
  const B = { row, type: u.type, W, D, H, z0, kd, ff, T, bd, parts: [], solids: [], fronts: [], errs: [], warns: [], doors: 0, handles: 0, hinges: 0, slides: [], band: 0 };
  const part = (name, mat, l, w, t, qty, note) => { const p = { name, mat, l, w, t, qty, note: note || '' }; B.parts.push(p); return B.parts.length; };
  const sol = (b, color, ex, no, o) => B.solids.push(Object.assign({ b, color, ex: ex || [0, 0, 0], no }, o || {}));
  if (inW < V(80, 3) || bd < V(100, 4) || H - z0 < V(150, 6)) { B.errs.push('is too small to build'); return B; }
  // the box
  let n = part('Side', 'box', H, bd, T, 2, z0 > 0 && kd > 0 ? `notch ${fmtCut(kd)} x ${fmtCut(z0)} at the bottom front for the toe kick` : '');
  const e = Math.max(W, D) * 0.42, notch = z0 > 0 && kd > 0 ? [ff + kd, z0] : null;
  sol([0, ff, 0, T, yb, H], CCOL.side, [-e, 0, 0], n, { notch }); sol([W - T, ff, 0, W, yb, H], CCOL.side, [e, 0, 0], n, { notch });
  const boxTop = H;
  if (base) {
    const sw = V(100, 4), rl = V(75, 3);
    n = part('Bottom', 'box', inW, bd, T, 1); sol([T, ff, z0, W - T, yb, z0 + T], CCOL.panel, [0, 0, -e * 0.35], n);
    n = part('Top stretcher', 'box', inW, sw, T, 2, 'front and back, flat'); sol([T, ff, H - T, W - T, ff + sw, H], CCOL.panel, [0, 0, e * 0.5], n); sol([T, yb - sw, H - T, W - T, yb, H], CCOL.panel, [0, 0, e * 0.5], n);
    n = part('Mounting rail', 'box', inW, rl, T, 1, 'on edge at the back, under the back stretcher'); sol([T, yb - T, H - T - rl, W - T, yb, H - T], CCOL.panel, [0, e * 0.25, e * 0.15], n);
    if (z0 > 0) { n = part('Toe kick', 'box', inW, z0, T, 1, 'between the sides, under the bottom'); sol([T, ff + kd, 0, W - T, ff + kd + T, z0], CCOL.kick, [0, -e * 0.5, -e * 0.45], n); }
  } else {
    const rl = V(75, 3);
    n = part('Top and bottom', 'box', inW, bd, T, 2); sol([T, ff, 0, W - T, yb, T], CCOL.panel, [0, 0, -e * 0.4], n); sol([T, ff, H - T, W - T, yb, H], CCOL.panel, [0, 0, e * 0.4], n);
    n = part('Mounting rail', 'box', inW, rl, T, 2, 'on edge at the back, under the top and over the bottom'); sol([T, yb - T, H - T - rl, W - T, yb, H - T], CCOL.panel, [0, e * 0.25, e * 0.1], n); sol([T, yb - T, T, W - T, yb, T + rl], CCOL.panel, [0, e * 0.25, -e * 0.1], n);
  }
  n = part('Back', 'thin', H - z0, W, BK, 1, u.type === 'sink' ? 'cut out for the plumbing' : 'over the back edges of the box'); sol([0, yb, z0, W, D, H], CCOL.back, [0, e * 0.9, 0], n);
  if (!ff) B.band += 2 * (H - z0) + inW * (base ? 2 : 2);
  // the front from top to bottom: sections with their front height, and the clear opening behind each
  const nd = Math.max(1, Math.min(6, Math.round(+u.drawers) || 3)), kinds = u.type === 'door' ? ['drawer', 'doors'] : u.type === 'sink' ? ['false', 'doors'] : u.type === 'drawers' ? Array(nd).fill('drawer') : [u.type === 'open' ? 'open' : 'doors'];
  const k = kinds.length, top1 = k > 1 && !(u.type === 'drawers' && k < 3), sec = [];
  if (ff) {
    const HI = H - z0 - fw * (k + 1), h1 = cabFl(C.front.drawerH - 2 * ov), rest = cabFl(top1 ? (HI - h1) / (k - 1) : HI / k); let z = H - fw;
    n = part('Frame stile', 'solid', H - z0, fw, ff, 2); sol([0, 0, z0, fw, ff, H], CCOL.frame, [0, -e * 0.7, 0], n); sol([W - fw, 0, z0, W, ff, H], CCOL.frame, [0, -e * 0.7, 0], n);
    n = part('Frame rail', 'solid', W - 2 * fw, fw, ff, k + 1, 'between the stiles'); sol([fw, 0, H - fw, W - fw, ff, H], CCOL.frame, [0, -e * 0.7, 0], n);
    kinds.forEach((kind, i) => {
      const last = i === k - 1, h = last ? z - (z0 + fw) : top1 && i === 0 ? h1 : rest, zb = z - h;
      sec.push({ kind, oz0: zb, oz1: z, fz0: zb - ov, fz1: z + ov, ox0: fw, ox1: W - fw, fx0: fw - ov, fx1: W - fw + ov });
      sol([fw, 0, zb - fw, W - fw, ff, zb], CCOL.frame, [0, -e * 0.7, 0], n); z = zb - fw;
    });
  } else {
    const FH = H - z0 - k * g, h1 = C.front.drawerH, rest = cabFl(top1 ? (FH - h1) / (k - 1) : FH / k); let z = H - g / 2;
    kinds.forEach((kind, i) => {
      const last = i === k - 1, h = last ? z - (z0 + g / 2) : top1 && i === 0 ? h1 : rest, zb = z - h;
      sec.push({ kind, oz0: Math.max(zb, z0 + T), oz1: Math.min(z, H - T), fz0: zb, fz1: z, ox0: T, ox1: W - T, fx0: g / 2, fx1: W - g / 2 }); z = zb - g;
    });
  }
  B.sec = sec;
  const fex = [0, -e * (kinds.includes('drawer') ? 1.15 : 1.5) - (kinds.includes('drawer') ? cabSlides().filter(v => v <= yb - T + 0.01).pop() || 0 : 0), 0];
  const slab = (name, fz0, fz1, fx0, fx1, note) => { const no = part(name, 'front', fx1 - fx0, cabFl(fz1 - fz0), FT, 1, note); B.fronts.push({ kind: 'drawer', x0: fx0, x1: fx1, z0: fz0, z1: fz1 }); sol([fx0, -FT, fz0, fx1, 0, fz1], CCOL.front, fex, no, { front: true }); B.band += 2 * (fx1 - fx0 + fz1 - fz0); };
  for (const s of sec) {
    const fh = s.fz1 - s.fz0;
    if (s.oz1 - s.oz0 < V(40, 1.5)) { B.errs.push('has fronts that do not fit its height'); return B; }
    if (s.kind === 'false') { slab('False front', s.fz0, s.fz1, s.fx0, s.fx1, 'fixed, over the sink'); continue; }
    if (s.kind === 'drawer') {
      const st = C.box.drawer, step = V(5, 0.25), bh = Math.min(V(250, 10), Math.floor((s.oz1 - s.oz0 - V(25, 1)) / step + 1e-6) * step), bw = s.ox1 - s.ox0 - V(26, 1), maxL = yb - T, SL = cabSlides().filter(v => v <= maxL + 0.01).pop();
      slab('Drawer front', s.fz0, s.fz1, s.fx0, s.fx1); B.handles += W > V(760, 30) ? 2 : 1;
      if (!SL || bh < V(50, 2) || bw < V(100, 4)) { B.errs.push('is too small for its drawers'); return B; }
      const gr = V(6, 0.25), z = s.oz0 + V(12, 0.5), x0 = (W - bw) / 2;
      B.slides.push(SL);
      const a = part('Drawer side', 'drawer', SL, bh, st, 2, `groove ${fmtCut(gr)} deep for the bottom`), b = part('Drawer front and back', 'drawer', bw - 2 * st, bh, st, 2, 'between the drawer sides, same groove');
      part('Drawer bottom', 'thin', cabFl(bw - 2 * st + 2 * gr - V(1, 1 / 16)), cabFl(SL - 2 * st + 2 * gr - V(1, 1 / 16)), BK, 1, 'in the grooves');
      s.box = { w: bw, h: bh, l: SL, z };
      const X = [0, -e * 0.85 - SL, 0]; sol([x0, 0, z, x0 + st, SL, z + bh], CCOL.drawer, X, a, { drawer: true }); sol([x0 + bw - st, 0, z, x0 + bw, SL, z + bh], CCOL.drawer, X, a, { drawer: true });
      sol([x0 + st, 0, z, x0 + bw - st, st, z + bh], CCOL.drawer, X, b, { drawer: true }); sol([x0 + st, SL - st, z, x0 + bw - st, SL, z + bh], CCOL.drawer, X, b, { drawer: true });
      continue;
    }
    // shelves behind doors or in an open cabinet
    const zs0 = z0 + T, zs1 = Math.min(s.oz1, H - T), def = u.type === 'sink' ? 0 : base ? 1 : Math.max(1, Math.round((H) / V(300, 12)) - 1);
    const ns = u.shelves == null || u.shelves === '' ? def : Math.max(0, Math.min(8, Math.round(+u.shelves) || 0));
    if (ns) {
      const c = V(3, 0.125), sd = cabFl(bd - V(6, 0.25)); n = part('Shelf', 'box', cabFl(inW - c), sd, T, ns, 'adjustable'); B.shelves = ns; B.band += ns * inW;
      for (let i = 1; i <= ns; i++) { const z = zs0 + (zs1 - zs0) * i / (ns + 1) - T / 2; sol([T + c / 2, ff + V(6, 0.25), z, W - T - c / 2, yb, z + T], CCOL.shelf, [0, 0, 0], n); }
    }
    if (s.kind === 'open') { B.fronts.push({ kind: 'open', x0: s.ox0, x1: s.ox1, z0: s.oz0, z1: s.oz1 }); continue; }
    const cnt = [1, 2].includes(+u.doors) ? +u.doors : W > V(600, 24) + 1 ? 2 : 1, dw = cabFl((s.fx1 - s.fx0 - g * (cnt - 1)) / cnt), R = C.front.rail;
    const shaker = C.front.style === 'shaker' && dw > 2 * R + V(50, 2) && fh > 2 * R + V(50, 2), nh = fh <= V(1000, 40) ? 2 : fh <= V(1500, 60) ? 3 : 4, dh = cabFl(fh);
    let no;
    if (shaker) {
      const gr = V(10, 0.375), ex = 2 * gr - V(3, 0.125);
      no = part('Door stile', 'solid', dh, R, FT, 2 * cnt, `groove ${fmtCut(gr)} deep, ${cabThick(BK)} wide, for the panel`);
      part('Door rail', 'solid', dw - 2 * R + 2 * gr, R, FT, 2 * cnt, `${fmtCut(gr)} tongue on each end`);
      part('Door panel', 'thin', cabFl(dh - 2 * R + ex), cabFl(dw - 2 * R + ex), BK, cnt, 'loose in the grooves');
    } else { no = part('Door', 'front', dh, dw, FT, cnt); B.band += cnt * 2 * (dh + dw); }
    B.doors += cnt; B.handles += cnt; B.hinges += cnt * nh; B.doorW = dw;
    for (let i = 0; i < cnt; i++) { const x = s.fx0 + i * (dw + g); B.fronts.push({ kind: 'door', x0: x, x1: x + dw, z0: s.fz0, z1: s.fz1, hinge: cnt === 2 ? (i ? 'r' : 'l') : 'l', shaker: shaker ? R : 0 }); sol([x, -FT, s.fz0, x + dw, 0, s.fz1], CCOL.front, fex, no, { front: true }); }
    if (dw > V(600, 24)) B.warns.push('has doors wider than ' + fmtCut(V(600, 24)) + '; two doors hang better');
  }
  if (W > V(915, 36) && B.shelves) B.warns.push('has shelves longer than ' + fmtCut(V(915, 36)) + ', which can sag');
  // equal parts are one line
  const merged = [], map = {};
  B.parts.forEach((p, i) => { const q = merged.findIndex(x => x.name === p.name && x.mat === p.mat && Math.abs(x.l - p.l) < 0.3 && Math.abs(x.w - p.w) < 0.3 && x.note === p.note); if (q >= 0) { merged[q].qty += p.qty; map[i + 1] = q + 1; } else { merged.push(p); map[i + 1] = merged.length; } });
  B.parts = merged; B.solids.forEach(s => { s.no = map[s.no]; });
  return B;
}

// ---------- the run ----------
function cabLayout(C) {
  const geom = cabGeom(C), key = JSON.stringify([C, geom, unitsOf(), P.prec]), hit = CABCACHE.get(C.id); if (hit && hit.key === key) return hit.L;
  const L = { geom, len: geom.len, H: geom.H, errs: [], warns: [], rows: {}, cabs: [], tops: [], fill: [] };
  if (geom.lost) L.warns.push('The wall is gone; the cabinets keep its last length.');
  for (const row of ['base', 'wall']) {
    const R = C[row]; if (!R.on) continue;
    const nm = row === 'base' ? 'base' : 'wall', avail = geom.len - C.fillL - C.fillR, fixed = R.units.reduce((a, u) => a + (u.w || 0), 0), auto = R.units.filter(u => !u.w).length;
    const aw = auto ? cabFl((avail - fixed) / auto) : 0; let x = C.fillL, k = 0; const list = [];
    if (auto && aw < cabMinW()) L.errs.push(`The ${nm} cabinets do not fit: ${fmtCut(Math.max(0, avail - fixed))} is left for ${auto} cabinet${auto > 1 ? 's' : ''}. Make one narrower or delete one.`);
    else if (auto && aw > cabMaxW() + 1) L.warns.push(`The ${nm} cabinets without a set width come out ${fmtCut(aw)} wide. Add a cabinet to make them narrower.`);
    for (const u of R.units) {
      const w = u.w || Math.max(cabMinW(), aw), q = { u, row, x, w, gap: cabGap(u) };
      if (!q.gap) { q.label = (row === 'base' ? 'B' : 'W') + (++k); q.B = cabBuild(C, row, u, w); q.B.errs.forEach(t => L.errs.push(`${q.label} ${t}.`)); q.B.warns.forEach(t => L.warns.push(`${q.label} ${t}.`)); L.cabs.push(q); }
      list.push(q); x += w;
    }
    const left = geom.len - C.fillR - x; L.rows[row] = { list, end: x, left };
    if (left < -0.5) { if (!(auto && aw < cabMinW())) L.errs.push(`The ${nm} cabinets are ${fmtCut(-left)} wider than the wall.`); }
    else if (left > (cmet() ? 3 : IN_MM / 4) + auto) L.warns.push(`${fmtCut(left)} of the wall is left over beside the ${nm} cabinets.`);
    const [z0, z1] = cabRowBand(C, row);
    for (const h of geom.holes) for (const q of list) if (!q.gap && h.y0 < z1 - 1 && h.y1 > (row === 'wall' && q.u.h ? z1 - q.u.h : z0) + 1 && h.x0 < q.x + q.w - 1 && h.x1 > q.x + 1) L.warns.push(`${q.label} is in front of a ${h.label.toLowerCase()}.`);
    // filler strips close the ends, unless the row ends in an open space
    if (list.length) for (const [w, q, x0] of [[C.fillL, list[0], 0], [C.fillR, list[list.length - 1], geom.len - C.fillR]]) if (w > 0.5 && !q.gap) { const h = q.B.H - q.B.z0; L.fill.push({ row, x: x0, w, h, z: row === 'base' ? q.B.z0 : R.z + R.h - h, d: q.B.D }); }
  }
  if (C.wall.on && C.wall.z + C.wall.h > geom.H + 0.5) L.errs.push(`The tops of the wall cabinets are ${fmtCut(C.wall.z + C.wall.h - geom.H)} over the ceiling.`);
  if (C.wall.on && C.base.on && C.wall.z < cabRowBand(C, 'base')[1] - 0.5) L.errs.push('The wall cabinets reach below the countertop.');
  // countertop: one piece per stretch without an open space
  if (C.top.on && L.rows.base) {
    let a = 0, open = false; const list = L.rows.base.list, D = C.base.d + C.top.over;
    const end = x => { if (open && x - a > 1) L.tops.push({ x: a, w: x - a, d: D }); open = false; };
    list.forEach((q, i) => { if (q.u.type === 'range') { end(q.x); a = q.x + q.w; } else if (!open) { a = i ? q.x : 0; open = true; } });
    end(L.rows.base.left < 0 ? L.rows.base.end : geom.len);
  }
  cabQuantities(C, L);
  CABCACHE.set(C.id, { key, L }); return L;
}

// ---------- cut list, sheet layouts and boards ----------
function cabQuantities(C, L) {
  const g = new Map(), add = (p, qty, cab) => {
    const k = [p.mat, p.name, Math.round(p.l * 4), Math.round(p.w * 4), Math.round(p.t * 10), p.note].join('|');
    if (!g.has(k)) g.set(k, Object.assign({}, p, { qty: 0, cabs: [] })); const x = g.get(k); x.qty += qty; if (!x.cabs.includes(cab)) x.cabs.push(cab);
  };
  for (const q of L.cabs) for (const p of q.B.parts) add(p, p.qty, q.label);
  for (const f of L.fill) add({ name: 'Filler strip', mat: 'front', l: f.h, w: f.w, t: C.front.t, note: 'trim to the wall' }, 1, f.row === 'base' ? 'Base ends' : 'Wall ends');
  L.cuts = [...g.values()].sort((a, b) => CAB_MATS.indexOf(a.mat) - CAB_MATS.indexOf(b.mat) || b.l * b.w - a.l * a.w || a.name.localeCompare(b.name));
  L.cuts.forEach((c, i) => { c.no = i + 1; });
  L.sheets = []; L.boards = [];
  for (const m of CAB_MATS.filter(x => x !== 'solid')) {
    const ps = L.cuts.filter(c => c.mat === m).flatMap(c => Array.from({ length: c.qty }, () => ({ c, l: c.l, w: c.w, turn: m === 'thin' || m === 'drawer' }))); if (!ps.length) continue;
    const r = cabPackSheets(ps, C.sheet.l, C.sheet.w, C.sheet.kerf);
    r.bad.forEach(c => L.errs.push(`${c.name} (${c.cabs.join(', ')}), ${fmtCut(c.l)} x ${fmtCut(c.w)}, is larger than a sheet.`));
    r.sheets.forEach((s, i) => L.sheets.push({ mat: m, i, n: r.sheets.length, places: s }));
  }
  const wd = new Map(); for (const c of L.cuts.filter(x => x.mat === 'solid')) { const k = Math.round(c.w * 10) + '|' + Math.round(c.t * 10); if (!wd.has(k)) wd.set(k, []); for (let i = 0; i < c.qty; i++) wd.get(k).push(c); }
  for (const list of wd.values()) {
    const bs = []; for (const c of list.sort((a, b) => b.l - a.l)) {
      if (c.l > C.sheet.board + 0.01) { const e = `${c.name} (${c.cabs.join(', ')}), ${fmtCut(c.l)}, is longer than a board.`; if (!L.errs.includes(e)) L.errs.push(e); continue; }
      let b = bs.find(x => x.left >= c.l - 0.01); if (!b) { b = { w: c.w, t: c.t, left: C.sheet.board, cuts: [] }; bs.push(b); } b.cuts.push(c); b.left -= c.l + C.sheet.kerf;
    }
    L.boards.push(...bs);
  }
}
// guillotine packing: every layout can be cut with straight cuts through the piece in hand. Lengths run with the grain
// (along the sheet); only parts marked turn may lie across it. The best of several orders is kept.
function cabPackSheets(parts, SL, SW, kerf) {
  const fits = p => (p.l <= SL + 0.01 && p.w <= SW + 0.01) || (p.turn && p.w <= SL + 0.01 && p.l <= SW + 0.01);
  const bad = [...new Set(parts.filter(p => !fits(p)).map(p => p.c))], good = parts.filter(fits);
  const orders = [(a, b) => b.w - a.w || b.l - a.l, (a, b) => b.l - a.l || b.w - a.w, (a, b) => b.l * b.w - a.l * a.w, (a, b) => Math.max(b.l, b.w) - Math.max(a.l, a.w)];
  let best = null;
  for (const o of orders) for (const split of [0, 1, 2]) {
    const sheets = [], free = [];
    for (const p of good.slice().sort(o)) {
      let pick = null;
      const look = () => free.forEach((f, i) => { for (const [l, w, r] of p.turn ? [[p.l, p.w, 0], [p.w, p.l, 1]] : [[p.l, p.w, 0]]) if (l <= f.l + 0.01 && w <= f.w + 0.01) { const sc = f.s * 1e6 + Math.min(f.l - l, f.w - w); if (!pick || sc < pick.sc) pick = { i, l, w, r, sc }; } });
      look(); if (!pick) { sheets.push([]); free.push({ s: sheets.length - 1, x: 0, y: 0, l: SL, w: SW }); look(); }
      const f = free.splice(pick.i, 1)[0], { l, w, r } = pick; sheets[f.s].push({ c: p.c, x: f.x, y: f.y, l, w, turned: !!r });
      const rl = f.l - l - kerf, rw = f.w - w - kerf, rip = split === 0 || (split === 2 && rl * f.w < rw * f.l);   // rip: the strip above runs the full length
      if (rl > 1) free.push({ s: f.s, x: f.x + l + kerf, y: f.y, l: rl, w: rip ? w : f.w });
      if (rw > 1) free.push({ s: f.s, x: f.x, y: f.y + w + kerf, l: rip ? f.l : l, w: rw });
    }
    const last = sheets.length ? sheets[sheets.length - 1].reduce((a, p) => a + p.l * p.w, 0) : 0;
    if (!best || sheets.length < best.sheets.length || (sheets.length === best.sheets.length && last < best.last - 1)) best = { sheets, last };
  }
  return { sheets: best ? best.sheets : [], bad };
}
const cabSheetName = C => cmet() ? `${Math.round(C.sheet.w)} x ${Math.round(C.sheet.l)} mm` : `${formatLength(C.sheet.w)} x ${formatLength(C.sheet.l)}`;
const cabBoardName = b => `${cabThick(b.t)} x ${fmtCut(b.w)}`;
// what to buy: [item, size or type, quantity, notes]
function cabMaterials(C, L) {
  const rows = [], cabs = L.cabs, sum = f => cabs.reduce((a, q) => a + f(q.B), 0), m = cmet();
  for (const mt of CAB_MATS) { const n = L.sheets.filter(s => s.mat === mt).length; if (n) rows.push(['Sheet', cabMatName(C, mt), n, cabSheetName(C)]); }
  const bw = new Map(); L.boards.forEach(b => { const k = cabBoardName(b); bw.set(k, (bw.get(k) || 0) + 1); });
  for (const [k, n] of bw) rows.push(['Board', k + ', solid wood', n, 'each ' + formatLength(C.sheet.board) + ' long']);
  for (const t of L.tops) rows.push(['Countertop', `${fmtLong(t.w)} x ${fmtCut(t.d)}`, 1, fmtCut(C.top.t) + ' thick']);
  if (sum(B => B.hinges)) rows.push(['Hinge', C.box.build === 'frame' ? `Concealed, face frame, ${fmtCut(C.front.over)} overlay` : `Concealed, full overlay, ${fmtCut(C.box.t)} side`, sum(B => B.hinges), sum(B => B.doors) + ' doors']);
  const sl = new Map(); cabs.forEach(q => q.B.slides.forEach(s => sl.set(s, (sl.get(s) || 0) + 1)));
  for (const [s, n] of sl) rows.push(['Drawer slides (pair)', `Side mount, ${fmtCut(s)}, ${m ? '13 mm' : '1/2"'} each side`, n, C.box.build === 'frame' ? 'with rear brackets for a face frame' : '']);
  if (sum(B => B.handles)) rows.push(['Handle or knob', '', sum(B => B.handles), 'two on wide drawers']);
  if (sum(B => B.shelves || 0)) rows.push(['Shelf pin', m ? '5 mm' : '1/4"', sum(B => B.shelves || 0) * 4, '4 per shelf']);
  const band = sum(B => B.band) * 1.1; if (band) rows.push(['Edge banding', cabThick(C.box.t) + ' wide', m ? (band / 1000).toFixed(0) + ' m' : Math.ceil(band / IN_MM / 12) + ' ft', 'visible plywood edges, with 10% extra']);
  const jn = sum(B => B.row === 'base' ? 5 : 4); rows.push(['Pocket or box screw', m ? '4 x 32 mm' : '1 1/4"', jn * 6 + (C.box.build === 'frame' ? sum(B => (B.sec || []).length + 1) * 4 : 0), 'estimate, with wood glue']);
  rows.push(['Mounting screw', m ? '5 x 75 mm cabinet screw' : '3" cabinet screw', cabs.length * 4, 'into the studs, at least 2 studs per cabinet where they line up']);
  return rows;
}
// cabinets built the same way share one build plan
function cabGroups(C, L) {
  const g = new Map();
  for (const q of L.cabs) { if (q.B.errs.length) continue; const k = JSON.stringify([q.row, q.u.type, q.B.W, q.B.D, q.B.H, q.B.parts.map(p => [p.name, p.l, p.w, p.qty])]); if (!g.has(k)) g.set(k, { q, labels: [] }); g.get(k).labels.push(q.label); }
  return [...g.values()];
}
function cabErrors() {
  const out = [];
  for (const C of P.cabinets || []) { const L = cabLayout(C); L.errs.forEach(e => out.push({ C, e, lvl: 'e' })); L.warns.forEach(e => out.push({ C, e, lvl: 'w' })); }
  return out;
}
