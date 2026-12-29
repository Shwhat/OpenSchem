// The demo project must show every feature. When a feature is added, add it to buildDemo() (ui/js/demo.js)
// and add a check here, so the demo stays complete.
export const tests = {
  'IEC and NFPA demo projects open from the Help menu and have no errors in the project check': async t => {
    await t.open();
    for (const [act, name, std] of [['demo', 'OpenSchem demo (IEC)', 'IEC'], ['demoNfpa', 'OpenSchem demo (NFPA)', 'NFPA']]) {
      await t.page.click('.menu[data-menu="help"]');
      t.eq(await t.eval(() => [...document.querySelectorAll('#dropdown .dd')].filter(d => /demo/i.test(d.textContent)).map(d => d.textContent)), ['Open IEC demo project', 'Open NFPA demo project'], 'two demos');
      await t.page.click(`#dropdown [data-act="${act}"]`);
      t.eq(await t.eval(() => [P.name, projStd()]), [name, std]);
      await t.eval(() => checkProject());
      t.ok(/^0 error/.test(await t.page.textContent('#dlgbody .sub')), await t.page.textContent('#dlgbody'));
      await t.page.click('#dlgbtns .primary');
    }
  },
  'demo projects cover every feature': async t => {
   for (const hash of ['#demo', '#demo-nfpa']) {
    await t.open(hash);
    const f = await t.eval(() => {
      const items = [...allItems()]; const syms = new Set(items.map(i => i.sym)); const kinds = new Set(P.pages.map(p => p.kind || 'sch'));
      const gfx = new Set(P.pages.flatMap(p => (p.gfx || []).map(g => g.t)));
      const lv = P.levels[0]; const rooms = new Set(lv.rooms.map(r => r.shape || (r.pts.length === 4 ? 'rect' : 'poly')));
      const reps = new Set(REPORTS.map(r => r.report));
      return {
        // the symbols of the project's standard (IEC keys, mapped to their NFPA counterparts in the NFPA demo)
        industrial: ['coil', 'no', 'nc', 'cb3', 'mc3', 'ol3', 'olnc', 'motor', 'fuse', 'pbno', 'pbnc', 'estop', 'lamp', 'term', 'ip', 'plcin',
          'tdon', 'tdoff', 'co', 'tno_on', 'tnc_on', 'tno_off', 'tnc_off', 'solc', 'sel', 'lsno', 'lsnc', 'prox', 'psw', 'tsw', 'lvl', 'flow', 'cb2', 'mpcb', 'disc3', 'xfmr', 'motor1', 'motordc', 'horn', 'heater', 'vfd', 'plug',
          'sl_cb', 'sl_mpcb', 'sl_fuse', 'sl_disc', 'sl_k', 'sl_ol', 'sl_motor', 'sl_xfmr', 'sl_vfd'].map(k => stdSym(k)).filter(s => !syms.has(s)),
        otherStd: items.filter(i => SYM[i.sym] && SYM[i.sym].std && SYM[i.sym].std !== projStd()).map(i => i.sym),
        pneumatic: PN_ORDER.filter(k => !syms.has(k)),
        pageTypes: [...new Set(P.pages.map(p => p.type || ''))].sort(),
        tubes: P.pages.flatMap(p => p.wires.filter(w => w.tube)), slShared: [...IX.dev.values()].some(d => d.items.some(i => i.role === 'sl') && d.mains.length && d.items.every(i => i.role !== 'sl' || IX.pos.get(i.id).pg.type === 'sl')),
        solXref: [...IX.dev.values()].some(d => d.main && SYM[d.main.sym].valve && d.items.some(i => SYM[i.sym].coilNo)) && [...IX.dev.values()].some(d => d.items.filter(i => SYM[i.sym].coilNo).length === 2),
        pnSl: [...IX.dev.values()].some(d => d.items.some(i => i.sym === 'pn_psw') && d.mains.length),
        valveActs: new Set(items.filter(i => SYM[i.sym] && SYM[i.sym].valve).flatMap(i => [i.actL, i.actR]).filter(Boolean)).size >= 5 && items.some(i => i.detent),
        partPrefix: Object.values(P.parts || {}).every(p => p.pn === p.mfr + '.' + p.ord && MFRS.some(m => m.code === p.mfr)),
        home: ['rpnl', 'rbrk1', 'rbrk2', 'rbrkgf', 'rnbar', 'rgbar', 'rswt', 'rsw3', 'rout', 'routgf', 'rout240', 'rlgt', 'rfan', 'rsmk'].filter(s => !syms.has(s)),
        boxes: ['bbox', 'dbox', 'plccard'].filter(s => !syms.has(s)),
        mixedCard: items.some(i => i.sym === 'plccard' && i.kind === 'DIO'),
        insideBox: items.some(i => i.inBox),
        pageKinds: [...kinds].sort(), card: P.pages.some(p => p.size === 'CARD'),
        gfx: ['line', 'poly', 'rect', 'circle', 'dim'].filter(g => !gfx.has(g)),
        text: items.some(i => i.sym === 'text'), cables: P.pages.some(p => (p.cables || []).length),
        rooms: [...rooms].sort(), floorOnly: P.pool.length > 0, legs: computeLegs().length > 0,
        layer: (P.ulayers || []).length > 0 && items.some(i => i.layer),
        parts: Object.values(P.parts || {}).some(p => p.price), partSize: Object.values(P.parts || {}).some(p => p.w),
        load: items.some(i => i.va), run: items.some(i => i.run), revs: (P.revs || []).length > 0, todos: (P.todos || []).length > 0,
        reports: ['cover', 'toc', 'panel', 'bom', 'term', 'conn', 'cables', 'cabdiag', 'tubes', 'rev', 'doors'].filter(r => !reps.has(r)),
        shapes: ['line', 'pline', 'arc', 'circle', 'ellipse', 'rect', 'polygon', 'spline', 'text'].filter(k => !(lv.shapes || []).some(x => x.t === k)),
        plineKinds: (lv.shapes || []).some(x => x.t === 'pline' && x.closed && x.b) && (lv.shapes || []).some(x => x.t === 'pline' && x.wd) && (lv.shapes || []).some(x => x.t === 'pline' && !x.closed && x.b),
        walls: (lv.shapes || []).filter(x => x.t === 'wall').length >= 8,
        doorStyles: [...new Set((lv.shapes || []).filter(x => x.t === 'opening' && x.kind === 'door').map(x => x.style))].sort(),
        openKinds: [...new Set((lv.shapes || []).filter(x => x.t === 'opening').map(x => x.kind))].sort(),
        dims: [...new Set((lv.shapes || []).filter(x => x.t === 'dim').map(x => x.kind))].sort(), assocDims: (lv.shapes || []).some(x => x.t === 'dim' && x.r1),
        annot: ['leader', 'hatch', 'insert'].filter(k => !(lv.shapes || []).some(x => x.t === k)), blockLinked: (lv.shapes || []).some(x => x.t === 'insert' && x.vals && x.vals.PART) && (lv.shapes || []).some(x => x.t === 'insert' && x.vals && x.vals.CIRCUIT),
        extras: (lv.shapes || []).some(x => x.t === 'rect' && x.r) && (lv.shapes || []).some(x => x.t === 'rect' && x.ch && x.rot) && (lv.shapes || []).some(x => x.t === 'ellipse' && x.a0 != null) && (lv.shapes || []).some(x => x.t === 'text' && x.align && x.text.includes('\n')) && ['hidden', 'center'].every(k => (lv.shapes || []).some(x => x.dash === k)),
        sheet: P.pages.some(p => p.view === 'sheet' && p.vps.length >= 2 && p.vps.some(v => v.scale > 0)),
        legend: P.pages.some(p => isFloor(p) && p.legend),
        customs: (P.customs || []).length >= 2 && P.customs.some(c => c.filters.length && c.notes) && REPORTS.filter(r => r.custom).every(r => r.rows.length > 0),
        framing: (() => { const B = P.buildings || []; const ops = B.flatMap(b => Object.values(b.walls).flatMap(w => w.ops || []));
          return [B.some(b => b.mode === 'wall'), B.some(b => b.roof.on && b.roof.type === 'gable'), B.some(b => b.roof.on && b.roof.type === 'shed'), B.some(b => b.floor.on && b.floor.skids), B.some(b => b.mode === 'building' && !b.floor.on),
            ops.some(o => o.type === 'door'), ops.some(o => o.type === 'window'), ops.some(o => o.hdr === 'flat'), ops.some(o => o.hdr !== 'flat'), B.some(b => b.cover.roof && b.cover.roofDir === 'down'),
            ['lumber', 'cutlist', 'cutplan', 'bviews'].every(r => reps.has(r)), B.every(b => !frameModel(b).errs.length),
            B.some(b => frameModel(b).roof && frameModel(b).roof.tieSplice && frameModel(b).roof.tieSplice.how === 'lap'), B.some(b => frameModel(b).roof && frameModel(b).roof.tieSplice && frameModel(b).roof.tieSplice.how === 'scab'),
            B.some(b => frameModel(b).pieces.some(p => /^part 1 of \d, joint over a stud/.test(p.note))), B.some(b => frameModel(b).pieces.some(p => p.name === 'Rim joist' && /joint over a joist/.test(p.note)))]; })(),
        decks: (() => { const DK = (P.buildings || []).filter(isDeck), Ms = DK.map(frameModel);
          return [...['ledger', 'free', 'ground'].map(k => DK.some(b => b.kind === k)), ...['54', '2x6', 'comp'].map(k => DK.some(b => b.dk.mat === k)), ...DECK_LAYS.map(([k]) => DK.some(b => b.dk.lay === k)),
            ...DCA6.species.map(([k]) => DK.some(b => b.species === k)), DK.some(b => b.link && b.link.kind === 'wall'), DK.some(b => b.link && b.link.kind === 'bwall'), DK.some(b => b.fast === 'bolt'), DK.some(b => b.cant >= 0),
            Ms.every(M => !M.errs.length), Ms.some(M => M.stairs.some(s => s.s.to === 'grade')), Ms.some(M => M.stairs.some(s => s.auto)), Ms.some(M => M.rails.length), Ms.some(M => M.plats.some(m => m.flush)), Ms.some(M => M.plats.some(m => m.led)),
            DK.some(b => b.plats.length > 1 && b.plats.every(p => p.h === b.plats[0].h)), ['dfoot', 'dframe', 'ddeck', 'delev', 'dstair'].every(v => P.pages.some(p => p.view === v)), ['hardware', 'bviews'].every(r => REPORTS.some(x => x.report === r && DK.some(b => b.id === x.bld))),
            Ms.some(M => M.hw.some(h => h.item === 'Hidden fastener clip')), Ms.some(M => M.hw.some(h => h.item === 'Deck screws'))]; })(),
        tiles: (() => { const TT = P.tiles || []; const Ls = TT.map(tileLayout); const t = T => T.tile;
          return [...['room', 'wall', 'fwall', 'typed'].map(k => TT.some(T => T.src.kind === k)), ...TILE_PATTERNS.map(([k]) => TT.some(T => t(T).pattern === k)),
            TT.some(T => t(T).pattern === 'bond' && Math.abs(t(T).bond - 1 / 3) < 0.01), TT.some(T => t(T).rot === 45), TT.some(T => t(T).start === 'corner'), TT.some(T => t(T).start === 'point'), TT.some(T => t(T).balance && t(T).start === 'center'),
            TT.some(T => T.z0 != null || T.z1 != null), TT.some(T => T.adds.length), TT.some(T => T.cuts.length), Ls.every(L => !L.err), Ls.some(L => L.geom.neg.some(n => n.label === 'Opening' || n.label === 'Door')), Ls.some(L => L.geom.neg.some(n => /Bathtub|Range|Refrigerator|Water heater/.test(n.label))),
            Ls.some(L => L.slivers.length), ['tilecuts', 'tileorder'].every(r => reps.has(r)), TT.some(T => tileCutPlan(T, tileLayout(T)).rows.some(r => r.from !== 'New tile'))]; })(),
        cabinets: (() => { const CC = P.cabinets || [], Ls = CC.map(cabLayout), FR = CC.filter(C => C.free).map(C => C.free), U = CC.flatMap(C => C.base.units.concat(C.wall.units, C.free ? C.free.units : [])), types = new Set(U.map(u => u.type));
          return [CC.some(C => C.src && C.src.kind === 'wall'), CC.some(C => C.src && C.src.kind === 'fwall'), CC.some(C => !C.src && !C.free), CC.some(C => C.box.build === 'frame'), CC.some(C => C.box.build === 'frameless'), CC.some(C => C.front.style === 'slab'), CC.some(C => C.front.style === 'shaker'),
            ...[...new Set(Object.values(CAB_TYPES).flat().map(x => x[0]))].map(k => types.has(k)), CC.some(C => !C.free && !C.base.on), U.some(u => u.w), U.some(u => !u.w), U.some(u => u.d), U.some(u => u.h), Ls.every(L => !L.errs.length), Ls.some(L => L.geom.holes.some(h => h.label === 'Window')), Ls.some(L => L.tops.length > 1), ...CAB_BASES.map(b => FR.some(F => F.base === b[0])), ...CAB_TOPS.map(b => FR.some(F => F.top === b[0])), ...CAB_TYPES.free.map(b => FR.some(F => F.units.some(u => u.type === b[0]))), FR.some(F => F.qty > 1), FR.some(F => F.units.length > 1), Ls.some(L => L.B && L.B.parts.some(p => /meeting on a divider/.test(p.note))), ['cabplan', 'cabcut', 'cabsheets', 'cabmat'].every(r => reps.has(r))]; })(),
        layoutPlaced: P.pages.some(p => p.kind === 'layout' && p.lay.some(o => o.t === 'dev') && p.lay.some(o => o.t === 'rail') && p.lay.some(o => o.t === 'duct')),
        trace: (() => {
          const devices = Object.values(P.trace.devices), boxes = Object.values(P.trace.boxes);
          const branch = devices.some(d => devices.filter(child => child.feed && child.feed.sourceType === 'device' && child.feed.sourceId === d.id).length >= 2);
          const sharedBox = boxes.some(box => {
            const circuits = new Set(box.members.map(id => P.trace.devices[id] && P.trace.devices[id].circuitId));
            return circuits.size > 1;
          });
          const photo = devices.some(d => (d.photos || []).some(photo => P.assets[photo.asset]));
          return [
            devices.filter(d => d.circuitId === Object.values(P.trace.circuits).find(c => c.fn === 'CKT6').id).length >= 12,
            branch,
            devices.some(d => d.feed && d.feed.sourceType === 'unknown' && !d.verified),
            sharedBox,
            P.pages.filter(p => p.traceGenerated && p.fn === 'CKT6').length > 1,
            photo,
          ];
        })(),
      };
    });
    t.eq(f.industrial, [], 'industrial symbols missing'); t.eq(f.home, [], 'home symbols missing'); t.eq(f.boxes, [], 'boxes missing');
    t.ok(f.mixedCard, 'PLC card with inputs and outputs'); t.ok(f.insideBox, 'symbols inside a device box');
    t.eq(f.pageKinds, ['cab', 'floor', 'frame', 'layout', 'sch', 'tile'], hash); t.eq(f.cabinets, Array(38).fill(true), 'cabinets: floor plan, framing and typed walls, face frame and frameless, slab and shaker doors, every cabinet type, wall cabinets only, set and shared widths, own depth and height, no problems, a window, a countertop in two pieces, freestanding pieces with every base, top and section type, a pair, several sections, a split back, cabinet reports'); t.eq(f.decks, Array(29).fill(true), 'decks: ledger, freestanding and ground level, all decking materials, layouts and species, linked to a floor plan wall and a building wall, bolts, a set cantilever, no problems, stairs and steps, guards, flush beams, ledger, L-shape, all deck pages, hardware lists and views, clips and screws'); t.eq(f.tiles, Array(24).fill(true), 'tiles: room, wall, framing wall and typed sources, all six patterns, 1/3 bond, 45 degrees, corner, picked and balanced starts, height range, added and cut-out areas, openings and blocks left out, slivers flagged, tile reports, offcuts reused'); t.eq(f.framing, Array(16).fill(true), 'framing: wall, gable and shed roofs, floor on skids and none, doors, windows, flat and double headers, roof panels, framing reports, no problems, lapped and scabbed tie splices, plate and rim splices'); t.ok(f.card, 'note card page');
    t.eq(f.gfx, [], 'graphics missing'); t.ok(f.text && f.cables, 'text and cables');
    t.eq(f.rooms, ['circle', 'ellipse', 'rect'], 'room shapes'); t.ok(f.floorOnly && f.legs, 'floor-only device and switch legs');
    t.ok(f.layer, 'user layer in use'); t.ok(f.parts && f.partSize, 'parts with prices and sizes');
    t.ok(f.load && f.run, 'load and run length'); t.ok(f.revs && f.todos, 'revisions and to-dos');
    t.eq(f.shapes, [], 'floor plan shapes missing');
    t.ok(f.walls, 'walls'); t.eq(f.doorStyles, ['bifold', 'double', 'garage', 'pocket', 'single', 'sliding']); t.eq(f.openKinds, ['door', 'opening', 'window']);
    t.eq(f.dims, ['ali', 'lin']); t.ok(f.assocDims, 'dimensions tied to walls'); t.eq(f.annot, [], 'leader, hatch and blocks'); t.ok(f.blockLinked, 'block attributes on the BOM and loads'); t.ok(f.sheet, 'view sheet'); t.ok(f.extras, 'rounded and rotated cut-corner rectangles, elliptical arc, multi-line text, hidden and center lines'); t.ok(f.plineKinds, 'rounded, wide and arc polylines');
    t.eq(f.reports, [], 'reports missing'); t.ok(f.layoutPlaced, 'panel layout with devices, rails and ducts'); t.ok(f.legend, 'circuit legend placed on a floor plan'); t.ok(f.customs, 'custom reports with filters, notes and rows');
    t.eq(f.otherStd, [], 'only symbols of the project standard'); t.eq(f.pneumatic, [], 'pneumatic symbols missing'); t.eq(f.pageTypes, ['', 'pneu', 'sl'], 'schematic, single-line and pneumatic pages');
    t.ok(f.tubes.length >= 10 && new Set(f.tubes.map(w => w.od)).size >= 3 && f.tubes.every(w => w.color && w.len && w.part), 'tubes with sizes, colors, lengths and part numbers');
    t.ok(f.slShared, 'single-line symbols share devices with multi-line symbols'); t.ok(f.solXref, 'valve solenoids cross-reference their valves, one valve with two solenoids');
    t.ok(f.pnSl, 'pneumatic pressure switch is the same device as its contact'); t.ok(f.valveActs, 'valve actuators and detent'); t.ok(f.partPrefix, 'part numbers are manufacturer code and order number');
    t.eq(f.trace, Array(6).fill(true), 'residential trace branch, unknown feed, shared box, continuation pages and sample photo');
   }
  },
  'demo project pages render, and the voltage drop shows on the panel schedule': async t => {
    await t.open('#demo-nfpa');
    t.eq(await t.eval(() => allPages().filter(pg => { try { pageSVG(pg); return false; } catch (e) { return true; } }).map(pageName)), [], 'NFPA demo pages render');
    await t.open('#demo');
    const errs = await t.eval(() => { const out = []; for (const pg of allPages()) { try { pageSVG(pg); } catch (e) { out.push(pageName(pg) + ': ' + e.message); } } return out; });
    t.eq(errs, []);
    const vd = await t.eval(() => REPORTS.filter(r => r.report === 'panel').flatMap(r => r.rows.map(x => x.cells.map(c => c.join(' ')))).find(r => r[2] === 'BRK5'));
    t.ok(vd && /%$/.test(vd[10]), 'voltage drop for the garage circuit: ' + JSON.stringify(vd));
  },
};
