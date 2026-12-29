// Cabinets: filling a wall, changing sizes, parts, sheet layouts, build plans and links to walls.
export const tests = {
  'cabinets: the dialog fills a wall, and gives a page, a Cabinets tab, a tree section and four reports': async t => {
    await t.open('#ind');
    await t.eval(() => newCabDlg());
    await t.page.fill('input[name="name"]', 'Pantry'); await t.page.fill('input[name="len"]', "10'"); await t.page.fill('input[name="bd"]', '22"');
    await t.confirm();
    t.eq(await t.eval(() => [page().kind, pageName(page()), ribbonTab]), ['cab', 'Pantry/1', 'cabinets']);
    t.ok(await t.eval(() => $('#tab-pages').textContent.includes('Cabinets')), 'Cabinets section in the page tree');
    const r = await t.eval(() => { const C = P.cabinets[0], L = cabLayout(C); return { reps: ['cabplan', 'cabcut', 'cabsheets', 'cabmat'].map(k => REPORTS.some(x => x.report === k && x.cab === C.id)), errs: L.errs, warns: L.warns, n: L.rows.base.list.length, w: L.rows.base.list.map(q => q.w / 25.4), d: L.rows.base.list[0].B.D / 25.4 }; });
    t.eq(r.reps, [true, true, true, true]); t.eq([r.errs, r.warns], [[], []]); t.eq(r.n, 4); t.eq(r.w, [29.25, 29.25, 29.25, 29.25], '10 ft less two 1 1/2" fillers, in four'); t.ok(Math.abs(r.d - 22) < 1e-6, 'depth from the dialog');
    t.eq(await t.eval(() => $('#content').querySelectorAll('[data-cabedge]').length), 8, 'a drag handle at each cabinet');
  },
  'cabinets: a set width moves the others, and rows that do not fit are explained': async t => {
    await t.open('#ind');
    await t.eval(() => { const C = newCabinets('A'); C.base.units = cabFillRow(C, 'base'); C.wall.units = cabFillRow(C, 'wall'); addCabinets(C); sel = new Set([C.base.units[1].id]); render(); });
    const set = async (k, v) => { await t.page.fill(`#props input[data-k="cbu.${k}"]`, v); await t.key('Tab'); };
    const ws = () => t.eval(() => cabLayout(P.cabinets[0]).rows.base.list.map(q => +(q.w / 25.4).toFixed(4)));
    t.eq(await ws(), [35.25, 35.25, 35.25, 35.25]);
    await set('w', '30"'); t.eq(await ws(), [37, 30, 37, 37]);
    await set('w', ''); t.eq(await ws(), [35.25, 35.25, 35.25, 35.25], 'empty shares the wall again');
    await set('w', '4"'); t.eq(await ws(), [35.25, 35.25, 35.25, 35.25], 'too narrow is refused');
    await set('w', "11'"); t.ok(await t.eval(() => /do not fit/.test(cabLayout(P.cabinets[0]).errs.join()) && /do not fit/.test($('#content').textContent)), 'explained on the page');
    await t.eval(() => checkProject()); t.ok((await t.page.textContent('#dlgbody')).includes('do not fit'), 'and in the project check'); await t.page.click('#dlgbtns .primary');
    await t.eval(() => undo()); t.eq(await ws(), [35.25, 35.25, 35.25, 35.25], 'undo');
    await set('d', '18"'); t.eq(await t.eval(() => cabLayout(P.cabinets[0]).cabs.slice(0, 4).map(q => Math.round(q.B.D / 25.4))), [24, 18, 24, 24]);
    // depth of the whole row from Properties, and a longer wall
    await t.eval(() => { sel.clear(); render(); });
    await t.page.fill('#props input[data-k="cb.base.d"]', '20"'); await t.key('Tab');
    await t.page.fill('#props input[data-k="cb.len"]', "11'"); await t.key('Tab');
    t.eq(await t.eval(() => cabLayout(P.cabinets[0]).cabs.slice(0, 4).map(q => [q.w / 25.4, Math.round(q.B.D / 25.4)])), [[32.25, 20], [32.25, 18], [32.25, 20], [32.25, 20]]);
  },
  'cabinets: dragging the line between two cabinets changes both, and one undo puts it back': async t => {
    await t.open('#ind');
    await t.eval(() => { const C = newCabinets('A'); C.base.units = cabFillRow(C, 'base'); C.wall.units = cabFillRow(C, 'wall'); addCabinets(C); });
    const at = x => t.eval(x => { const xf = FRAME_XF.get(page().id); return [xf.X(x), xf.Y(400)]; }, x);
    const x0 = 36.75 * 25.4, a = await at(x0), b = await at(x0 - 6 * 25.4); await t.drag(a[0], a[1], b[0], b[1]);
    const w = () => t.eval(() => cabLayout(P.cabinets[0]).rows.base.list.map(q => +(q.w / 25.4).toFixed(3)));
    const r = await w(); t.ok(Math.abs(r[0] - 29.25) < 0.6 && r[0] * 2 % 1 === 0, 'snaps to 1/2": ' + r); t.ok(Math.abs(r[0] + r[1] - 70.5) < 0.01, 'the pair keeps its width'); t.eq(r.slice(2), [35.25, 35.25]);
    await t.eval(() => undo()); t.eq(await w(), [35.25, 35.25, 35.25, 35.25]);
    const c = await at(20 * 25.4); await t.click(c[0], c[1]); t.ok(await t.eval(() => $('#props').textContent.includes('Cabinet B1')), 'click selects');
    await t.eval(() => cabShift(1)); t.eq(await t.eval(() => P.cabinets[0].base.units.findIndex(u => sel.has(u.id))), 1);
    await t.eval(() => delSel()); t.eq(await t.eval(() => P.cabinets[0].base.units.length), 3);
  },
  'cabinets: the pieces add up to the cabinet, for a face frame and a frameless box': async t => {
    await t.open('#ind');
    const r = await t.eval(() => { const I = 25.4, out = {}; for (const build of ['frame', 'frameless']) {
      const C = newCabinets('A'); C.box.build = build; const B = cabBuild(C, 'base', cabU('base', 'door'), 30 * I), W = cabBuild(C, 'wall', cabU('wall', 'doors'), 30 * I);
      const S = (X, n) => X.parts.filter(p => p.name === n).map(p => [p.qty, +(p.l / I).toFixed(4), +(p.w / I).toFixed(4)]);
      out[build] = { side: S(B, 'Side'), bottom: S(B, 'Bottom'), back: S(B, 'Back'), stile: S(B, 'Frame stile'), rail: S(B, 'Frame rail'), df: S(B, 'Drawer front'), door: S(B, 'Door'), ds: S(B, 'Drawer side'), dfb: S(B, 'Drawer front and back'), db: S(B, 'Drawer bottom'), wside: S(W, 'Side'), wtop: S(W, 'Top and bottom'),
        box: [0, 1, 2].map(i => +((Math.max(...B.solids.filter(s => !s.front && !s.drawer).map(s => s.b[i + 3])) - Math.min(...B.solids.filter(s => !s.front && !s.drawer).map(s => s.b[i]))) / I).toFixed(4)) };
    } return out; });
    t.eq(r.frame, { side: [[2, 34.5, 23]], bottom: [[1, 28.5, 23]], back: [[1, 30.5, 30]], stile: [[2, 30.5, 1.5]], rail: [[3, 27, 1.5]], df: [[1, 28, 6]], door: [[2, 22, 13.9375]], ds: [[2, 22, 4]], dfb: [[2, 25, 4]], db: [[1, 25.4375, 21.4375]], wside: [[2, 30, 11]], wtop: [[2, 28.5, 11]], box: [30, 24, 34.5] });
    t.eq(r.frameless.side, [[2, 34.5, 23.75]]); t.eq(r.frameless.stile, []); t.eq(r.frameless.df, [[1, 29.875, 6]]); t.eq(r.frameless.door, [[2, 24.25, 14.875]]); t.eq(r.frameless.dfb, [[2, 26.5, 4.25]]); t.eq(r.frameless.box, [30, 24, 34.5]);
    // no two solid pieces of a box share space
    const clash = await t.eval(() => { const out = []; for (const build of ['frame', 'frameless']) for (const m of ['door', 'doors', 'drawers', 'sink', 'open']) { const C = newCabinets('A'); C.box.build = build; const S = cabBuild(C, 'base', cabU('base', m), 800).solids;
      for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i].b, b = S[j].b; if ([0, 1, 2].every(k => Math.min(a[k + 3], b[k + 3]) - Math.max(a[k], b[k]) > 0.01)) out.push([build, m, S[i].no, S[j].no]); } } return out; });
    t.eq(clash, [], 'pieces do not overlap');
  },
  'cabinets: every piece is on a sheet once, inside it, without overlaps, and too-large pieces are reported': async t => {
    await t.open('#demo');
    const bad = await t.eval(() => P.cabinets.flatMap(C => { const L = cabLayout(C), out = []; 
      for (const c of L.cuts.filter(c => c.mat !== 'solid')) { const n = L.sheets.flatMap(s => s.places).filter(p => p.c === c).length; if (n !== c.qty) out.push([c.name, n, c.qty]); }
      for (const c of L.cuts.filter(c => c.mat === 'solid')) { const n = L.boards.flatMap(b => b.cuts).filter(p => p === c).length; if (n !== c.qty) out.push([c.name, n, c.qty]); }
      for (const b of L.boards) if (b.cuts.reduce((a, c) => a + c.l + C.sheet.kerf, 0) - C.sheet.kerf > C.sheet.board + 0.1) out.push('board over');
      for (const s of L.sheets) s.places.forEach((p, i) => { if (p.x + p.l > C.sheet.l + 0.1 || p.y + p.w > C.sheet.w + 0.1) out.push('outside'); if (p.turned && !['thin', 'drawer'].includes(s.mat)) out.push('grain'); s.places.slice(i + 1).forEach(q => { const k = C.sheet.kerf - 0.1; if (Math.min(p.x + p.l, q.x + q.l) - Math.max(p.x, q.x) > -k && Math.min(p.y + p.w, q.y + q.w) - Math.max(p.y, q.y) > -k) out.push('overlap ' + s.mat); }); });
      return out; }));
    t.eq(bad, []);
    t.ok(await t.eval(() => { const C = clone(P.cabinets[1]); C.id = 'x'; C.sheet.w = 300; return cabLayout(C).errs.some(e => /larger than a sheet/.test(e)); }), 'a sheet too small is explained');
  },
  'cabinets: a floor plan wall gives the length face to face, keeps doors and windows free and stays linked': async t => {
    await t.open('#demo');
    await t.eval(() => { const lv = P.levels[0], w = lvWalls(lv).find(w => openingsOf(lv, w).some(o => o.style === 'pocket')); goPage(P.pages.find(p => isFloor(p) && p.level === lv.id).id); sel = new Set([w.id]); render(); cabFromFloor(); });
    const opts = await t.eval(() => [...document.querySelectorAll('select[name="room"] option')].map(o => o.textContent)); t.ok(opts.some(o => /^Kitchen/.test(o)) && opts.some(o => /^Bath/.test(o)), 'rooms on both sides: ' + opts);
    await t.page.selectOption('select[name="room"]', { label: opts.find(o => /^Kitchen/.test(o)) }); await t.confirm();
    const r = await t.eval(() => { const C = cabOf(page()), L = cabLayout(C), lv = P.levels[0], k = lvScale(lv); window.__c = C.id; return { len: L.len / 25.4, want: (120 * k) / 25.4 - (6.5 + 4.5) / 2, holes: L.geom.holes.map(h => h.label), over: L.rows.base.list.some(q => !q.gap && L.geom.holes.some(h => h.x0 < q.x + q.w - 1 && h.x1 > q.x + 1)), errs: L.errs, warns: L.warns }; });
    t.ok(Math.abs(r.len - r.want) < 0.3, `inside length ${r.len}, expected ${r.want}`); t.ok(r.holes.includes('Door')); t.eq([r.over, r.errs, r.warns], [false, [], []]);
    await t.eval(() => { const lv = P.levels[0]; commit(() => { const kd = lvWalls(lv).find(w => w.a[0] === 160 && w.b[0] === 160); kd.a[0] = kd.b[0] = 165; }); });
    t.ok(await t.eval(l => cabLayout(cabOf(page())).len / 25.4 > l + 9, r.len), 'follows a moved wall');
    await t.eval(() => { const lv = P.levels[0], C = cabOf(page()); commit(() => { lv.shapes = lv.shapes.filter(s => s.id !== C.src.wall); }); });
    t.ok(await t.eval(() => { const L = cabLayout(cabOf(page())); return L.geom.lost && L.warns.some(w => /wall is gone/.test(w)) && L.cabs.length > 0; }), 'keeps its last length');
  },
  'cabinets: a framing wall, metric sizes, build plan pages, duplicate, delete and Excel': async t => {
    await t.open('#ind');
    await t.eval(() => { setUnits('metric'); const b = newBuilding('building'); P.buildings.push(b); syncFramePages(b); sortPages(); goPage(P.pages.find(p => p.bld === b.id && p.view === 'back').id); cabFromFrame(); });
    await t.confirm();
    const r = await t.eval(() => { const C = cabOf(page()), L = cabLayout(C); return [C.src.kind, C.box.build, C.base.d, L.errs, L.cuts.every(c => Math.abs(c.l * 2 - Math.round(c.l * 2)) < 0.2), cabMaterials(C, L).some(m => /1220 x 2440 mm/.test(m[3]))]; });
    t.eq(r, ['fwall', 'frameless', 600, [], true, true]);
    await t.eval(() => cabGoReport('cabplan')); t.eq(await t.eval(() => page().report), 'cabplan');
    const pages = await t.eval(() => REPORTS.filter(x => x.report === 'cabplan').map(x => { goPage(x.id); return $('#content').textContent; }));
    t.ok(pages.length >= 3 && /Schedule|Cabinet/.test(pages[0]) && pages.slice(1).every(s => s.includes('Side, cut through') && s.includes('Measure both diagonals') && s.includes('Mounting rail')), 'views, pieces and steps on each plan');
    await t.eval(() => { goPage(P.pages.find(isCab).id); dupPage(); }); t.eq(await t.eval(() => [P.cabinets.length, new Set(P.cabinets.flatMap(C => C.base.units.map(u => u.id))).size === P.cabinets.reduce((a, C) => a + C.base.units.length, 0)]), [2, true]);
    await t.eval(() => cabExportXlsx());
    await t.eval(() => delPage()); t.eq(await t.eval(() => [P.cabinets.length, P.pages.filter(isCab).length]), [1, 1]);
  },
};
