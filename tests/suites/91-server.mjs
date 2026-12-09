// The server: accounts, projects on the server, sharing, the edit lock, revision conflicts, per-user and shared data.
// Builds the server binary, starts it on a free port with an empty data folder, and drives the interface through it.
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import net from 'net';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const bin = path.join(ROOT, 'build', process.platform === 'win32' ? 'openschem-test.exe' : 'openschem-test');
execFileSync('go', ['build', '-o', bin, '.'], { cwd: ROOT, env: { ...process.env, CGO_ENABLED: '0' }, stdio: 'inherit' });
const port = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'openschem-test-'));
const proc = spawn(bin, [], { env: { ...process.env, OPENSCHEM_ADDR: '127.0.0.1:' + port, OPENSCHEM_DATA: data }, stdio: 'ignore' });
proc.unref();
process.on('exit', () => { proc.kill(); fs.rmSync(data, { recursive: true, force: true }); });
const URL = 'http://127.0.0.1:' + port;
for (let i = 0; i < 100; i++) { try { if ((await fetch(URL + '/healthz')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 50)); }

let n = 0;
const uname = base => `${base}${Date.now() % 100000}${n++}`;
const H = { 'X-OpenSchem': '1' };

// sign up through the API with the page's own cookies, then open the app
async function signup(page, base) {
  const name = uname(base);
  const r = await page.request.post(URL + '/api/signup', { headers: H, data: { name, password: 'password123' } });
  if (!r.ok()) throw new Error('signup failed: ' + (await r.text()));
  return { name, id: (await r.json()).id };
}
async function openApp(page, q = '') {
  await page.goto(URL + '/' + q);
  await page.waitForFunction(() => typeof P !== 'undefined' && P && P.pages && typeof host !== 'undefined');
  await page.waitForTimeout(150);
}
// a second signed-in person in their own browser
async function second(t, base) {
  const ctx = await t.page.context().browser().newContext({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const u = await signup(page, base);
  return { ctx, page, u, errors, done: async () => { await ctx.close(); if (errors.length) throw new Error('page error (second user): ' + errors.join(' | ')); } };
}
async function api(page, method, url, data) {
  const r = await page.request.fetch(URL + url, { method, headers: H, data });
  return r.status() === 200 ? r.json() : { status: r.status(), body: await r.text() };
}
// save the open project to the server under a name, through the Save as dialog
async function saveAs(page, name) {
  await page.evaluate(() => { saveAs(); });
  await page.waitForSelector('#dlg[open] input[name=v]');
  await page.fill('#dlg input[name=v]', name);
  await page.click('#dlgbtns .primary');
  await page.waitForFunction(() => host.srv && filePath.startsWith('srv:') && !dirty);
}
async function pick(page, label) {
  await page.waitForSelector('#dlg[open] #dlgbtns button');
  await page.click(`#dlgbtns button:has-text("${label}")`);
}

export const tests = {
  'sign-in page, account creation and the account menu': async t => {
    const p = t.page;
    await p.goto(URL + '/');
    t.ok(p.url().endsWith('/login'), 'signed-out visitors go to the sign-in page');
    const name = uname('devon');
    await p.click('#tabs button[data-t=up]');
    await p.fill('#name', name); await p.fill('#pw', 'password123'); await p.fill('#pw2', 'password124');
    await p.click('#go');
    t.eq(await p.textContent('#msg'), 'The passwords do not match.');
    await p.fill('#pw2', 'password123'); await p.click('#go');
    await p.waitForURL(URL + '/');
    await p.waitForFunction(() => typeof P !== 'undefined' && P && P.pages);
    t.eq(await p.textContent('#acct'), name, 'the account menu shows the user name');
    await p.dispatchEvent('#acct', 'mousedown');
    t.eq(await p.$$eval('#dropdown .dd span:first-child', els => els.map(e => e.textContent)), ['About OpenSchem', 'Change password...', 'Sign out']);
    await p.dispatchEvent('.menu[data-menu=file]', 'mousedown');
    const items = await p.$$eval('#dropdown .dd span:first-child', els => els.map(e => e.textContent));
    t.ok(items.includes('Share project...') && items.includes('Download project (.osp)'), 'server items in the File menu');
    // sign out and back in with the form
    await Promise.all([p.waitForURL(URL + '/login'), p.evaluate(() => { closeMenus(); signOut(); })]);
    await p.fill('#name', name); await p.fill('#pw', 'wrong-password'); await p.click('#go');
    await p.waitForFunction(() => document.getElementById('msg').textContent);
    t.eq(await p.textContent('#msg'), 'Wrong user name or password.');
    await p.fill('#pw', 'password123'); await p.click('#go');
    await p.waitForURL(URL + '/');
  },

  'save to the server, reopen from the project list and from the address': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p);
    t.eq(await p.textContent('#docname'), 'New project  |  Not saved yet');
    await p.evaluate(() => { commit(() => { P.author = 'saved on server'; }); });
    await saveAs(p, 'Garage subpanel');
    t.eq(await p.evaluate(() => [P.name, host.srv.access, host.srv.rev, location.search.startsWith('?p=')]), ['Garage subpanel', 'owner', 1, true]);
    t.eq(await p.textContent('#docname'), 'Garage subpanel  |  saved on the server');
    // a second save keeps the same project and raises the revision
    await p.evaluate(() => { commit(() => { P.desc = 'second'; }); return save(); });
    await p.waitForFunction(() => host.srv.rev === 2 && !dirty);
    // reload: the address opens the project again
    const id = await p.evaluate(() => host.srv.id);
    await openApp(p, '?p=' + id);
    t.eq(await p.evaluate(() => [P.name, P.desc, filePath, P.author]), ['Garage subpanel', 'second', 'srv:' + id, 'saved on server']);
    // New project, then Open from the list
    await p.evaluate(() => fileNew()); await p.click('#dlgbtns .primary'); await p.waitForFunction(() => !$('#dlg').open && filePath === '');
    t.eq(await p.evaluate(() => [filePath, location.search]), ['', '']);
    await p.evaluate(() => { openFile(); });
    await p.waitForSelector('#pbrows a.pb-open');
    t.eq(await p.$$eval('#pbrows tr[data-id] td:nth-child(3)', els => els.map(e => e.textContent.trim())), ['Owner']);
    await p.fill('#pbfilter', 'nothing like it');
    t.eq(await p.textContent('#pbrows'), 'No project matches the filter.');
    await p.fill('#pbfilter', 'garage');
    await p.click('#pbrows a.pb-open');
    await p.waitForFunction(id => filePath === 'srv:' + id && !$('#dlg').open, id);
    t.eq(await p.evaluate(() => P.desc), 'second');
  },

  'sharing: view only, copies, and the shared list': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p);
    const b = await second(t, 'alex');
    await saveAs(p, 'Kitchen circuits');
    const id = await p.evaluate(() => host.srv.id);
    // share from File > Share project
    await p.evaluate(() => { shareProject(); });
    await p.waitForSelector(`#dlg select[data-user="${b.u.id}"]`);
    await p.selectOption(`#dlg select[data-user="${b.u.id}"]`, 'view');
    await t.confirm();
    await p.waitForFunction(() => /Sharing saved/.test($('#st-msg').textContent));
    // the other user sees it in their list, view only
    await openApp(b.page);
    await b.page.evaluate(() => { openFile(); });
    await b.page.waitForSelector('#pbrows a.pb-open');
    t.eq(await b.page.$$eval('#pbrows tr[data-id] td', els => els.slice(1, 3).map(e => e.textContent.trim())), [await p.textContent('#acct'), 'Can view']);
    t.eq(await b.page.$$eval('#pbrows button', els => els.length), 0, 'no Share or Delete for a project you do not own');
    await b.page.click('#pbrows a.pb-open');
    await b.page.waitForFunction(() => host.srv && host.srv.readOnly);
    t.ok((await b.page.title()).endsWith('(read-only)'), 'title marks read-only');
    // saving offers a copy, which belongs to the viewer
    await b.page.evaluate(() => { commit(() => { P.desc = 'my copy'; }); save(); });
    await pick(b.page, 'Save as a copy');
    await b.page.waitForSelector('#dlg[open] input[name=v]');
    await b.page.fill('#dlg input[name=v]', 'Kitchen circuits (alex)');
    await b.page.click('#dlgbtns .primary');
    await b.page.waitForFunction(id => host.srv && host.srv.id !== id && host.srv.access === 'owner' && !dirty, id);
    const orig = await api(p, 'GET', '/api/projects/' + id);
    t.ok(!/my copy/.test(orig.content), 'the original is unchanged');
    // the owner can delete; the viewer cannot
    t.eq((await api(b.page, 'DELETE', '/api/projects/' + id)).status, 403);
    await b.done();
  },

  'one editor at a time, and conflicts after someone else saves': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p);
    const b = await second(t, 'alex');
    await saveAs(p, 'Shop panel');
    const id = await p.evaluate(() => host.srv.id);
    await api(p, 'PUT', `/api/projects/${id}/shares`, { shares: { [b.u.id]: 'edit' } });
    // the second editor opens it while the owner has it open: read-only
    await openApp(b.page, '?p=' + id);
    await b.page.waitForFunction(() => host.srv && host.srv.lockedBy);
    t.eq(await b.page.evaluate(() => [host.srv.access, host.srv.readOnly]), ['edit', true]);
    t.ok((await b.page.textContent('#docname')).includes('read-only while'), 'shows who is editing');
    // the owner closes it; the second editor gets the lock on the next check
    await p.evaluate(() => fileNew()); await p.click('#dlgbtns .primary');
    await p.waitForTimeout(200);
    await b.page.evaluate(() => host.lock(false));
    t.eq(await b.page.evaluate(() => host.srv.readOnly), false);
    // someone saves a newer revision behind the editor's back (simulated through the API after the lock is released)
    await b.page.evaluate(() => { host.unlock(); host.srv.lockedBy = ''; });
    await b.page.waitForTimeout(100);
    const cur = await api(p, 'GET', '/api/projects/' + id);
    const changed = JSON.parse(cur.content); changed.desc = 'owner edit';
    const r = await api(p, 'PUT', '/api/projects/' + id, { name: 'Shop panel', rev: cur.project.rev, content: JSON.stringify(changed) });
    t.eq(r.rev, 2);
    await b.page.evaluate(() => host.lock(false));
    await b.page.evaluate(() => { commit(() => { P.desc = 'editor edit'; }); save(); });
    await b.page.waitForSelector('#dlg[open] .note');
    t.ok((await b.page.textContent('#dlg .note')).includes('saved this project after you opened it'), 'conflict message names the other person');
    await pick(b.page, 'Replace their changes');
    await b.page.waitForFunction(() => !dirty && host.srv.rev === 3);
    t.eq(JSON.parse((await api(p, 'GET', '/api/projects/' + id)).content).desc, 'editor edit');
    await b.done();
  },

  'preferences per user, libraries shared, autosave restore': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p);
    const b = await second(t, 'alex');
    await p.evaluate(() => { PREFS.gridTest = 'devon'; savePrefs(); PARTS.push({ pn: 'SHARED-1', desc: 'Shared part' }); saveParts(); });
    await p.waitForTimeout(200);
    await openApp(b.page);
    t.eq(await b.page.evaluate(() => [PREFS.gridTest, PARTS.some(x => x.pn === 'SHARED-1')]), [undefined, true]);
    await b.done();
    // unsaved work comes back after the browser is closed
    await saveAs(p, 'Autosaved');
    await p.evaluate(() => { commit(() => { P.desc = 'not saved yet'; }); return host.autosave(JSON.stringify({ path: filePath, srv: host.srv, project: P })); });
    await openApp(p);
    t.eq(await p.evaluate(() => [P.desc, filePath.startsWith('srv:'), dirty, host.srv && host.srv.rev]), ['not saved yet', true, true, 1]);
  },

  'import from this computer and download': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p);
    await p.evaluate(() => { openFile(); });
    await p.waitForSelector('#pbimport');
    const tmp = path.join(os.tmpdir(), 'openschem-import-' + Date.now() + '.osp');
    const proj = await p.evaluate(() => { const o = JSON.parse(projectJSON()); o.name = 'Imported barn'; return JSON.stringify(o); });
    fs.writeFileSync(tmp, proj);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#pbimport')]);
    await chooser.setFiles(tmp);
    await p.waitForFunction(() => host.srv && P.name === 'Imported barn' && !$('#dlg').open);
    fs.unlinkSync(tmp);
    t.eq(await p.evaluate(() => host.srv.access), 'owner');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => downloadProject())]);
    t.eq(dl.suggestedFilename(), 'Imported barn.osp');
    // exports download in the browser
    const [dl2] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => exportBOM())]);
    t.eq(dl2.suggestedFilename(), 'Imported barn BOM.csv');
  },

  'change password': async t => {
    const p = t.page; const u = await signup(p, 'devon'); await openApp(p);
    await p.evaluate(() => changePassword());
    await p.waitForSelector('#dlg input[name=old][type=password]');
    await p.fill('#dlg input[name=old]', 'password123'); await p.fill('#dlg input[name=nw]', 'newpassword1'); await p.fill('#dlg input[name=nw2]', 'newpassword1');
    await t.confirm();
    await p.waitForFunction(() => /Password changed/.test($('#st-msg').textContent));
    const r = await p.request.post(URL + '/api/login', { headers: H, data: { name: u.name, password: 'newpassword1' } });
    t.ok(r.ok(), 'the new password works');
  },

  'trace polling preserves unfinished room and circuit forms on desktop and phone': async t => {
    const p = t.page; await signup(p, 'draft'); await openApp(p); await saveAs(p, 'Trace drafts');
    await p.reload();
    await p.waitForFunction(() => host.srv && traceProjectPoll);
    await p.evaluate(() => traceOpen());
    await p.waitForFunction(() => traceVisible && traceSyncState === 'saved' && !traceSyncBusy);
    for (const width of [1500, 390]) {
      await p.setViewportSize({ width, height: 900 });
      await p.click('#trace-app .trace-room-add summary');
      const name = '#trace-app form[data-trace-form="room"] input[name="name"]';
      await p.fill(name, 'Unfinished kitchen');
      await p.click('#trace-app .trace-sidebar > .trace-add summary');
      await p.fill('#trace-app form[data-trace-form="circuit"] input[name="fn"]', 'DRAFT1');
      await p.focus(name);
      await p.evaluate(() => {
        const input = document.activeElement;
        input.setSelectionRange(3, 8, 'backward');
        window.traceDraftInput = input;
        document.querySelector('#trace-app').scrollTop = 120;
        window.traceDraftScroll = document.querySelector('#trace-app').scrollTop;
      });
      // Exercise the actual 15-second timer, not just a manual redraw.
      const poll = p.waitForResponse(r => r.url().endsWith('/trace') && r.request().method() === 'GET');
      await poll;
      await p.waitForFunction(() => !traceSyncBusy && traceSyncState === 'saved');
      t.eq(await p.inputValue(name), 'Unfinished kitchen');
      t.eq(await p.inputValue('#trace-app form[data-trace-form="circuit"] input[name="fn"]'), 'DRAFT1');
      t.ok(await p.evaluate(() => document.activeElement === window.traceDraftInput), 'focus stays on the same input');
      t.eq(await p.evaluate(() => [document.activeElement.selectionStart, document.activeElement.selectionEnd,
        document.activeElement.selectionDirection]), [3, 8, 'backward']);
      t.ok(await p.$eval('#trace-app .trace-room-add', el => el.open), 'room form stays expanded');
      t.ok(await p.$eval('#trace-app .trace-sidebar > .trace-add', el => el.open), 'circuit form stays expanded');
      t.eq(await p.$eval('#trace-app', el => el.scrollTop), await p.evaluate(() => window.traceDraftScroll));
      await p.click('#trace-app form[data-trace-form="room"] button.primary');
      await p.waitForFunction(() => !traceSyncBusy && traceOps.length === 0);
      t.eq(await p.inputValue(name), '', 'a submitted form resets normally');
      await p.evaluate(() => traceRender());
      // Use a different area so the next viewport submits a distinct room.
      if (width === 1500) await p.evaluate(() => traceEdit('room', Object.keys(P.trace.rooms)[0], { area: 'Desktop' }));
      await p.waitForFunction(() => !traceSyncBusy && traceOps.length === 0);
    }
    t.eq(Object.keys((await api(p, 'GET', `/api/projects/${await p.evaluate(() => host.srv.id)}/trace`)).trace.rooms).length, 2);
    await p.evaluate(() => traceClose());
  },

  'trace sync keeps device drafts and conductor rows through remote changes and errors': async t => {
    const p = t.page, account = await signup(p, 'deviceDraft'); await openApp(p); await saveAs(p, 'Device drafts');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForFunction(() => !traceSyncBusy && traceSyncState === 'saved');
    const circuitId = await p.evaluate(() => {
      const panelId = traceCreatePanel('PNL1'), id = traceId();
      traceCreate('circuit', { id, fn: 'CKT1', panelId, slot: '1', amps: '15', poles: 1 });
      return id;
    });
    await p.waitForFunction(() => !traceSyncBusy && traceOps.length === 0);
    const form = `#trace-app [data-circuit="${circuitId}"] form[data-trace-form="device"][data-id=""]`;
    await p.click(`#trace-app [data-circuit="${circuitId}"] > .trace-add summary`);
    await p.fill(form + ' textarea[name="notes"]', 'Unfinished device notes');
    await p.selectOption(form + ' select[name="type"]', 'switch');
    await p.check(form + ' input[name="verified"]');
    await p.click(form + ' .trace-conductors:not([data-control-connections]) summary');
    await p.click(form + ' [data-trace="add-conductor"]');
    await p.selectOption(form + ' .trace-conductor:last-child [data-role]', 'ground');
    await p.focus(form + ' textarea[name="notes"]');
    const phone = await p.context().newPage();
    try {
      await openApp(phone, `?p=${projectId}&u=${account.id}#trace`);
      await phone.waitForFunction(() => host.srv && !traceSyncBusy && traceSyncState === 'saved');
      const roomId = await phone.evaluate(() => traceCreate('room', { name: 'Phone room', area: 'Main' }));
      await phone.waitForFunction(() => traceOps.length === 0 && !traceSyncBusy);
      await p.evaluate(() => traceSync(true));
      t.ok(await p.evaluate(id => !!P.trace.rooms[id], roomId), 'remote updates still synchronize');
      t.ok((await p.textContent('#trace-app .trace-room-group')).includes('Phone room'), 'remote records appear in the UI');
      await p.route('**/trace', route => route.fulfill({ status: 503, contentType: 'application/json',
        body: JSON.stringify({ error: 'Temporary draft sync failure.' }) }));
      await p.evaluate(() => traceSync(true));
      t.ok((await p.textContent('#trace-app')).includes('Temporary draft sync failure.'), 'sync errors remain visible');
      t.eq(await p.inputValue(form + ' textarea[name="notes"]'), 'Unfinished device notes');
      t.eq(await p.inputValue(form + ' select[name="type"]'), 'switch');
      t.ok(await p.isChecked(form + ' input[name="verified"]'));
      t.eq(await p.locator(form + ' .trace-conductor:not(.trace-control-conductor)').count(), 2);
      t.eq(await p.inputValue(form + ' .trace-conductor:last-child [data-role]'), 'ground');
      t.ok(await p.$eval(form + ' textarea[name="notes"]', el => el === document.activeElement));
      t.ok(await p.$eval(form + ' .trace-conductors:not([data-control-connections])', el => el.open));
      await p.unroute('**/trace');
      await p.click(form + ' .trace-form-actions button.primary');
      await p.waitForFunction(() => !traceSyncBusy && traceOps.length === 0 && Object.keys(P.trace.devices).length === 1);
      const device = Object.values((await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace.devices)[0];
      t.eq(device.details.notes, 'Unfinished device notes');
      t.eq(device.feed.conductors.length, 1, 'only the recorded conductor is submitted');
      t.eq(await p.inputValue(form + ' textarea[name="notes"]'), '', 'saved device draft is cleared');
    } finally { await phone.close(); }
    await p.evaluate(() => traceClose());
  },

  'trace capture syncs while the schematic lock is held and survives a stale project save': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace sync');
    const id = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    const roomId = await p.evaluate(() => traceCreate('room', { name: 'Kitchen', area: 'Main', order: 0 }));
    await p.waitForFunction(roomId => traceOps.length === 0 && P.trace.rooms[roomId] && traceSyncState === 'saved', roomId);
    t.eq((await api(p, 'GET', `/api/projects/${id}/trace`)).trace.rooms[roomId].name, 'Kitchen',
      'trace operations persist independently while the page holds the normal project lock');

    const stale = await p.evaluate(() => {
      const project = JSON.parse(projectJSON());
      project.trace.rooms = {};
      return { rev: host.srv.rev, content: JSON.stringify(project) };
    });
    t.eq((await api(p, 'PUT', `/api/projects/${id}`, stale)).rev, stale.rev + 1);
    const reopened = JSON.parse((await api(p, 'GET', `/api/projects/${id}`)).content);
    t.eq(reopened.trace.rooms[roomId].name, 'Kitchen', 'stale whole-project saves preserve canonical server trace data');
    await p.evaluate(() => traceClose());
  },

  'laptop trace notice preserves unsaved schematic edits and reloads the updated trace': async t => {
    const p = t.page, owner = await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace laptop notice');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    const generated = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT1',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [],
      });
      traceGenerate(circuitId, 'initial');
      return { circuitId, deviceId, itemId: P.trace.generation[circuitId].devices[deviceId] };
    });
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && !traceSyncBusy);
    await p.evaluate(itemId => commit(() => { findItem(itemId).it.x += 8; }), generated.itemId);
    await p.evaluate(() => save());
    await p.waitForFunction(() => !dirty, undefined, { timeout: 20000 });
    const generatedX = await p.evaluate(itemId => findItem(itemId).it.x, generated.itemId);
    const conflictRoomId = await p.evaluate(() =>
      traceCreate('room', { name: 'Shared room', area: 'Main', order: 0 }));
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && !traceSyncBusy);
    await p.evaluate(() => traceClose());
    await p.evaluate(() => { commit(() => { P.desc = 'Unsaved laptop schematic edit'; }); });
    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    await p.evaluate(id => traceEdit('room', id, { name: 'Laptop room edit' }), conflictRoomId);
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 1);

    const ctx = await p.context().browser().newContext();
    const phone = await ctx.newPage();
    const login = await phone.request.post(URL + '/api/login', { headers: H, data: { name: owner.name, password: 'password123' } });
    if (!login.ok()) throw new Error('second session login failed: ' + await login.text());
    await phone.goto(URL + `/?p=${projectId}&u=${owner.id}`);
    await phone.waitForFunction(id => host.srv && host.srv.id === id, projectId);
    await phone.evaluate(() => traceOpen());
    await phone.waitForSelector('#trace-app.trace-open');
    const roomId = await phone.evaluate(({ deviceId, conflictRoomId }) => {
      traceEdit('room', conflictRoomId, { name: 'Phone room edit' });
      const roomId = traceCreate('room', { name: 'Phone room', area: 'Main', order: 1 });
      traceEdit('device', deviceId, { location: 'Kitchen counter' });
      return roomId;
    }, { ...generated, conflictRoomId });
    await phone.waitForFunction(id => traceSyncState === 'saved' && traceOps.length === 0 && P.trace.rooms[id], roomId, { timeout: 20000 });

    await p.context().setOffline(false);
    await p.waitForFunction(() => navigator.onLine);
    await p.evaluate(() => {
      clearInterval(traceProjectPoll);
      traceProjectPoll = setInterval(() => { if (host.srv) traceSync(true); }, 100);
    });
    await p.waitForFunction(() => traceSyncState === 'conflict' && traceConflicts.length === 1,
      undefined, { timeout: 10000 }).catch(async error => {
        const state = await p.evaluate(() => ({
          sync: traceSyncState, busy: traceSyncBusy, ops: traceOps.length, conflicts: traceConflicts,
          revision: P.trace.revision, remoteRevision: traceRemoteState && traceRemoteState.revision,
          message: traceSyncMessage, notice: !!document.querySelector('#trace-update-notice'),
          room: Object.values(P.trace.rooms).map(room => [room.name, room.area]),
        }));
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    await p.waitForSelector('#trace-update-notice', { timeout: 10000 });
    t.ok((await p.textContent('#trace-update-notice')).includes('Your schematic edits have not been reloaded'));
    t.eq(await p.evaluate(() => [P.desc, dirty]), ['Unsaved laptop schematic edit', true],
      'remote trace notification must not replace unsaved schematic work');
    await p.click('#trace-update-notice [data-trace-notice="review"]');
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(id => P.trace.rooms[id] && traceSyncState === 'conflict', conflictRoomId);
    const conflictText = await p.textContent('#trace-app .trace-conflicts');
    t.ok(conflictText.includes('Laptop room edit') && conflictText.includes('Phone room edit'),
      'the reconnecting laptop sees both same-field values while keeping its schematic edits');
    await p.click('#trace-app .trace-conflicts [data-trace="resolve-local"]');
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && traceConflicts.length === 0,
      undefined, { timeout: 20000 });
    t.eq(await p.evaluate(() => P.desc), 'Unsaved laptop schematic edit');
    t.eq(await p.evaluate(itemId => findItem(itemId).it.x, generated.itemId), generatedX,
      'remote trace synchronization must not overwrite manually edited generated geometry');
    t.ok(await p.evaluate(id => traceGenerationIsStale(id), generated.circuitId),
      'manual geometry and changed observations remain visibly divergent after sync');
    await p.evaluate(() => save());
    await p.waitForFunction(() => !dirty, undefined, { timeout: 20000 });
    const saved = JSON.parse((await api(p, 'GET', `/api/projects/${projectId}`)).content);
    t.eq(saved.desc, 'Unsaved laptop schematic edit');
    t.eq(saved.trace.rooms[roomId].name, 'Phone room',
      'saving the older schematic snapshot must retain the canonical phone trace update');
    t.eq(saved.trace.rooms[conflictRoomId].name, 'Laptop room edit',
      'the local same-field value is only applied after the explicit conflict choice');
    await phone.evaluate(() => traceClose());
    await ctx.close();
    await p.evaluate(() => traceClose());
  },

  'offline trace operations persist locally and sync once after reconnection': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Offline trace');
    const id = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.reload();
    await p.waitForFunction(id => host.srv && host.srv.id === id, id);
    await p.waitForFunction(() => location.hash === '#trace' && traceVisible);
    await p.evaluate(() => traceProjectReady);
    await p.waitForFunction(() => host.srv && host.srv.access === 'owner' && !host.srv.readOnly &&
      traceSyncState === 'saved' && !traceSyncBusy);
    const sw = await p.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { controlled: !!navigator.serviceWorker.controller, state: registration && registration.active && registration.active.state };
    });
    t.ok(sw.controlled, `service worker should control the refreshed app: ${JSON.stringify(sw)}`);
    const deviceId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT1',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [],
      });
      return deviceId;
    });
    await p.waitForFunction(deviceId => traceOps.length === 0 && P.trace.devices[deviceId] &&
      traceSyncState === 'saved' && !traceSyncBusy, deviceId, { timeout: 8000 })
      .catch(async error => {
        const state = await p.evaluate(id => ({ sync: traceSyncState, ops: traceOps.length, message: traceSyncMessage,
          pending: traceOps.map(op => [op.kind, op.recordType, op.recordId]),
          device: P.trace.devices[id], panelCount: Object.keys(P.trace.panels).length,
          circuitCount: Object.keys(P.trace.circuits).length, deviceIds: Object.keys(P.trace.devices) }), deviceId);
        state.server = (await api(p, 'GET', `/api/projects/${id}/trace`)).trace;
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    const revision = (await api(p, 'GET', `/api/projects/${id}/trace`)).trace.revision;

    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    const roomId = await p.evaluate(() => traceCreate('room', { name: 'Offline room', area: 'Main', order: 0 }));
    const photoAssetId = await p.evaluate(deviceId => {
      const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext('2d'); context.fillStyle = '#222'; context.fillRect(0, 0, 2, 2);
      const asset = 'trace-photo-offlinequeue12345678';
      const image = canvas.toDataURL('image/jpeg', 0.9);
      const photo = { id: traceId(), asset, name: 'offline.jpg', size: Math.floor((image.length - image.indexOf(',') - 1) * 0.75) };
      traceEdit('device', deviceId, { photos: [photo] }, { [asset]: image });
      return asset;
    }, deviceId);
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 2, undefined, { timeout: 20000 })
      .catch(async error => {
        const state = await p.evaluate(() => ({ sync: traceSyncState, ops: traceOps.length, message: traceSyncMessage }));
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    t.eq(await p.evaluate(async () => (await traceDbGet('queues', traceScopeKey())).ops.length), 2,
      'offline edits and photo attachment are durably queued before retry');

    await p.reload();
    await p.waitForFunction(({ roomId, deviceId }) => typeof P !== 'undefined' && P && P.trace &&
      P.trace.rooms[roomId] && P.trace.devices[deviceId] && traceOps.length === 2, { roomId, deviceId }, { timeout: 20000 })
      .catch(async error => {
        const state = await p.evaluate(({ roomId, deviceId }) => ({ sync: traceSyncState, ops: traceOps.length,
          room: P.trace.rooms[roomId], device: P.trace.devices[deviceId], message: traceSyncMessage }), { roomId, deviceId });
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    t.eq(await p.evaluate(() => host.srv.id), id, 'offline refresh reopens the cached project');
    const offlinePhoto = await p.evaluate(({ deviceId, photoAssetId }) => ({
      photo: P.trace.devices[deviceId].photos[0].asset,
      asset: P.assets[photoAssetId],
      status: tracePhotoStatus(P.trace.devices[deviceId].photos[0]),
    }), { deviceId, photoAssetId });
    t.eq(offlinePhoto.photo, photoAssetId);
    t.ok(offlinePhoto.asset.startsWith('data:image/jpeg;base64,'), 'photo data survives offline refresh');
    t.eq(offlinePhoto.status, 'pending', 'photo remains pending until server confirmation');

    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 })
      .catch(async error => {
        const state = await p.evaluate(() => ({ sync: traceSyncState, ops: traceOps.map(op => ({
          id: op.id, kind: op.kind, type: op.recordType, recordId: op.recordId,
          fields: op.fields, attachments: Object.keys(op.attachments || {}),
        })), conflicts: traceConflicts, message: traceSyncMessage }));
        const server = await api(p, 'GET', `/api/projects/${id}/trace`);
        throw new Error(`${error.message}; state=${JSON.stringify(state)}; server=${JSON.stringify(server)}`);
      });
    const response = await api(p, 'GET', `/api/projects/${id}/trace`), synced = response.trace;
    t.eq(synced.rooms[roomId].name, 'Offline room');
    t.eq(synced.devices[deviceId].photos[0].asset, photoAssetId);
    t.ok(response.assets[photoAssetId], 'server acknowledges the uploaded photo');
    t.eq(synced.revision, revision + 2, 'reconnection applies both queued operations exactly once');
    await p.evaluate(() => traceClose());
  },

  'offline trace queues stay isolated by project when switching between cached projects': async t => {
    const p = t.page, account = await signup(p, 'scope'); await openApp(p);
    await saveAs(p, 'Trace project A');
    const projectA = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    await p.evaluate(() => traceClose());

    await p.evaluate(() => fileNew());
    await p.waitForSelector('#dlg[open] input[name="name"]');
    await p.fill('#dlg input[name="name"]', 'Trace project B');
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(() => P.name === 'Trace project B' && !host.srv);
    await saveAs(p, 'Trace project B');
    const projectB = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.evaluate(() => traceClose());

    await p.goto(URL + `/?p=${projectA}&u=${account.id}#trace`);
    await p.waitForFunction(id => host.srv && host.srv.id === id, projectA);
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    const pendingRoom = await p.evaluate(() =>
      traceCreate('room', { name: 'Project A pending room', area: 'Offline', order: 0 }));
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 1, undefined, { timeout: 10000 });

    await p.goto(URL + `/?p=${projectB}&u=${account.id}#trace`);
    await p.waitForFunction(id => host.srv && host.srv.id === id && traceOps.length === 0, projectB, { timeout: 15000 });
    await p.waitForSelector('#trace-app.trace-open');
    const isolated = await p.evaluate(id => ({
      roomVisible: !!P.trace.rooms[id],
      queueKey: traceScopeKey(),
      queue: traceOps.length,
      offline: !navigator.onLine,
    }), pendingRoom);
    t.eq(isolated, { roomVisible: false, queueKey: `${account.id}:${projectB}`, queue: 0, offline: true },
      'another cached project does not load or display the pending trace operation');

    await p.goto(URL + `/?p=${projectA}&u=${account.id}#trace`);
    await p.waitForFunction(({ projectA, pendingRoom }) => host.srv && host.srv.id === projectA &&
      P.trace.rooms[pendingRoom] && traceOps.length === 1, { projectA, pendingRoom }, { timeout: 15000 });
    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    const savedA = (await api(p, 'GET', `/api/projects/${projectA}/trace`)).trace;
    const savedB = (await api(p, 'GET', `/api/projects/${projectB}/trace`)).trace;
    t.eq(savedA.rooms[pendingRoom].name, 'Project A pending room');
    t.eq(Object.values(savedB.rooms).some(room => room.name === 'Project A pending room'), false,
      'the pending record syncs only to its original project');
    await p.evaluate(() => traceClose());
  },

  'account switching isolates pending trace queues without discarding the original account work': async t => {
    const p = t.page, owner = await signup(p, 'queueowner'); await openApp(p);
    await saveAs(p, 'Account-scoped trace queue');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    const viewer = await second(t, 'queueviewer');
    await api(p, 'PUT', `/api/projects/${projectId}/shares`, { shares: { [viewer.u.id]: 'view' } });

    const endpoint = `**/api/projects/${projectId}/trace/ops`;
    const failPost = async route => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary trace failure.' }) });
      } else await route.continue();
    };
    await p.route(endpoint, failPost);
    const pendingRoom = await p.evaluate(() =>
      traceCreate('room', { name: 'Owner-only pending room', area: 'Offline', order: 0 }));
    await p.waitForFunction(() => traceSyncState === 'error' && traceOps.length === 1, undefined, { timeout: 10000 });

    await p.evaluate(() => signOut());
    await p.waitForURL(URL + '/login');
    const viewerLogin = await p.request.post(URL + '/api/login', {
      headers: H, data: { name: viewer.u.name, password: 'password123' },
    });
    if (!viewerLogin.ok()) throw new Error('viewer session login failed: ' + await viewerLogin.text());
    await p.goto(URL + `/?p=${projectId}&u=${viewer.u.id}#trace`);
    await p.waitForFunction(({ projectId, userId }) => host.srv && host.srv.id === projectId &&
      host.user.id === userId && host.srv.access === 'view' && traceOps.length === 0,
    { projectId, userId: viewer.u.id }, { timeout: 15000 });
    await p.waitForSelector('#trace-app.trace-open');
    const viewerState = await p.evaluate(async ({ ownerId, viewerId, projectId, pendingRoom }) => ({
      roomVisible: !!P.trace.rooms[pendingRoom],
      queue: traceOps.length,
      ownerQueue: (await traceDbGet('queues', `${ownerId}:${projectId}`)).ops.length,
      viewerQueue: await traceDbGet('queues', `${viewerId}:${projectId}`),
    }), { ownerId: owner.id, viewerId: viewer.u.id, projectId, pendingRoom });
    t.eq(viewerState, { roomVisible: false, queue: 0, ownerQueue: 1, viewerQueue: null },
      'the viewer cannot see or load the owner account’s pending trace edit');

    await p.evaluate(() => signOut());
    await p.waitForURL(URL + '/login');
    const ownerLogin = await p.request.post(URL + '/api/login', {
      headers: H, data: { name: owner.name, password: 'password123' },
    });
    if (!ownerLogin.ok()) throw new Error('owner session login failed: ' + await ownerLogin.text());
    await p.goto(URL + `/?p=${projectId}&u=${owner.id}#trace`);
    await p.waitForFunction(({ projectId, ownerId, pendingRoom }) => host.srv && host.srv.id === projectId &&
      host.user.id === ownerId && P.trace.rooms[pendingRoom] && traceOps.length === 1,
    { projectId, ownerId: owner.id, pendingRoom }, { timeout: 15000 });
    await p.unroute(endpoint, failPost);
    await p.evaluate(() => traceSync(true));
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(saved.rooms[pendingRoom].name, 'Owner-only pending room',
      'the original account can restore and synchronize its queued work');
    await viewer.done();
    await p.evaluate(() => traceClose());
  },

  'offline trace queue and photos survive a browser process restart': async t => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openschem-trace-restart-'));
    let context;
    try {
      context = await chromium.launchPersistentContext(profile, {
        headless: true, viewport: { width: 1200, height: 800 }, acceptDownloads: true,
      });
      let p = context.pages()[0] || await context.newPage();
      const account = await signup(p, 'restart');
      await openApp(p);
      await saveAs(p, 'Trace process restart');
      const projectId = await p.evaluate(() => host.srv.id);
      await p.evaluate(() => traceOpen());
      await p.waitForSelector('#trace-app.trace-open');
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.reload();
      await p.waitForFunction(id => host.srv && host.srv.id === id, projectId);
      await p.waitForFunction(() => traceVisible && traceSyncState === 'saved' && !traceSyncBusy);
      await p.evaluate(() => traceProjectReady);
      const deviceId = await p.evaluate(() => {
        const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
        traceCreate('circuit', {
          id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-RESTART',
          panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
        });
        traceCreate('device', {
          id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
          type: 'receptacle', tag: 'OUT1', order: 0,
          feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
          verified: false, details: {}, control: {}, photos: [],
        });
        return deviceId;
      });
      await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
      const revision = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace.revision;

      await context.setOffline(true);
      await p.waitForFunction(() => !navigator.onLine);
      const roomId = await p.evaluate(() => traceCreate('room', { name: 'Restart room', area: 'Main', order: 0 }));
      const asset = await p.evaluate(id => {
        const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
        const context = canvas.getContext('2d'); context.fillStyle = '#467'; context.fillRect(0, 0, 2, 2);
        const asset = 'trace-photo-processrestart123';
        const image = canvas.toDataURL('image/jpeg');
        const photo = { id: traceId(), asset, name: 'restart.jpg', size: Math.floor((image.length - image.indexOf(',') - 1) * 0.75) };
        traceEdit('device', id, { photos: [photo] }, { [asset]: image });
        return asset;
      }, deviceId);
      await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 2, undefined, { timeout: 20000 });
      await p.waitForFunction(async () => (await traceDbGet('queues', traceScopeKey())).ops.length === 2);
      await context.close();
      context = null;

      context = await chromium.launchPersistentContext(profile, {
        headless: true, viewport: { width: 1200, height: 800 }, acceptDownloads: true,
      });
      await context.setOffline(true);
      p = context.pages()[0] || await context.newPage();
      await p.goto(URL + `/?p=${projectId}&u=${account.id}#trace`);
      await p.waitForFunction(id => host.srv && host.srv.id === id && traceVisible, projectId, { timeout: 20000 });
      await p.waitForFunction(({ roomId, deviceId }) => P.trace.rooms[roomId] && P.trace.devices[deviceId] &&
        traceOps.length === 2 && traceSyncState === 'offline', { roomId, deviceId }, { timeout: 20000 });
      const restored = await p.evaluate(({ deviceId, asset }) => ({
        photo: P.trace.devices[deviceId].photos[0].asset,
        data: P.assets[asset],
        status: tracePhotoStatus(P.trace.devices[deviceId].photos[0]),
      }), { deviceId, asset });
      t.eq(restored.photo, asset);
      t.ok(restored.data.startsWith('data:image/jpeg;base64,'), 'photo bytes persist in IndexedDB across process restart');
      t.eq(restored.status, 'pending');
      await context.setOffline(false);
      await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
      const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
      t.eq(saved.rooms[roomId].name, 'Restart room');
      t.eq(saved.devices[deviceId].photos[0].asset, asset);
      t.eq(saved.revision, revision + 2, 'restart recovery applies each queued operation once');
    } finally {
      if (context) await context.close();
      fs.rmSync(profile, { recursive: true, force: true });
    }
  },

  'failed trace synchronization retains the queue and manual retry saves it once': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace retry');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    const deviceId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-RETRY',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [],
      });
      return deviceId;
    });
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && !traceSyncBusy, undefined, { timeout: 20000 });
    const revision = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace.revision;
    const endpoint = `**/api/projects/${projectId}/trace/ops`;
    const failPost = async route => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary trace failure.' }) });
      } else {
        await route.continue();
      }
    };
    await p.route(endpoint, failPost);
    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    const roomId = await p.evaluate(() => traceCreate('room', { name: 'Retry room', area: 'Main', order: 0 }));
    const photoAssetId = await p.evaluate(id => {
      const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext('2d'); context.fillStyle = '#222'; context.fillRect(0, 0, 2, 2);
      const asset = 'trace-photo-retry123456789';
      const image = canvas.toDataURL('image/jpeg', 0.9);
      const photo = { id: traceId(), asset, name: 'retry.jpg', size: Math.floor((image.length - image.indexOf(',') - 1) * 0.75) };
      traceEdit('device', id, { photos: [photo] }, { [asset]: image });
      return asset;
    }, deviceId);
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 2, undefined, { timeout: 20000 });
    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'error' && traceOps.length === 2, undefined, { timeout: 20000 });
    t.ok((await p.textContent('#trace-app')).includes('Temporary trace failure.'));
    const pending = await p.evaluate(async id => ({
      ops: (await traceDbGet('queues', traceScopeKey())).ops,
      photo: P.trace.devices[id].photos[0],
      status: tracePhotoStatus(P.trace.devices[id].photos[0]),
    }), deviceId);
    t.eq(pending.ops.length, 2,
      'failed upload remains in durable local storage');
    t.eq(pending.photo.asset, photoAssetId);
    t.eq(pending.status, 'pending', 'failed photo remains pending until server confirmation');
    const unsaved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(unsaved.rooms[roomId], undefined,
      'failed upload was not marked as saved on the server');
    t.eq(unsaved.devices[deviceId].photos, []);

    await p.unroute(endpoint, failPost);
    await p.click('#trace-app [data-trace="sync"]');
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(saved.rooms[roomId].name, 'Retry room');
    t.eq(saved.devices[deviceId].photos[0].asset, photoAssetId);
    t.eq((await api(p, 'GET', `/api/projects/${projectId}/trace`)).assets[photoAssetId] !== undefined, true,
      'photo upload is acknowledged after retry');
    t.eq(saved.revision, revision + 2, 'manual retry applies both operations exactly once');

    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    await p.evaluate(({ id, asset }) => {
      const photo = P.trace.devices[id].photos[0];
      traceEdit('device', id, { photos: [] }, {}, [asset]);
      return photo.id;
    }, { id: deviceId, asset: photoAssetId });
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 1, undefined, { timeout: 20000 });
    await p.route(endpoint, failPost);
    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'error' && traceOps.length === 1, undefined, { timeout: 20000 });
    t.eq((await api(p, 'GET', `/api/projects/${projectId}/trace`)).assets[photoAssetId] !== undefined, true,
      'failed removal keeps the server photo until the operation is acknowledged');
    const queuedRemoval = await p.evaluate(async () => (await traceDbGet('queues', traceScopeKey())).ops[0]);
    t.eq(queuedRemoval.removeAttachments, [photoAssetId], 'photo deletion stays queued after a failed request');
    await p.unroute(endpoint, failPost);
    await p.click('#trace-app [data-trace="sync"]');
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    const removed = await api(p, 'GET', `/api/projects/${projectId}/trace`);
    t.eq(removed.trace.devices[deviceId].photos, []);
    t.eq(removed.assets[photoAssetId], undefined, 'acknowledged photo removal deletes its stored asset');
    await p.evaluate(() => traceClose());
  },

  'offline storage quota failures keep edits visible and recover on retry': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace storage quota');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    const roomId = await p.evaluate(() => {
      window.__traceDbPutOriginal = traceDbPut;
      traceDbPut = async () => { throw new DOMException('Storage quota exceeded', 'QuotaExceededError'); };
      return traceCreate('room', { name: 'Quota recovery', area: 'Main', order: 0 });
    });
    await p.waitForFunction(() => traceSyncState === 'error' && traceOps.length === 1);
    const failed = await p.evaluate(async id => ({
      message: traceSyncMessage,
      room: P.trace.rooms[id],
      queue: await traceDbGet('queues', traceScopeKey()),
    }), roomId);
    t.ok(failed.message.includes('Storage quota exceeded'), 'storage failure is surfaced to the user');
    t.eq(failed.room.name, 'Quota recovery', 'the optimistic trace record remains visible');
    t.eq(failed.queue, null, 'the test confirms the IndexedDB write failed');

    await p.evaluate(async () => {
      traceDbPut = window.__traceDbPutOriginal;
      delete window.__traceDbPutOriginal;
      await traceSaveQueue();
    });
    t.eq(await p.evaluate(async () => (await traceDbGet('queues', traceScopeKey())).ops.length), 1,
      'retry durably stores the operation before network synchronization');
    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    t.eq((await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace.rooms[roomId].name, 'Quota recovery');
    await p.evaluate(() => traceClose());
  },

  'shared viewers can inspect trace photos but cannot change trace data': async t => {
    const p = t.page, owner = await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace photo sharing');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    const deviceId = await p.evaluate(() => {
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-PHOTO',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [],
      });
      return deviceId;
    });
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });
    const asset = await p.evaluate(id => {
      const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext('2d'); context.fillStyle = '#467'; context.fillRect(0, 0, 2, 2);
      const asset = 'trace-photo-sharedviewer1234';
      const image = canvas.toDataURL('image/jpeg');
      const photo = { id: traceId(), asset, name: 'shared.jpg', size: Math.floor((image.length - image.indexOf(',') - 1) * 0.75) };
      traceEdit('device', id, { photos: [photo] }, { [asset]: image });
      return asset;
    }, deviceId);
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0, undefined, { timeout: 20000 });

    const viewer = await second(t, 'alex');
    await api(p, 'PUT', `/api/projects/${projectId}/shares`, { shares: { [viewer.u.id]: 'view' } });
    await openApp(viewer.page, `?p=${projectId}`);
    const shared = await api(viewer.page, 'GET', `/api/projects/${projectId}/trace`);
    t.ok(shared.assets[asset], 'a project viewer receives referenced photo content');
    const forbidden = await api(viewer.page, 'POST', `/api/projects/${projectId}/trace/ops`, {
      operations: [{ id: 'viewer-photo-write-123', kind: 'create', recordType: 'room', recordId: 'nope', fields: { name: { value: 'Denied' } } }],
    });
    t.eq(forbidden.status, 403, 'shared viewers cannot add or modify trace records');
    await viewer.done();
    await p.evaluate(() => traceClose());
  },

  'clearing pending trace cache warns, discards local records and keeps the project usable': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace cache discard');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    await p.evaluate(() => { commit(() => { P.desc = 'Unsaved schematic remains'; }); });
    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-CACHE',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {},
      });
      return {
        panelId, circuitId, deviceId,
        nativeIds: [P.trace.panels[panelId].nativeId, P.trace.circuits[circuitId].breakerId, P.trace.devices[deviceId].nativeId],
      };
    });
    await p.waitForFunction(() => traceSyncState === 'offline' && traceOps.length === 3);
    await p.waitForFunction(async () => (await traceDbGet('queues', traceScopeKey())).ops.length === 3);
    const cancelled = await p.evaluate(async () => {
      const original = window.confirm; let prompt = '';
      window.confirm = message => { prompt = message; return false; };
      try {
        await traceClearCache();
        const queue = await traceDbGet('queues', traceScopeKey());
        return { prompt, count: queue && queue.ops.length, visibleOps: traceOps.length };
      } finally { window.confirm = original; }
    });
    t.ok(cancelled.prompt.includes('Discard 3 unsynced trace operation(s)'));
    t.eq([cancelled.count, cancelled.visibleOps], [3, 3], 'declining the warning preserves the durable queue');

    const cleared = await p.evaluate(async () => {
      const original = window.confirm;
      window.confirm = () => true;
      try {
        await traceClearCache();
        const queue = await traceDbGet('queues', traceScopeKey());
        return {
          queue,
          ops: traceOps.length,
          panels: Object.keys(P.trace.panels),
          circuits: Object.keys(P.trace.circuits),
          devices: Object.keys(P.trace.devices),
          poolIds: P.pool.map(item => item.id),
          desc: P.desc,
          state: traceSyncState,
        };
      } finally { window.confirm = original; }
    });
    t.eq(cleared.queue, null);
    t.eq(cleared.ops, 0);
    t.eq([cleared.panels, cleared.circuits, cleared.devices], [[], [], []],
      'discard restores the last server trace rather than leaving local-only records visible');
    t.ok(ids.nativeIds.every(id => !cleared.poolIds.includes(id)), 'discard removes only unplaced local trace stubs');
    t.eq(cleared.desc, 'Unsaved schematic remains', 'clearing trace cache preserves unrelated schematic edits');
    t.eq(cleared.state, 'saved');

    await p.context().setOffline(false);
    await p.evaluate(() => traceSync(true));
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq([Object.keys(saved.panels), Object.keys(saved.circuits), Object.keys(saved.devices)], [[], [], []],
      'discarded native stubs are not reimported into server trace data');
    await p.evaluate(() => traceClose());
  },

  'expired trace session keeps queued edits through reauthentication': async t => {
    const p = t.page; const owner = await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace reauthentication');
    const projectId = await p.evaluate(() => host.srv.id);
    const ctx = await p.context().browser().newContext({ viewport: { width: 390, height: 844 } });
    const phone = await ctx.newPage();
    const login = await phone.request.post(URL + '/api/login', { headers: H, data: { name: owner.name, password: 'password123' } });
    if (!login.ok()) throw new Error('second session login failed: ' + await login.text());
    await phone.goto(URL + '/?p=' + encodeURIComponent(projectId));
    await phone.waitForFunction(id => host.srv && host.srv.id === id, projectId);
    await phone.evaluate(() => traceOpen());
    await phone.waitForSelector('#trace-app.trace-open');
    await phone.waitForFunction(() => traceSyncState === 'saved' && !traceSyncBusy);
    const returnExpected = await phone.evaluate(() => location.pathname + location.search + location.hash);

    await ctx.setOffline(true);
    await phone.waitForFunction(() => !navigator.onLine);
    const roomId = await phone.evaluate(() => traceCreate('room', { name: 'Pending after expiry', area: 'Main', order: 0 }));
    await phone.waitForFunction(() => traceOps.length === 1 && traceSyncState === 'offline');
    const changed = await api(p, 'POST', '/api/password', { old: 'password123', new: 'newpassword1' });
    t.eq(changed.status, undefined, 'password change revokes the second session');
    await ctx.setOffline(false);
    await phone.waitForURL(url => url.pathname === '/login' && url.searchParams.has('return'), { timeout: 20000 });
    t.eq(new globalThis.URL(phone.url()).searchParams.get('return'), returnExpected,
      'expired session retains the open project and trace route for reauthentication');
    await phone.fill('#name', owner.name);
    await phone.fill('#pw', 'newpassword1');
    await phone.click('#go');
    await phone.waitForURL(URL + returnExpected);
    await phone.waitForFunction(({ projectId, roomId }) => host.srv && host.srv.id === projectId &&
      P.trace.rooms[roomId] && traceSyncState === 'saved' && traceOps.length === 0,
    { projectId, roomId }, { timeout: 20000 });
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(saved.rooms[roomId].name, 'Pending after expiry');
    await phone.evaluate(() => traceClose());
    await ctx.close();
  },

  'same-field trace conflicts retain both values until an explicit resolution': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace conflict');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    const roomId = await p.evaluate(() => traceCreate('room', { name: 'Kitchen', area: 'Main', order: 0 }));
    const independentRoomId = await p.evaluate(() => traceCreate('room', { name: 'Bath', area: 'Upstairs', order: 1 }));
    await p.waitForFunction(() => traceOps.length === 0 && traceSyncState === 'saved');
    const remoteOp = await p.evaluate(id => {
      const fieldRevision = Number(P.trace.fieldRevisions.room[id].name) || 0;
      const recordRevision = Number(P.trace.recordRevisions.room[id].revision) || 0;
      const op = {
        id: traceId(), baseRevision: P.trace.revision, baseRecordRevision: recordRevision,
        kind: 'update', recordType: 'room', recordId: id,
        fields: { name: { base: 'Kitchen', baseFieldRevision: fieldRevision, value: 'Remote room' } },
      };
      return { revision: P.trace.revision, op };
    }, roomId);

    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    await p.evaluate(id => traceEdit('room', id, { name: 'Local room' }), roomId);
    await p.evaluate(id => traceEdit('room', id, { name: 'Local bath' }), independentRoomId);
    await p.waitForFunction(() => traceOps.length === 2 && traceSyncState === 'offline');
    const remote = await api(p, 'POST', `/api/projects/${projectId}/trace/ops`, { operations: [remoteOp.op] });
    t.ok(remote.results[0].accepted, 'the concurrent remote edit commits first');

    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'conflict' && traceConflicts.length === 1 && traceOps.length === 1,
      undefined, { timeout: 20000 })
      .catch(async error => {
        const state = await p.evaluate(() => ({ sync: traceSyncState, ops: traceOps.length, conflicts: traceConflicts.length,
          name: P.trace.rooms[Object.keys(P.trace.rooms)[0]] && P.trace.rooms[Object.keys(P.trace.rooms)[0]].name }));
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    const partial = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(partial.rooms[independentRoomId].name, 'Local bath',
    'an independent edit in a partially conflicting batch is accepted');
    t.eq(await p.evaluate(() => traceOps.length), 1,
    'the client retains only the conflicting operation after acknowledging accepted work');
    const conflictText = await p.textContent('.trace-conflicts');
    t.ok(conflictText.includes('Remote room') && conflictText.includes('Local room'),
      'the conflict panel presents both values');
    t.eq(await p.evaluate(id => [P.trace.rooms[id].name, traceRemoteState.rooms[id].name], roomId),
      ['Local room', 'Remote room'], 'replaying local edits must not mutate the canonical remote snapshot');
    await p.click('.trace-conflicts [data-trace="resolve-local"]');
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && traceConflicts.length === 0, undefined, { timeout: 20000 })
      .catch(async error => {
        const state = await p.evaluate(() => ({ sync: traceSyncState, ops: traceOps.length, conflicts: traceConflicts.length,
          message: traceSyncMessage, name: P.trace.rooms[Object.keys(P.trace.rooms)[0]] && P.trace.rooms[Object.keys(P.trace.rooms)[0]].name,
          conflict: traceConflicts[0] && traceConflicts[0].details,
          operation: traceConflicts[0] && traceConflicts[0].operation,
          revisions: traceRemoteState && traceRemoteState.fieldRevisions }));
        throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
      });
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(saved.rooms[roomId].name, 'Local room', 'the selected local value is resubmitted against the latest revision');
    t.eq(saved.rooms[independentRoomId].name, 'Local bath');
    t.eq(saved.revision, remote.trace.revision + 2,
      'the independent batch edit and explicitly resolved conflict are each applied once');
    await p.evaluate(() => traceClose());
  },

  'delete-edit trace conflicts preserve the local edit when explicitly restored': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Trace delete edit');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    const roomId = await p.evaluate(() => traceCreate('room', { name: 'Kitchen', area: 'Main', order: 0 }));
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0);
    const revision = await p.evaluate(() => P.trace.revision);
    const deletion = await p.evaluate(id => ({
      id: traceId(), baseRevision: P.trace.revision,
      baseRecordRevision: Number(P.trace.recordRevisions.room[id].revision),
      kind: 'delete', recordType: 'room', recordId: id, fields: {},
    }), roomId);

    await p.context().setOffline(true);
    await p.waitForFunction(() => !navigator.onLine);
    await p.evaluate(id => traceEdit('room', id, { name: 'Local kitchen' }), roomId);
    await p.waitForFunction(() => traceOps.length === 1 && traceSyncState === 'offline');
    const remote = await api(p, 'POST', `/api/projects/${projectId}/trace/ops`, { operations: [deletion] });
    t.ok(remote.results[0].accepted, 'the remote delete commits first');

    await p.context().setOffline(false);
    await p.waitForFunction(() => traceSyncState === 'conflict' && traceConflicts.length === 1, undefined, { timeout: 20000 });
    const text = await p.textContent('.trace-conflicts');
    t.ok(text.includes('"deleted":true') && text.includes('Local kitchen'),
      'the conflict shows the remote deletion and the local field value');
    await p.click('.trace-conflicts [data-trace="resolve-local"]');
    await p.waitForFunction(() => traceSyncState === 'saved' && traceOps.length === 0 && traceConflicts.length === 0, undefined, { timeout: 20000 });
    const saved = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(saved.rooms[roomId].name, 'Local kitchen', 'explicit keep-local restores the stable record and its edit');
    t.eq(saved.rooms[roomId].deleted, false);
    t.eq(saved.revision, remote.trace.revision + 1, 'restore is an acknowledged operation');
    t.ok(saved.revision > revision);
    await p.evaluate(() => traceClose());
  },

  'undoing generated pages also reverts the server generation record': async t => {
    const p = t.page; await signup(p, 'devon'); await openApp(p); await saveAs(p, 'Generation undo');
    const projectId = await p.evaluate(() => host.srv.id);
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    const circuitId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const id = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id, breakerId: traceNewNativeId('breaker', id), fn: 'CKT1', panelId, slot: '1',
        amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId: id,
        type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {},
      });
      return id;
    });
    await p.waitForFunction(() => traceOps.length === 0 && traceSyncState === 'saved');
    await p.evaluate(id => traceGenerate(id, 'initial'), circuitId);
    await p.waitForFunction(id => traceOps.length === 0 && P.trace.generation[id], circuitId);
    t.ok((await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace.generation[circuitId],
      'generation metadata is synchronized');

    await p.evaluate(() => undo());
    await p.waitForFunction(() => traceOps.length === 0 && traceSyncState === 'saved');
    const afterUndo = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.eq(Object.prototype.hasOwnProperty.call(afterUndo.generation, circuitId), false,
      'undo removes the generated metadata from the canonical server state');
    await p.evaluate(() => redo());
    await p.waitForFunction(id => traceOps.length === 0 && traceSyncState === 'saved' && P.trace.generation[id], circuitId);
    const afterRedo = (await api(p, 'GET', `/api/projects/${projectId}/trace`)).trace;
    t.ok(afterRedo.generation[circuitId], 'redo restores the generated metadata on the server');
    await p.evaluate(() => traceClose());
  },
};
