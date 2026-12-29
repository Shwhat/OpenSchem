// Freestanding bookcases and cabinets: the dialogs, sections, pieces and build plans.
export const tests = {
  'freestanding: the bookcase dialog makes a page with sections, reports and an anti-tip strap': async t => {
    await t.open('#ind');
    await t.eval(() => newFreeDlg('bookcase'));
    for (const [k, v] of [['name', 'Library'], ['w', '72"'], ['h', '80"'], ['d', '12"']]) await t.page.fill(`input[name="${k}"]`, v);
    await t.confirm();
    t.eq(await t.eval(() => [page().kind, pageName(page()), ribbonTab]), ['cab', 'Library/1', 'cabinets']);
    const r = await t.eval(() => { const C = P.cabinets[0], L = cabLayout(C); return { reps: ['cabplan', 'cabcut', 'cabsheets', 'cabmat'].map(k => REPORTS.some(x => x.report === k && x.cab === C.id)), msgs: L.errs.concat(L.warns), w: L.rows.free.list.map(q => +(q.w / 25.4).toFixed(4)), mat: cabMaterials(C, L).map(m => m[0]) }; });
    t.eq(r.reps, [true, true, true, true]); t.eq(r.msgs, []); t.eq(r.w, [23, 23, 23], '72" less two sides and two dividers of 3/4", in three');
    t.ok(r.mat.includes('Anti-tip strap or bracket') && !r.mat.includes('Mounting screw'), 'made to stand on the floor');
    await t.eval(() => ACTIONS.cabGoPlans()); t.eq(await t.eval(() => page().report), 'cabplan');
    t.eq(await t.eval(() => REPORTS.filter(x => x.report === 'cabplan').length), 2);
  },
  'freestanding: widths are shared, dragged and undone, and sections are added and deleted': async t => {
    await t.open('#ind');
    await t.eval(() => { addCabinets(newFreePiece('A', 'bookcase', { w: 72 * 25.4 })); sel = new Set([P.cabinets[0].free.units[0].id]); render(); });
    const ws = () => t.eval(() => cabLayout(P.cabinets[0]).rows.free.list.map(q => +(q.w / 25.4).toFixed(3)));
    const set = async (k, v) => { await t.page.fill(`#props input[data-k="${k}"]`, v); await t.key('Tab'); };
    await set('cbu.w', '30"'); t.eq(await ws(), [30, 19.5, 19.5]);
    await set('cbu.shelves', '2'); t.eq(await t.eval(() => cabLayout(P.cabinets[0]).B.fronts[0].sh.length), 2);
    await set('cbu.w', '80"'); t.ok(await t.eval(() => /do not fit/.test($('#content').textContent)), 'explained on the page'); await t.eval(() => undo()); t.eq(await ws(), [30, 19.5, 19.5]);
    const p = x => t.eval(x => { const xf = FRAME_XF.get(page().id); return [xf.X(x), xf.Y(900)]; }, x), a = await p((0.75 + 30 + 0.375) * 25.4), b = await p((0.75 + 24 + 0.375) * 25.4);
    await t.drag(a[0], a[1], b[0], b[1]); const r = await ws(); t.ok(Math.abs(r[0] - 24) < 0.6, 'dragged: ' + r); t.ok(Math.abs(r[0] + r[1] + r[2] - 69) < 0.01, 'the piece keeps its width');
    t.ok(await t.eval(() => P.cabinets[0].free.units.some(u => !u.w)), 'one section still takes the rest');
    await t.eval(() => undo()); t.eq(await ws(), [30, 19.5, 19.5]);
    await t.eval(() => ACTIONS.cabAddSection()); t.eq((await ws()).length, 4); await t.eval(() => ACTIONS.cabAddBase()); t.eq((await ws()).length, 4, 'no wall cabinets on a freestanding piece');
    await t.eval(() => { sel = new Set(P.cabinets[0].free.units.slice(1).map(u => u.id)); delSel(); }); t.eq(await ws(), [70.5], 'the last section fills the piece');
    await t.eval(() => { sel = new Set([P.cabinets[0].free.units[0].id]); delSel(); }); t.eq((await ws()).length, 1, 'the last section stays');
    await t.eval(() => { sel.clear(); render(); }); await set('cb.free.w', '60"'); await set('cb.free.d', '14"');
    t.eq(await t.eval(() => { const B = cabLayout(P.cabinets[0]).B; return [B.W, B.D].map(v => Math.round(v / 25.4)); }), [60, 14]);
  },
  'freestanding: pieces add up and solid pieces do not run into each other, in every combination': async t => {
    await t.open('#ind');
    const r = await t.eval(() => {
      const bad = [], I = 25.4; let n = 0;
      for (const units of ['na', 'metric']) { P.units = units === 'na' ? P.units : 'metric'; for (const build of ['frame', 'frameless']) for (const [base] of CAB_BASES) for (const [top] of CAB_TOPS) for (const [type] of CAB_TYPES.free) for (const [w, h, N] of [[24, 36, 1], [66, 40, 2], [90, 84, 3]]) {
        const C = newFreePiece('A', 'cabinet', { w: w * I, h: h * I, d: 16 * I, base, top, units: Array.from({ length: N }, () => cabU('free', type)) }); C.box.build = build; C.front.style = N > 1 ? 'shaker' : 'slab'; const B = cabBuildFree(C), tag = [units, build, base, top, type, w].join(' '); n++;
        if (B.errs.length) { bad.push(tag + ': ' + B.errs[0]); continue; }
        const S = B.solids, x1 = Math.max(...S.map(s => s.b[3])), z1 = Math.max(...S.map(s => s.b[5])), z0 = Math.min(...S.map(s => s.b[2]));
        if (Math.abs(x1 - w * I - (top === 'over' ? C.free.over : 0)) > 0.1 || Math.abs(z1 - h * I) > 0.1 || Math.abs(z0) > 0.1) bad.push(tag + ': outside size');
        for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i].b, b = S[j].b, o = k => Math.min(a[k + 3], b[k + 3]) - Math.max(a[k], b[k]); if (o(0) > 0.2 && o(1) > 0.2 && o(2) > 0.2) { bad.push(tag + `: ${(B.parts[S[i].no - 1] || {}).name} in ${(B.parts[S[j].no - 1] || {}).name}`); i = S.length; break; } }
        // the piece in the table has the size that is drawn
        for (const s of S) { if (!s.no) continue; const p = B.parts[s.no - 1], d = [0, 1, 2].map(k => s.b[k + 3] - s.b[k]).sort((a, b) => a - b), q = [p.l, p.w, p.t].sort((a, b) => a - b); if (p.name !== 'Door stile' && d.some((v, k) => Math.abs(v - q[k]) > 2)) { bad.push(tag + ': size of ' + p.name + ' ' + d.map(v => (v / I).toFixed(2)) + ' / ' + q.map(v => (v / I).toFixed(2))); break; } }
      } }
      return { n, bad: bad.slice(0, 12), c: bad.length };
    });
    t.eq(r.n, 480); t.eq([r.c, r.bad], [0, []]);
  },
  'freestanding: more than one piece multiplies the cut list, sizes that cannot work are refused, and files reopen': async t => {
    await t.open('#ind');
    const q = await t.eval(() => { const C = newFreePiece('N', 'cabinet', { qty: 3 }); addCabinets(C); const L = cabLayout(C); return [L.cabs.map(c => c.label), L.cuts.find(c => c.name === 'Side').qty, cabGroups(C, L).length, L.sheets.flatMap(s => s.places).length === L.cuts.filter(c => c.mat !== 'solid').reduce((a, c) => a + c.qty, 0)]; });
    t.eq(q, [['F1', 'F2', 'F3'], 6, 1, true]);
    await t.eval(() => { sel.clear(); render(); }); await t.page.fill('#props input[data-k="cb.free.qty"]', '0'); await t.key('Tab'); t.eq(await t.eval(() => P.cabinets[0].free.qty), 3, '0 pieces refused');
    t.eq(await t.eval(() => { const a = newFreePiece('x', 'cabinet', { base: 'none' }); a.box.build = 'frameless'; const b = newFreePiece('y', 'bookcase', { w: 48 * 25.4, units: [cabU('free', 'open')] }); return [/reach the floor/.test(cabLayout(a).warns.join()), /sag under books/.test(cabLayout(b).warns.join())]; }), [true, true]);
    await t.eval(() => dupPage()); t.eq(await t.eval(() => [P.cabinets.length, new Set(P.cabinets.flatMap(C => C.free.units.map(u => u.id))).size === P.cabinets.reduce((a, C) => a + C.free.units.length, 0)]), [2, true]);
    t.eq(await t.eval(() => { P = JSON.parse(JSON.stringify(P)); CABCACHE.clear(); render(); return cabLayout(P.cabinets[1]).errs.length; }), 0);
  },
};
