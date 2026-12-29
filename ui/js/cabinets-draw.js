// ---------- cabinets: the cabinet page, build plans, sheet layouts and lists ----------
// the fronts of one cabinet seen from the front; put(x, z) turns cabinet coordinates into sheet coordinates
function cabFrontSVG(q, X, Z, out) {
  const B = q.B, rect = (x0, z0, x1, z1, cls) => out.push(`<rect class="${cls}" x="${X(x0)}" y="${Z(z1)}" width="${r2(X(x1) - X(x0))}" height="${r2(Z(z0) - Z(z1))}"/>`);
  if (B.row === 'free') {
    const Hb = B.topOn ? B.H - B.T : B.H; rect(0, B.bz, B.W, Hb, 'cbbox'); if (Hb < B.H) rect(-B.over, Hb, B.W + B.over, B.H, 'cbbox');
    if (B.legs) for (const [a, b] of B.legX) rect(a, 0, b, B.z0, 'cbkick'); else if (B.bz > 0) rect(0, 0, B.W, B.bz, 'cbkick');
  } else { rect(0, B.z0, B.W, B.H, 'cbbox'); if (B.z0 > 0) rect(0, 0, B.W, B.z0, 'cbkick'); }
  for (const f of B.fronts) {
    if (f.kind === 'open') { rect(f.x0, f.z0, f.x1, f.z1, 'cbopen'); for (const z of f.sh) rect(f.x0, z, f.x1, z + B.T, 'cbbox'); continue; }
    rect(f.x0, f.z0, f.x1, f.z1, 'cbfront');
    if (f.kind === 'door') {
      if (f.shaker) rect(f.x0 + f.shaker, f.z0 + f.shaker, f.x1 - f.shaker, f.z1 - f.shaker, 'cbpanel');
      const [a, b] = f.hinge === 'l' ? [f.x1, f.x0] : [f.x0, f.x1], zm = (f.z0 + f.z1) / 2;   // the dashes meet at the hinge side
      out.push(`<path class="cbswing" d="M${X(a)},${Z(f.z1)}L${X(b)},${Z(zm)}L${X(a)},${Z(f.z0)}"/>`);
    }
  }
}
const cabWhat = q => q.row === 'free' ? cabFreeWhat(q.B) : cabTypeName(q.row, q.u.type);
const cabFreeWhat = B => { const t = [...new Set(B.bays.map(b => b.u.type))]; return t.map(x => cabTypeName('free', x)).join(', '); };
const cabFreeSize = B => `${fmtCut(B.W)} wide x ${fmtCut(B.H)} high x ${fmtCut(B.D)} deep`;
// a freestanding piece: the front, and the side to the right of it
function cabFreePageSVG(pg, C, s, o) {
  const L = cabLayout(C), B = L.B, F = C.free, FT = B.fronts.some(f => f.kind !== 'open') ? C.front.t : 0; let xf, off = 0;
  for (const k of FSCALES[unitsOf()]) { off = B.W + 34 * k; xf = frameCanvas(pg, [0, 0, off + B.D, B.H], [32, 14, 24, 14]); if (xf.k <= k) break; }
  const D = frameDraw(xf), { X, Y } = xf, out = D.out, on = id => !o.print && sel.has(id), Hb = F.top === 'over' ? B.H - B.T : B.H, z0 = B.z0;
  if (B.errs.length) D.rect(0, 0, B.W, B.H, 'cbbox'); else cabFrontSVG({ B }, X, Y, out);
  D.line(-150, 0, off + B.D + 150, 0, 'frground');
  B.bays.forEach((b, i) => {
    if (b.w <= 0) return;
    out.push(`<g data-id="${b.u.id}" class="cbu">`); if (B.bays.length > 1) D.text(X(b.x + b.w / 2), Y(Hb - B.T) + 6, String(i + 1), { size: 3, anchor: 'middle', bold: true, cls: 'cblbl' });
    out.push(`<rect class="cbhit${on(b.u.id) ? ' on' : ''}" x="${X(b.x)}" y="${Y(Hb)}" width="${r2(b.w / xf.k)}" height="${r2((Hb - z0) / xf.k)}"/></g>`);
    if (B.bays.length > 1) D.dimH(X(b.x), X(b.x + b.w), Y(0) + 6, fmtCut(b.w), !!b.u.w);
    if (!o.print && i < B.bays.length - 1) out.push(`<rect class="cbedge" data-cabedge="free:${i}" x="${r2(X(b.x + b.w + B.T / 2) - 0.9)}" y="${Y(Hb)}" width="1.8" height="${r2((Hb - z0) / xf.k)}"/>`);
  });
  D.dimH(X(0), X(B.W), Y(0) + 13, 'Width ' + fmtCut(B.W)); D.dimV(X(0) - 12, Y(0), Y(B.H), 'Height ' + fmtCut(B.H)); if (z0) D.dimV(X(0) - 5, Y(0), Y(z0), fmtCut(z0));
  // the side
  const Q = (y0, z0, y1, z1, cls) => D.rect(off + y0, z0, off + y1, z1, cls), body = B.legs ? z0 : 0;
  if (B.kd && z0) D.poly([[B.ff + B.kd, 0], [B.D, 0], [B.D, Hb], [0, Hb], [0, z0], [B.ff + B.kd, z0]].map(p => [off + p[0], p[1]]), 'cbbox'); else Q(0, body, B.D, Hb, 'cbbox');
  if (B.legs) { const a = cmet() ? 45 : 1.75 * IN_MM, c = cmet() ? 20 : 0.75 * IN_MM; Q(B.ff + c, 0, B.ff + c + a, z0, 'cbkick'); Q(B.ff + B.bd - a - c, 0, B.ff + B.bd - c, z0, 'cbkick'); }
  if (Hb < B.H) Q(-B.over, Hb, B.D, B.H, 'cbbox');
  if (FT) { const f = B.fronts.filter(v => v.kind !== 'open'); Q(-FT, Math.min(...f.map(v => v.z0)), 0, Math.max(...f.map(v => v.z1)), 'cbfront'); }
  D.dimH(X(off), X(off + B.D), Y(0) + 6, 'Depth ' + fmtCut(B.D)); D.text(X(B.W / 2), Y(B.H) - 4, 'Front', { size: 2.8, anchor: 'middle', bold: true }); D.text(X(off + B.D / 2), Y(B.H) - 4, 'Side', { size: 2.8, anchor: 'middle', bold: true });
  let foot = SH.tb - 3; for (const t of L.errs.concat(L.warns).slice(0, 4).reverse()) { s += txt(SH.x0 + 4, foot, t, { size: 2.6, cls: 'tw' }); foot -= 4; }
  s += txt(SH.x0 + 4, SH.hdr + 6, `${C.name}  ·  ${cabFreeSize(B)}  ·  ${C.box.build === 'frame' ? 'Face frame' : 'Frameless'}${F.qty > 1 ? `  ·  make ${F.qty}` : ''}  ·  ${scaleText(xf.k)}`, { size: 3, cls: 'tc' });
  return s + out.join('');
}
function cabPageSVG(pg, o = {}) {
  const all = allPages(); let s = frameSVG(pg, all.indexOf(pg), all.length);
  const C = cabOf(pg); if (!C) return s + txt(SH.x0 + 10, SH.hdr + 20, 'These cabinets no longer exist.', { size: 3.5 });
  if (C.free) return cabFreePageSVG(pg, C, s, o);
  const L = cabLayout(C), W = L.len, H = L.H, bD = C.base.on ? C.base.d + (C.top.on ? C.top.over : 0) : C.wall.d;
  // the plan sits under the elevation, with room for the dimensions between them
  let xf, off = 0; const span = Math.max(W, ...Object.values(L.rows).map(r => r.end));
  for (const k of FSCALES[unitsOf()]) { off = 24 * k; xf = frameCanvas(pg, [0, -off - bD, span, H], [32, 14, 24, 10]); if (xf.k <= k) break; }
  const D = frameDraw(xf), { X, Y } = xf, out = D.out, on = id => !o.print && sel.has(id);
  // ---- elevation ----
  D.rect(0, 0, W, H, 'cbwall');
  for (const h of L.geom.holes) { D.rect(h.x0, h.y0, h.x1, h.y1, 'cbhole'); D.text(X((h.x0 + h.x1) / 2), Y((h.y0 + h.y1) / 2) + 0.8, h.label, { size: 2.4, anchor: 'middle', cls: 'tc' }); }
  for (const f of L.fill) D.rect(f.x, f.z, f.x + f.w, f.z + f.h, 'cbfill');
  const rowZ = { base: 0, wall: C.wall.z };
  for (const row of ['base', 'wall']) for (const q of (L.rows[row] || { list: [] }).list) {
    const zb = row === 'base' ? 0 : C.wall.z + C.wall.h - (q.gap ? C.wall.h : q.B.H), h = q.gap ? C[row].h : q.B.H;
    out.push(`<g data-id="${q.u.id}" class="cbu">`);
    if (q.gap) { D.rect(q.x, zb, q.x + q.w, zb + h, 'cbgap'); if (!L.geom.holes.some(o => o.label === q.u.label && o.x0 < q.x + q.w && o.x1 > q.x)) D.text(X(q.x + q.w / 2), Y(zb + h / 2) + 0.8, q.u.label || 'Open', { size: 2.3, anchor: 'middle', cls: 'tc' }); }
    else { cabFrontSVG(q, x => X(q.x + x), z => Y(zb + z), out); D.text(X(q.x + q.w / 2), Y(zb + (row === 'base' ? h * 0.42 : h * 0.5)) + 1, q.label, { size: 3, anchor: 'middle', bold: true, cls: 'cblbl' }); }
    out.push(`<rect class="cbhit${on(q.u.id) ? ' on' : ''}" x="${X(q.x)}" y="${Y(zb + h)}" width="${r2(q.w / xf.k)}" height="${r2(h / xf.k)}"/></g>`);
  }
  for (const t of L.tops) D.rect(t.x, C.base.h, t.x + t.w, C.base.h + C.top.t, 'cbtop');
  D.line(-150, 0, W + 150, 0, 'frground');
  // widths under and over the cabinets
  const dims = (R, y) => { R.list.forEach(q => D.dimH(X(q.x), X(q.x + q.w), y, fmtCut(q.w), !!q.u.w)); };
  if (L.rows.base) dims(L.rows.base, Y(0) + 6); if (L.rows.wall) dims(L.rows.wall, Y(H) - 3);
  D.dimH(X(0), X(W), Y(0) + 13, 'Wall ' + fmtLong(W));
  // heights: base cabinets, counter to wall cabinets, wall cabinets, wall
  const xl = X(0) - 5, zs = [];
  if (L.rows.base) zs.push([0, C.base.h, fmtCut(C.base.h)]);
  const ct = L.rows.base ? cabRowBand(C, 'base')[1] : 0;
  if (L.rows.wall) { if (C.wall.z > ct + 1) zs.push([ct, C.wall.z, fmtCut(C.wall.z - ct)]); zs.push([C.wall.z, C.wall.z + C.wall.h, fmtCut(C.wall.h)]); }
  zs.forEach(z => D.dimV(xl, Y(z[0]), Y(z[1]), z[2])); D.dimV(xl - 7, Y(0), Y(H), 'Ceiling ' + fmtCut(H));
  if (ct) D.dimV(X(W) + 8, Y(0), Y(ct), 'Counter ' + fmtCut(ct));
  // drag handles between the cabinets
  if (!o.print) for (const row of ['base', 'wall']) { const R = L.rows[row]; if (!R) continue; R.list.forEach((q, i) => { const x = X(q.x + q.w), z = rowZ[row], h = C[row].h; out.push(`<rect class="cbedge" data-cabedge="${row}:${i}" x="${r2(x - 0.9)}" y="${Y(z + h)}" width="1.8" height="${r2(h / xf.k)}"/>`); }); }
  // ---- plan: the wall at the top, the room below ----
  const yw = -off, P0 = (x0, d0, x1, d1, cls) => D.rect(x0, yw - d0, x1, yw - d1, cls);
  out.push(`<rect class="cbwallp" x="${X(0)}" y="${r2(Y(yw) - 2)}" width="${r2(W / xf.k)}" height="2"/>`);
  for (const h of L.geom.holes) out.push(`<rect class="frgap" x="${X(h.x0)}" y="${r2(Y(yw) - 1.8)}" width="${r2((h.x1 - h.x0) / xf.k)}" height="1.6"/>`);
  for (const row of ['base', 'wall']) for (const q of (L.rows[row] || { list: [] }).list) {
    const d = q.gap ? C[row].d : q.B.D; if (row === 'wall' && q.gap) continue;
    out.push(`<g data-id="${q.u.id}" class="cbu">`); P0(q.x, 0, q.x + q.w, d, q.gap ? 'cbgap' : row === 'base' ? 'cbbox' : 'cbupper');
    if (row === 'base' || !L.rows.base) D.text(X(q.x + q.w / 2), Y(yw - d) - 2, q.gap ? q.u.label : q.label, { size: 2.6, anchor: 'middle', bold: !q.gap, cls: q.gap ? 'tc' : 'cblbl' });
    if (on(q.u.id)) P0(q.x, 0, q.x + q.w, d, 'cbhit on'); out.push('</g>');
  }
  for (const t of L.tops) P0(t.x, 0, t.x + t.w, t.d, 'cbtopp');
  if (L.rows.base) D.dimV(X(0) - 5, Y(yw), Y(yw - C.base.d), 'Depth ' + fmtCut(C.base.d));
  if (L.rows.wall) D.dimV(X(W) + 8, Y(yw), Y(yw - C.wall.d), fmtCut(C.wall.d));
  D.text(X(0), Y(yw) - 3.5, 'Plan from above. Wall cabinets are dashed.', { size: 2.4, cls: 'tc' });
  // ---- problems and heading ----
  const msgs = L.errs.map(e => [e, 'tw']).concat(L.warns.map(e => [e, 'tw'])).slice(0, 4); let foot = SH.tb - 3;
  for (const [t, cls] of msgs.reverse()) { s += txt(SH.x0 + 4, foot, t, { size: 2.6, cls }); foot -= 4; }
  s += txt(SH.x0 + 4, SH.hdr + 6, `${C.name}  ·  ${C.box.build === 'frame' ? 'Face frame' : 'Frameless'}, ${C.front.style} doors  ·  ${L.cabs.length} cabinet${L.cabs.length === 1 ? '' : 's'}  ·  ${scaleText(xf.k)}`, { size: 3, cls: 'tc' });
  return s + out.join('');
}

// ---------- reports ----------
const CCUT_COLS = () => [{ h: 'No.', w: 16, a: 'middle' }, { h: 'Piece', w: 62 }, { h: 'Qty', w: 18, a: 'middle' }, { h: 'Length (with the grain)', w: 48 }, { h: 'Width', w: 36 }, { h: 'Thickness', w: 28 }, { h: 'Cabinets', w: 72 }, { h: 'Notes', w: 120 }];
const CMAT_COLS = () => [{ h: 'Item', w: 60 }, { h: 'Size or type', w: 140 }, { h: 'Qty', w: 34, a: 'middle' }, { h: 'Notes', w: 166 }];
function cabBoardRows(L) {
  const g = new Map();
  for (const b of L.boards) { const cuts = [...new Set(b.cuts)].map(c => `${b.cuts.filter(x => x === c).length} of no. ${c.no} at ${fmtCut(c.l)}`), k = cabBoardName(b) + '|' + cuts.join(', '); if (!g.has(k)) g.set(k, { b, cuts, qty: 0 }); g.get(k).qty++; }
  return [...g.values()].map(x => [cabBoardName(x.b), x.cuts.join(', '), x.qty, fmtCut(Math.max(0, x.b.left)) + ' left over each']);
}
function buildCabReports(reps) {
  (P.cabinets || []).forEach((C, ci) => {
    const L = cabLayout(C); if (!L.cabs.length) return;
    const pg = P.pages.find(p => isCab(p) && p.cab === C.id), link = pg ? pg.id : '', n = ci + 1;
    const drawn = (kind, num, name, list) => list.forEach((x, i) => reps.push({ id: `rep:${kind}:${C.id}:${i + 1}`, report: kind, cab: C.id, view: x, fn: '', loc: '', num: `${num}${n}.${i + 1}`, desc: `${name} ${C.name}`, title: `${name} ${C.name}`, cols: [], rows: [], sheet: i + 1, sheets: list.length, items: [], wires: [] }));
    drawn('cabplan', 'CBP', 'Cabinet build plans', [-1].concat(cabGroups(C, L).map((_, i) => i)));
    const cr = []; let mat = '';
    for (const c of L.cuts) {
      if (c.mat !== mat) { mat = c.mat; cr.push({ cells: ['', cabMatName(C, mat), '', '', '', '', '', ''], cls: 'grp', link, goto: 'page:' + link }); }
      cr.push({ cells: [String(c.no), c.name, String(c.qty), fmtCut(c.l), fmtCut(c.w), cabThick(c.t), c.cabs.join(', '), c.note], link, goto: 'page:' + link });
    }
    cr.push({ cells: ['', 'Total pieces', String(L.cuts.reduce((a, c) => a + c.qty, 0)), '', '', '', '', ''], cls: 'grp' });
    mkReport(reps, { id: 'rep:cabcut:' + C.id, report: 'cabcut', cab: C.id, num: 'CBC' + n, desc: 'Cabinet cut list ' + C.name, title: 'Cabinet cut list ' + C.name }, cr, CCUT_COLS());
    const pages = []; for (let i = 0; i < L.sheets.length; i += 6) pages.push(i);
    drawn('cabsheets', 'CBS', 'Sheet cutting layouts', pages);
    const mr = cabMaterials(C, L).map(r => ({ cells: r.map(String), link }));
    if (L.boards.length) { mr.push({ cells: ['Cutting the boards', '', '', ''], cls: 'grp' }); cabBoardRows(L).forEach(r => mr.push({ cells: r.map(String), link })); }
    mkReport(reps, { id: 'rep:cabmat:' + C.id, report: 'cabmat', cab: C.id, num: 'CBM' + n, desc: 'Cabinet materials ' + C.name, title: 'Cabinet materials ' + C.name }, mr, CMAT_COLS());
  });
}
function cabReportHead(rp, sub) {
  const all = allPages(); let s = frameSVG(rp, all.indexOf(rp), all.length);
  s += txt(SH.x0 + 3, SH.hdr + 9, rp.title, { size: 5, bold: true });
  if (rp.sheets > 1) s += txt(SH.x1 - 3, SH.hdr + 9, `Sheet ${rp.sheet} of ${rp.sheets}`, { size: 3, anchor: 'end' });
  return s + txt(SH.x0 + 3, SH.hdr + 15, sub, { size: 2.8, cls: 'tc' });
}
// a drawing in a cell of the sheet, at the largest standard scale that fits
function cabCell(cell, w, h) {
  const need = Math.max(w / (cell[2] - cell[0]), h / (cell[3] - cell[1])), k = (unitsOf() === 'metric' ? [5, 10, 15, 20, 25, 30, 50] : [4, 6, 8, 12, 16, 24, 32, 48]).find(v => v >= need) || need;
  const ox = (cell[0] + cell[2]) / 2 - w / 2 / k, oy = (cell[1] + cell[3]) / 2 + h / 2 / k;
  return { k, X: x => r2(ox + x / k), Y: y => r2(oy - y / k) };
}
// ---- solids in 3D ----
function cabSolid(s, at, ex) {
  const [x0, y0, z0, x1, y1, z1] = s.b, d = [at[0] + s.ex[0] * ex, at[1] + s.ex[1] * ex, at[2] + s.ex[2] * ex];
  if (s.notch) { const [ny, nz] = s.notch; return prismSolid([[ny, z0], [y1, z0], [y1, z1], [y0, z1], [y0, nz], [ny, nz]], (a, b, t) => [t + d[0], a + d[1], b + d[2]], x0, x1, s.color); }
  return boxSolid(x0 + d[0], y0 + d[1], z0 + d[2], x1 + d[0], y1 + d[1], z1 + d[2], s.color);
}
function cabFacesSVG(solids, cell, yaw, pitch, marks = []) {
  const ax = viewAxes(yaw, pitch), faces = projectSolids(solids, ax), ps = faces.flatMap(f => f.pts); if (!ps.length) return '';
  const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]), bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const k = Math.min((cell[2] - cell[0]) / (bx1 - bx0), (cell[3] - cell[1]) / (by1 - by0)), ox = (cell[0] + cell[2]) / 2 - k * (bx0 + bx1) / 2, oy = (cell[1] + cell[3]) / 2 + k * (by0 + by1) / 2;
  const S = p => [r2(ox + p[0] * k), r2(oy - p[1] * k)];
  let s = faces.map(f => `<polygon points="${f.pts.map(p => S(p).join(',')).join(' ')}" fill="${f.fill}" stroke="#4a3a28" stroke-width="0.08" stroke-linejoin="round"/>`).join('');
  for (const m of marks) { const [x, y] = S(projPt(m.p, ax)); s += `<circle class="cbmark" cx="${x}" cy="${y}" r="2.1"/>` + txt(x, y + 0.9, String(m.t), { size: 2.5, anchor: 'middle', bold: true, cls: 'cbmarkt' }); }
  return s;
}
// a freestanding piece as built
function cabFreeSolids(C, B) {
  const S = [], FT = C.front.t, Hb = C.free.top === 'over' ? B.H - B.T : B.H, body = B.ff ? CCOL.frame : CCOL.side, y1 = B.D;
  if (B.legs) for (const p of B.solids.filter(p => !p.no)) { const l = boxSolid(...p.b, CCOL.kick); l.floor = true; S.push(l); }
  else if (B.bz > 0) { const k = boxSolid(0, B.ff + B.kd, 0, B.W, y1, B.bz, CCOL.kick); k.floor = true; S.push(k); }
  const box = boxSolid(0, 0, B.bz, B.W, y1, Hb, body), add = (x0, y0, z0, x1, z1, c, d) => box.after.push(boxSolid(x0, y0, z0, x1, y0 + d, z1, c)); box.after = [];
  for (const f of B.fronts) {
    if (f.kind === 'open') { add(f.x0, -1, f.z0, f.x1, f.z1, '#a88f63', 1); for (const z of f.sh) add(f.x0, -2, z, f.x1, z + B.T, CCOL.shelf, 1); continue; }
    add(f.x0, -FT, f.z0, f.x1, f.z1, CCOL.front, FT); if (f.shaker) add(f.x0 + f.shaker, -FT - 1, f.z0 + f.shaker, f.x1 - f.shaker, f.z1 - f.shaker, '#cbd5df', 1);
  }
  S.push(box); if (Hb < B.H) { const t = boxSolid(-B.over, -B.over, Hb, B.W + B.over, y1, B.H, CCOL.panel); t.last = true; S.push(t); }
  return S;
}
// the whole run as built, with the wall behind it
function cabRunSolids(C, L) {
  const S = [], D = Math.max(C.base.on ? C.base.d : 0, C.wall.on ? C.wall.d : 0), FT = C.front.t;
  const wall = boxSolid(0, D, 0, L.len, D + 60, L.H, '#e8e2d6'); wall.floor = true; S.push(wall);
  for (const row of ['base', 'wall']) for (const q of (L.rows[row] || { list: [] }).list) {
    if (q.gap) continue; const B = q.B, z = row === 'base' ? 0 : C.wall.z + C.wall.h - B.H, y0 = D - B.D, dy = B.ff + B.kd;
    const box = boxSolid(q.x, y0, z + B.z0, q.x + B.W, D, z + B.H, B.ff ? CCOL.frame : CCOL.side); box.after = [];
    if (B.z0) { const kk = boxSolid(q.x, y0 + dy, z, q.x + B.W, D, z + B.z0, CCOL.kick); kk.floor = true; S.push(kk); }
    for (const f of B.fronts) box.after.push(f.kind === 'open' ? boxSolid(q.x + f.x0, y0 - 1, z + f.z0, q.x + f.x1, y0, z + f.z1, '#a88f63') : boxSolid(q.x + f.x0, y0 - FT, z + f.z0, q.x + f.x1, y0, z + f.z1, CCOL.front));
    for (const f of B.fronts) if (f.shaker) box.after.push(boxSolid(q.x + f.x0 + f.shaker, y0 - FT - 1, z + f.z0 + f.shaker, q.x + f.x1 - f.shaker, y0 - FT, z + f.z1 - f.shaker, '#cbd5df'));
    if (row === 'wall') box.last = true; S.push(box);
  }
  for (const f of L.fill) { const d = f.d, b = boxSolid(f.x, D - d, f.z, f.x + f.w, D - d + 19, f.z + f.h, CCOL.filler); if (f.row === 'wall') b.last = true; S.push(b); }
  // the countertop is drawn after the base cabinets and before the wall cabinets
  for (const t of L.tops) { const b = boxSolid(t.x, D - t.d, C.base.h, t.x + t.w, D, C.base.h + C.top.t, CCOL.top), c = b.c; b.faces.forEach(f => { f.ref = c; }); b.c = [c[0], c[1] - 1e5, c[2]]; S.push(b); }
  return S;
}
// ---- build plans ----
function cabSteps(C, q) {
  const B = q.B, no = nm => { const i = B.parts.findIndex(p => p.name === nm); return i < 0 ? '' : ` (${i + 1})`; }, base = q.row === 'base', st = [], T = fmtCut(B.T);
  st.push(`Cut every piece in the table and write its number on it. Measure your real plywood thickness first; these sizes use ${cabThick(B.T)}.`);
  if (B.z0 > 0 && B.kd > 0) st.push(`Cut the toe kick notch out of the bottom front corner of both sides${no('Side')}: ${fmtCut(B.kd)} deep, ${fmtCut(B.z0)} high. Make one left and one right side.`);
  if (B.shelves) st.push(`Drill two rows of shelf pin holes in each side, ${cmet() ? '50 mm' : '2"'} from the front and back edges and ${cmet() ? '32 mm' : '1 1/4"'} apart. Drill them now, while the sides lie flat.`);
  if (!B.ff) st.push('Put edge banding on the front edges of the box pieces and shelves.'); else if (B.shelves) st.push('Put edge banding on the front edges of the shelves.');
  if (base) st.push(`Glue and screw the bottom${no('Bottom')} between the sides${B.z0 > 0 ? `, its underside ${fmtCut(B.z0)} up from the floor end` : ''}. Add the two stretchers${no('Top stretcher')} flush with the top, one at the front and one at the back.`);
  else st.push(`Glue and screw the top and bottom${no('Top and bottom')} between the sides, flush with the ends and the front.`);
  st.push(`Fix the mounting rail${B.row === 'wall' ? 's' : ''}${no('Mounting rail')} between the sides, flush with the back edges.`);
  st.push(`Measure both diagonals. When they match, the box is square: glue and screw the back${no('Back')} over the back edges.` + (B.type === 'sink' ? ' Cut it out for the drain and water pipes.' : ''));
  if (no('Toe kick')) st.push(`Fix the toe kick${no('Toe kick')} between the sides, against the notch.`);
  if (B.ff) st.push(`Join the face frame flat on the bench: stiles${no('Frame stile')} outside, rails${no('Frame rail')} between them. It measures ${fmtCut(B.W)} x ${fmtCut(B.H - B.z0)}. Glue it to the front of the box, flush with the outside of the sides.`);
  const dr = (B.sec || []).filter(s => s.box); if (dr.length) st.push(`Build ${dr.length > 1 ? dr.length + ' drawer boxes' : 'the drawer box'} with the bottom in its grooves: ${[...new Set(dr.map(s => `${fmtCut(s.box.w)} wide x ${fmtCut(s.box.h)} high x ${fmtCut(s.box.l)} long`))].join('; ')}. Mount the slides level and check that each box runs freely before fixing its front.`);
  if (no('Door stile')) st.push(`Make the doors: glue the rails${no('Door rail')} into the stiles${no('Door stile')} around the panel${no('Door panel')}. Do not glue the panel.`);
  if (B.doors) st.push(`Hang the door${B.doors > 1 ? 's' : ''} with ${B.hinges / B.doors} hinges each` + (B.ff ? `, covering the frame by ${fmtCut(C.front.over)}` : `, with ${fmtCut(C.front.gap)} between fronts`) + '.');
  if (!B.doors && B.type === 'open') st.push('Sand and finish the inside before mounting; it stays visible.');
  st.push(base ? 'Set the cabinet on the floor, shim it level from the highest point, and screw through the mounting rail into the wall studs.' : `Hold the cabinet with its bottom ${fmtCut(C.wall.z + C.wall.h - B.H)} above the floor and screw through both mounting rails into the wall studs.`);
  return st;
}
function cabFreeSteps(C, B) {
  const F = C.free, no = nm => { const a = B.parts.flatMap((p, i) => p.name === nm ? [i + 1] : []); return a.length ? ` (${a.join(', ')})` : ''; }, st = [], N = B.bays.length;
  st.push(`Cut every piece in the table and write its number on it. Measure your real plywood thickness first; these sizes use ${cabThick(B.T)}.`);
  if (B.z0 > 0 && B.kd > 0) st.push(`Cut the toe kick notch out of the bottom front corner of both sides${no('Side')}: ${fmtCut(B.kd)} deep, ${fmtCut(B.z0)} high. Make one left and one right side.`);
  if (B.shelves) st.push(`Drill two rows of shelf pin holes in the sides${N > 1 ? ' and on both faces of the dividers' : ''}, ${cmet() ? '50 mm' : '2"'} from the front and back edges and ${cmet() ? '32 mm' : '1 1/4"'} apart.${N > 1 ? ' Offset the holes on the two faces of a divider, so they do not meet.' : ''}`);
  if (!B.ff) st.push('Put edge banding on every plywood edge that shows.'); else if (B.shelves || B.over) st.push('Put edge banding on the front edges of the shelves' + (B.over ? ' and on the front and sides of the top.' : '.'));
  st.push(`Glue and screw the bottom${no('Bottom')} between the sides` + (B.legs ? ', flush with their lower ends.' : B.z0 > 0 ? `, its underside ${fmtCut(B.z0)} up from the floor end.` : ', flush with their lower ends.') + (F.top === 'over' ? '' : ` Do the same with the top${no('Top')}, flush with the upper ends.`));
  if (N > 1) st.push(`Fix the divider${N > 2 ? 's' : ''}${no('Divider')} so the sections are ${B.bays.map(b => fmtCut(b.w)).join(', ')} wide inside, from left to right.`);
  if (F.top === 'over') st.push(`Lay the top${no('Top')} on the sides, flush at the back${B.over ? ` and ${fmtCut(B.over)} over at the front and sides` : ''}. Glue and screw it down, or use pocket screws from inside.`);
  const fs = B.bays.map((b, i) => [i, B.solids.filter(p => p.no && p.bay === i && B.parts[p.no - 1].name === 'Fixed shelf').map(p => p.b[2]).sort((a, b) => a - b)]).filter(x => x[1].length), many = fs.length > 1 || (fs[0] || [0, []])[1].length > 1;
  if (fs.length) st.push(`Glue and screw the fixed ${many ? 'shelves' : 'shelf'}${no('Fixed shelf')} in place. Height of the underside above the floor: ${fs.map(([i, z]) => (N > 1 ? `section ${i + 1} at ` : '') + z.map(v => fmtCut(v)).join(' and ')).join('; ')}.`);
  if (no('Base support')) st.push(`Fix ${no('Toe kick') ? `the toe kick${no('Toe kick')} at the front and the base support${no('Base support')} at the back` : `the base supports${no('Base support')} at the front and back`}, on edge under the bottom.`);
  st.push(`Measure both diagonals. When they match, the box is square: glue and screw the back${no('Back')} over the back edges. The back keeps the piece from racking, so do not leave it out.`);
  if (B.ff) st.push(`Join the face frame flat on the bench: stiles${no('Frame stile')} upright, rails${no('Frame rail')}${no('Bottom frame rail')} between them. Glue it to the front of the box, flush with the outside of the sides${N > 1 ? ' and centered on the dividers' : ''}.`);
  const dr = B.sec.filter(s => s.box); if (dr.length) st.push(`Build ${dr.length > 1 ? dr.length + ' drawer boxes' : 'the drawer box'} with the bottom in its grooves: ${[...new Set(dr.map(s => `${fmtCut(s.box.w)} wide x ${fmtCut(s.box.h)} high x ${fmtCut(s.box.l)} long`))].join('; ')}. Mount the slides level and check that each box runs freely before fixing its front.`);
  if (no('Door stile')) st.push(`Make the doors: glue the rails${no('Door rail')} into the stiles${no('Door stile')} around the panel${no('Door panel')}. Do not glue the panel.`);
  if (B.doors) st.push(`Hang the doors with the hinges in the materials list` + (B.ff ? `, covering the frame by ${fmtCut(C.front.over)}` : `, with ${fmtCut(C.front.gap)} between fronts`) + '.');
  if (B.legs) st.push(`Screw the ${B.legN} legs under the bottom, close to the sides.`);
  st.push('Set the piece level, then fasten the anti-tip straps from the top to a wall stud, even when the piece feels steady.');
  return st;
}
function cabPlanSVG(rp) {
  const C = (P.cabinets || []).find(c => c.id === rp.cab); if (!C) return cabReportHead(rp, '');
  const L = cabLayout(C), x0 = SH.x0 + 3, x1 = SH.x1 - 3, y0 = SH.hdr + 19, y1 = SH.tb - 3; let s = '';
  // the overview: all cabinets in 3D and a schedule
  if (rp.view < 0) {
    const fr = C.free;
    s = cabReportHead(rp, fr ? `${cabFreeSize(L.B)}${fr.qty > 1 ? `, make ${fr.qty}` : ''}. The pieces and building steps follow.` : `${L.cabs.length} cabinets on a wall of ${fmtLong(L.len)}. One page for each different cabinet follows.`);
    const rows = fr ? L.B.bays.map((b, i) => [String(i + 1), cabTypeName('free', b.u.type), fmtCut(b.w), fmtCut((fr.top === 'over' ? L.B.H : L.B.H - L.B.T) - (fr.top === 'over' ? L.B.T : 0) - L.B.z0 - L.B.T), fmtCut(L.B.bd), '2']) : L.cabs.map(q => [q.label, cabTypeName(q.row, q.u.type), fmtCut(q.B.W), fmtCut(q.B.H), fmtCut(q.B.D), String(cabGroups(C, L).findIndex(g => g.labels.includes(q.label)) + 2)]);
    const rh = Math.min(5, 88 / Math.max(1, Math.ceil(rows.length / 2) + 1)), th = (Math.ceil(rows.length / 2) + 1) * rh;
    s += cabFacesSVG(fr ? L.errs.length && L.B.errs.length ? [] : cabFreeSolids(C, L.B) : cabRunSolids(C, L), [x0 + 10, y0, x1 - 10, y1 - th - 6], -0.5, 0.36);
    const cw = [16, 58, 28, 28, 28, 22], hd = fr ? ['No.', 'Section', 'Inside width', 'Height', 'Depth', 'Sheet'] : ['No.', 'Cabinet', 'Width', 'Height', 'Depth', 'Sheet'], half = Math.ceil(rows.length / 2);
    [0, 1].forEach(c => { const list = rows.slice(c * half, (c + 1) * half); if (!list.length) return; [hd].concat(list).forEach((r, i) => { let x = x0 + c * 200; const y = y1 - th + (i + 1) * rh - 1.2; r.forEach((t, j) => { s += txt(x, y, t, { size: 2.6, bold: !i || !j }); x += cw[j]; }); s += `<line class="frame2" x1="${x0 + c * 200}" y1="${r2(y + 1.2)}" x2="${x0 + c * 200 + 184}" y2="${r2(y + 1.2)}"/>`; }); });
    return s;
  }
  const g = cabGroups(C, L)[rp.view]; if (!g) return cabReportHead(rp, '');
  const q = g.q, B = q.B;
  s = cabReportHead(rp, `${g.labels.join(', ')}  ·  ${cabWhat(q)}  ·  ${fmtCut(B.W)} wide x ${fmtCut(B.H)} high x ${fmtCut(B.D)} deep, without doors${g.labels.length > 1 ? `  ·  make ${g.labels.length}` : ''}`);
  // exploded view with the piece numbers
  const xm = x0 + 178, ym = y0 + 128, seen = new Set(), marks = [];
  const free = q.row === 'free', sol = B.solids.map(p => ({ p, s: cabSolid(p, [0, 0, 0], 1) }));
  for (const { p, s: v } of sol) { if (!p.no || seen.has(p.no)) continue; seen.add(p.no); const top = free ? p.b[3] - p.b[0] < B.T + 1 && p.b[4] - p.b[1] > B.T + 1 : p.b[3] - p.b[0] < B.T + 1; marks.push({ t: p.no, p: [v.c[0], top ? v.c[1] : v.c[1] - (p.b[4] - p.b[1]) / 2, v.c[2]] }); }
  s += cabFacesSVG(sol.map(x => x.s), [x0, y0, xm - 4, ym - 2], -0.6, 0.42, marks);
  // front view, and a section from the side
  const c1 = [xm + 16, y0 + 8, xm + 112, ym - 14], c2 = [xm + 138, y0 + 8, x1 - 6, ym - 14], FT = C.front.t, dd = B.D + FT;
  const kk = Math.max(cabCell(c1, B.W, B.H).k, cabCell(c2, dd, B.H).k), fix = (cell, w) => { const ox = (cell[0] + cell[2]) / 2 - w / 2 / kk, oy = (cell[1] + cell[3]) / 2 + B.H / 2 / kk; return { k: kk, X: x => r2(ox + x / kk), Y: y => r2(oy - y / kk) }; };
  const xf = fix(c1, B.W), A = frameDraw(xf); cabFrontSVG(q, xf.X, xf.Y, A.out);
  A.dimH(xf.X(0), xf.X(B.W), xf.Y(0) + 6, fmtCut(B.W)); A.dimV(xf.X(0) - 5, xf.Y(0), xf.Y(B.H), fmtCut(B.H));
  const fb = (B.fronts.find(f => f.kind !== 'open') || {}).u;
  B.fronts.filter(f => f.kind !== 'open' && f.u === fb).forEach((f, i, a) => { if (i && Math.abs(a[i - 1].z0 - f.z0) < 1) return; A.dimV(xf.X(B.W) + 5, xf.Y(f.z0), xf.Y(f.z1), fmtCut(cabFl(f.z1 - f.z0)), true); });
  if (B.doorW) { const f = B.fronts.find(v => v.kind === 'door'); A.dimH(xf.X(f.x0), xf.X(f.x1), xf.Y(B.H) - 3, fmtCut(cabFl(f.x1 - f.x0 + 0.05)), true); }
  A.text(xf.X(B.W / 2), y0 + 2, 'Front', { size: 2.8, anchor: 'middle', bold: true });
  const xs = fix(c2, dd), E = frameDraw(xs), Q = (b, cls) => E.rect(b[1] + FT, b[2], b[4] + FT, b[5], cls);
  if (free) { const lz = B.legs ? B.z0 : 0, Hb = C.free.top === 'over' ? B.H - B.T : B.H, nk = B.kd && B.z0; E.poly((nk ? [[B.ff + B.kd, 0], [B.D - C.box.back, 0], [B.D - C.box.back, Hb], [B.ff, Hb], [B.ff, B.z0], [B.ff + B.kd, B.z0]] : [[B.ff, lz], [B.D - C.box.back, lz], [B.D - C.box.back, Hb], [B.ff, Hb]]).map(p => [p[0] + FT, p[1]]), 'cbopen'); }
  else E.poly([[B.ff + (B.z0 ? B.kd : 0), 0], [B.D - C.box.back, 0], [B.D - C.box.back, B.H], [B.ff, B.H], [B.ff, B.z0], [B.ff + B.kd, B.z0]].map(p => [p[0] + FT, p[1]]), 'cbopen');
  for (const p of B.solids) { const w = p.b[3] - p.b[0]; if (p.up || p.bay > 0) continue; if (free ? p.drawer && w < B.T + 1 : w < B.W * 0.2) { if (p.drawer) Q(p.b, 'cbdrw'); continue; } Q(p.b, p.front ? 'cbfront' : 'cbcut'); }
  E.dimH(xs.X(FT), xs.X(dd), xs.Y(0) + 6, fmtCut(B.D)); if (B.z0) { E.dimV(xs.X(0) - 4, xs.Y(0), xs.Y(B.z0), fmtCut(B.z0), true); if (free ? B.kd > 0 : B.kd + B.ff > 0) E.dimH(xs.X(FT), xs.X(FT + B.ff + B.kd), xs.Y(0) + 12, fmtCut(B.ff + B.kd), true); }
  E.text(xs.X(dd / 2), y0 + 2, free && B.bays.length > 1 ? 'Side, cut through section 1' : 'Side, cut through', { size: 2.8, anchor: 'middle', bold: true });
  s += A.out.join('') + E.out.join('') + txt(x1 - 3, ym - 3, scaleText(kk), { size: 2.4, anchor: 'end', cls: 'tc' });
  // pieces and steps
  const np = B.parts.length, rh = Math.min(4.6, (y1 - ym - 2) / (np + 1)), fs = Math.min(2.5, rh * 0.62), cw = [8, 40, 10, 26, 26, 18, 62]; let y = ym + rh;
  const tr = (r, b) => { let x = x0; r.forEach((t, j) => { s += txt(x, y - rh * 0.28, wrapText(t, cw[j] * 1.25, fs)[0] + (wrapText(t, cw[j] * 1.25, fs).length > 1 ? '...' : ''), { size: fs, bold: b || !j }); x += cw[j]; }); s += `<line class="frame2" x1="${x0}" y1="${r2(y)}" x2="${x0 + 190}" y2="${r2(y)}"/>`; y += rh; };
  tr(['No.', 'Piece', 'Qty', 'Length', 'Width', 'Thick', 'Notes'], true);
  B.parts.forEach((p, i) => tr([String(i + 1), p.name, String(p.qty), fmtCut(p.l), fmtCut(p.w), cabThick(p.t), p.note]));
  const steps = free ? cabFreeSteps(C, B) : cabSteps(C, q), sx = xm + 20, sw = x1 - sx - 6; let sf = 2.6, lines;
  for (;;) { lines = steps.map(t => wrapText(t, sw * 1.12, sf)); if (lines.reduce((a, l) => a + l.length * sf * 1.42 + 0.9, 0) <= y1 - ym - 1 || sf < 1.8) break; sf -= 0.1; }
  y = ym + sf + 0.5; lines.forEach((l, i) => { s += txt(sx, y, String(i + 1) + '.', { size: sf, bold: true }); l.forEach(t => { s += txt(sx + 6, y, t, { size: sf }); y += sf * 1.42; }); y += 0.9; });
  return s;
}
// ---- sheet layouts ----
function cabSheetsSVG(rp) {
  const C = (P.cabinets || []).find(c => c.id === rp.cab); if (!C) return cabReportHead(rp, '');
  const L = cabLayout(C); let s = cabReportHead(rp, `${cabSheetName(C)} sheets, grain along the long side, ${fmtCut(C.sheet.kerf)} saw cut. Numbers are the lines of the cut list.`);
  const y0 = SH.hdr + 19, cw = (SH.x1 - SH.x0) / 2, ch = (SH.tb - y0 - 2) / 3;
  L.sheets.slice(rp.view, rp.view + 6).forEach((sh, i) => {
    const x = SH.x0 + (i % 2) * cw, y = y0 + Math.floor(i / 2) * ch, k = Math.max(C.sheet.l / (cw - 12), C.sheet.w / (ch - 9)), ox = x + (cw - C.sheet.l / k) / 2, oy = y + 6;
    const used = sh.places.reduce((a, p) => a + p.l * p.w, 0) / (C.sheet.l * C.sheet.w);
    s += txt(ox, oy - 1.5, `${cabMatName(C, sh.mat)}: sheet ${sh.i + 1} of ${sh.n}, ${Math.round(used * 100)}% used`, { size: 2.5, bold: true });
    s += `<rect class="cbsheet" x="${r2(ox)}" y="${r2(oy)}" width="${r2(C.sheet.l / k)}" height="${r2(C.sheet.w / k)}"/>`;
    for (const p of sh.places) {
      const px = ox + p.x / k, py = oy + p.y / k, w = p.l / k, h = p.w / k, no = String(p.c.no), long = `${no}  ${p.c.name}  ${fmtNum(p.c.l)} x ${fmtNum(p.c.w)}`, mid = `${no}  ${fmtNum(p.c.l)} x ${fmtNum(p.c.w)}`;
      s += `<rect class="cbpc" x="${r2(px)}" y="${r2(py)}" width="${r2(w)}" height="${r2(h)}"/>`;
      const up = h > w * 1.2, a = up ? h : w, b = up ? w : h, room = t => t.length * 1.12 < a - 1, t = room(long) ? long : room(mid) ? mid : no; if (b < 1.6) continue;
      const sz = Math.min(2.1, b * 0.8); s += txt(px + w / 2 + (up ? sz * 0.35 : 0), py + h / 2 + (up ? 0 : sz * 0.35), t, { size: sz, anchor: 'middle', rot: up ? -90 : 0 });
    }
  });
  return s;
}
async function cabExportXlsx() {
  const list = (P.cabinets || []).map(C => ({ C, L: cabLayout(C) })).filter(x => x.L.cabs.length);
  if (!list.length) { flash('No cabinets in the project yet'); return; }
  const sheets = [], used = new Set();
  const nm = s => { const b = s.replace(/[\\/?*\[\]:]/g, ' '); let n = b.slice(0, 31), i = 2; while (used.has(n)) n = b.slice(0, 27) + ' ' + i++; used.add(n); return n; };
  for (const { C, L } of list) {
    sheets.push({ name: nm('Cabinets ' + C.name), rows: [['No.', 'Type', 'Width', 'Height', 'Depth']].concat(L.cabs.map(q => [q.label, cabWhat(q), fmtCut(q.B.W), fmtCut(q.B.H), fmtCut(q.B.D)])) });
    sheets.push({ name: nm('Cut list ' + C.name), rows: [['No.', 'Material', 'Piece', 'Qty', 'Length', 'Width', 'Thickness', 'Length (mm)', 'Width (mm)', 'Cabinets', 'Notes']].concat(L.cuts.map(c => [c.no, cabMatName(C, c.mat), c.name, c.qty, fmtCut(c.l), fmtCut(c.w), cabThick(c.t), +c.l.toFixed(1), +c.w.toFixed(1), c.cabs.join(', '), c.note])) });
    sheets.push({ name: nm('Materials ' + C.name), rows: [['Item', 'Size or type', 'Qty', 'Notes']].concat(cabMaterials(C, L), L.boards.length ? [['Cutting the boards', '', '', '']].concat(cabBoardRows(L)) : []) });
  }
  const bytes = buildXlsx(sheets);
  const p = await host.saveBinary(b64Encode(bytes), (P.name || 'project').replace(/[\\/:*?"<>|]/g, '_') + ' cabinets.xlsx', 'Excel workbook', 'xlsx'); if (p) flash('Exported ' + p);
}
