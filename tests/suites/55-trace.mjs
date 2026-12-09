export const tests = {
  'trace route remains open after setting its bookmark hash': async t => {
    const p = t.page;
    await t.open();
    await p.evaluate(() => traceOpen());
    await p.waitForFunction(() => location.hash === '#trace' && traceVisible &&
      document.querySelector('#trace-app').classList.contains('trace-open'));
    await p.evaluate(() => traceClose());
    await p.waitForFunction(() => !traceVisible && !document.querySelector('#trace-app').classList.contains('trace-open'));
  },

  'blank-project capture creates rooms, a panel circuit and unknown devices through the forms': async t => {
    const p = t.page;
    await t.open();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');
    await p.click('#trace-app .trace-room-add summary');
    await p.fill('#trace-app form[data-trace-form="room"] input[name="name"]', 'Kitchen');
    await p.fill('#trace-app form[data-trace-form="room"] input[name="area"]', 'Main');
    await p.click('#trace-app form[data-trace-form="room"] button.primary');
    await p.waitForFunction(() => Object.values(P.trace.rooms).some(room => room.name === 'Kitchen'));
    const roomId = await p.evaluate(() => Object.values(P.trace.rooms).find(room => room.name === 'Kitchen').id);
    await p.click('#trace-app .trace-room-add summary');
    await p.fill('#trace-app form[data-trace-form="room"] input[name="name"]', 'Kitchen');
    await p.fill('#trace-app form[data-trace-form="room"] input[name="area"]', 'Upstairs');
    await p.click('#trace-app form[data-trace-form="room"] button.primary');
    await p.waitForFunction(() => Object.values(P.trace.rooms).some(room => room.name === 'Kitchen' && room.area === 'Upstairs'));
    const upstairsRoomId = await p.evaluate(() => Object.values(P.trace.rooms).find(room => room.name === 'Kitchen' && room.area === 'Upstairs').id);

    await p.click('#trace-app .trace-add summary');
    const circuitForm = '#trace-app form[data-trace-form="circuit"]';
    await p.fill(`${circuitForm} input[name="fn"]`, 'CKT1');
    await p.fill(`${circuitForm} input[name="slot"]`, '1,3');
    await p.selectOption(`${circuitForm} select[name="poles"]`, '2');
    await p.selectOption(`${circuitForm} select[name="amps"]`, '30');
    await p.fill(`${circuitForm} input[name="description"]`, 'Kitchen counter outlets');
    await p.click(`${circuitForm} button.primary`);
    await p.waitForFunction(() => Object.values(P.trace.circuits).some(circuit => circuit.fn === 'CKT1'));
    const circuitId = await p.evaluate(() => Object.values(P.trace.circuits).find(circuit => circuit.fn === 'CKT1').id);

    await p.click(`#trace-app [data-circuit="${circuitId}"] .trace-add summary`);
    const deviceForm = `#trace-app [data-circuit="${circuitId}"] form[data-trace-form="device"]`;
    await p.selectOption(`${deviceForm} select[name="roomId"]`, roomId);
    await p.selectOption(`${deviceForm} select[name="feedSource"]`, 'unknown');
    await p.fill(`${deviceForm} input[name="loadVA"]`, '360');
    await p.fill(`${deviceForm} input[name="location"]`, 'North counter');
    await p.click(`${deviceForm} button.primary`);
    await p.waitForFunction(() => Object.keys(P.trace.devices).length === 1);
    const device = await p.evaluate(() => {
      const record = Object.values(P.trace.devices)[0];
      return {
        id: record.id, circuitId: record.circuitId, roomId: record.roomId, verified: record.verified,
        feed: record.feed, details: record.details, nativeId: record.nativeId,
        panelId: P.trace.circuits[record.circuitId].panelId,
      };
    });
    t.eq(device.circuitId, circuitId);
    t.eq(device.roomId, roomId);
    t.eq(device.verified, false);
    t.eq(device.feed, { sourceType: 'unknown', sourceId: '', conductors: [] });
    t.eq(device.details.loadVA, '360');
    t.eq(device.details.cable, 'unknown');
    t.ok(device.panelId && device.nativeId, 'initial capture creates stable panel and native-device identities');

    const circuitSelector = `#trace-app [data-circuit="${circuitId}"]`;
    const addDevice = async (feed, expectedDefault, count, keyboard = false) => {
      const addSummary = `${circuitSelector} > .trace-add summary`;
      if (keyboard) {
        await p.focus(addSummary);
        await p.press(addSummary, 'Enter');
      } else await p.click(addSummary);
      const form = `${circuitSelector} form[data-trace-form="device"][data-id=""]`;
      await p.selectOption(`${form} select[name="roomId"]`, roomId);
      t.eq(await p.inputValue(`${form} select[name="feedSource"]`), expectedDefault,
        'new device defaults to the last recorded device on this circuit');
      if (feed) await p.selectOption(`${form} select[name="feedSource"]`, feed);
      await p.fill(`${form} input[name="loadVA"]`, '180');
      if (keyboard) {
        await p.focus(`${form} button.primary`);
        await p.press(`${form} button.primary`, 'Enter');
      } else await p.click(`${form} button.primary`);
      await p.waitForFunction(expected => Object.keys(P.trace.devices).length === expected, count);
    };
    await addDevice(undefined, `device:${device.id}`, 2);
    const secondId = await p.evaluate(firstId =>
      Object.values(P.trace.devices).find(record => record.id !== firstId).id, device.id);
    await addDevice(`device:${device.id}`, `device:${secondId}`, 3);
    const branch = await p.evaluate(({ firstId, secondId }) => {
      const devices = Object.values(P.trace.devices);
      return {
        secondFeed: P.trace.devices[secondId].feed,
        third: devices.find(record => record.id !== firstId && record.id !== secondId).feed,
        count: devices.length,
      };
    }, { firstId: device.id, secondId });
    t.eq(branch.count, 3);
    t.eq(branch.secondFeed, { sourceType: 'device', sourceId: device.id, conductors: [] });
    t.eq(branch.third, { sourceType: 'device', sourceId: device.id, conductors: [] },
      'multiple devices can branch from the same upstream record without changing its unknown source');
    const circuitSummary = await p.textContent(`${circuitSelector} header`);
    t.ok(circuitSummary.includes('Kitchen counter outlets') && circuitSummary.includes('PNL1') &&
      circuitSummary.includes('1,3') && circuitSummary.includes('30 A') && circuitSummary.includes('3 device(s)'),
    `circuit list summarizes panel, slots, rating, description, and device count: ${circuitSummary}`);
    t.eq(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      true, 'the blank-project capture workflow fits the phone viewport');
    const thirdId = await p.evaluate(({ firstId, secondId }) =>
      Object.values(P.trace.devices).find(record => record.id !== firstId && record.id !== secondId).id,
    { firstId: device.id, secondId });
    await p.setViewportSize({ width: 1280, height: 900 });
    await addDevice(`device:${device.id}`, `device:${thirdId}`, 4, true);
    t.eq(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      true, 'the capture workflow remains within the laptop viewport');

    const saved = await p.evaluate(() => JSON.parse(projectJSON()));
    await p.evaluate(project => loadProject(project, 'trace-ui-roundtrip.osp'), saved);
    await p.evaluate(() => traceProjectReady);
    const reopened = await p.evaluate(({ circuitId, roomId, upstairsRoomId }) => ({
      circuit: P.trace.circuits[circuitId],
      room: P.trace.rooms[roomId],
      upstairsRoom: P.trace.rooms[upstairsRoomId],
      devices: Object.values(P.trace.devices),
    }), { circuitId, roomId, upstairsRoomId });
    t.eq([reopened.room.name, reopened.room.area], ['Kitchen', 'Main']);
    t.eq([reopened.upstairsRoom.name, reopened.upstairsRoom.area], ['Kitchen', 'Upstairs']);
    t.eq([reopened.circuit.slot, reopened.circuit.poles, reopened.circuit.amps], ['1,3', 2, '30']);
    const reopenedFirst = reopened.devices.find(record => record.id === device.id);
    t.eq([reopenedFirst.feed.sourceType, reopenedFirst.verified, reopenedFirst.details.loadVA], ['unknown', false, '360']);
    t.eq(reopened.devices.filter(record => record.feed.sourceType === 'device' && record.feed.sourceId === device.id).length,
      3, 'the branched feed graph survives project reload');
  },

  'room edits retain device identities and removal requires reassignment or unassigned status': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const mainRoomId = traceCreate('room', { name: 'Living', area: 'Main' });
      const upstairsRoomId = traceCreate('room', { name: 'Living', area: 'Upstairs' });
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', { id: circuitId, fn: 'CKT-ROOMS', panelId, slot: '1', poles: 1 });
      const firstId = traceId(), secondId = traceId();
      traceCreate('device', { id: firstId, circuitId, roomId: mainRoomId, type: 'receptacle', tag: 'OUT1' });
      traceCreate('device', { id: secondId, circuitId, roomId: upstairsRoomId, type: 'light', tag: 'LT1' });
      return { mainRoomId, upstairsRoomId, firstId, secondId };
    });
    await p.evaluate(() => traceOpen());
    await p.waitForSelector('#trace-app.trace-open');

    await p.click(`#trace-app [data-trace="edit-room"][data-id="${ids.mainRoomId}"]`);
    await p.fill('#dlgbody input[name="name"]', 'Living room');
    await p.fill('#dlgbody input[name="area"]', 'Main');
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(id => !$('#dlg').open && P.trace.rooms[id] && P.trace.rooms[id].name === 'Living room', ids.mainRoomId);
    const edited = await p.evaluate(({ mainRoomId, firstId }) => ({
      roomId: P.trace.rooms[mainRoomId].id,
      roomName: P.trace.rooms[mainRoomId].name,
      deviceRoomId: P.trace.devices[firstId].roomId,
      option: document.querySelector(`#trace-app [data-device="${firstId}"] select[name="roomId"] option[value="${mainRoomId}"]`).textContent,
    }), ids);
    t.eq([edited.roomId, edited.deviceRoomId], [ids.mainRoomId, ids.mainRoomId]);
    t.eq([edited.roomName, edited.option], ['Living room', 'Main · Living room']);

    await p.evaluate(() => { window.confirm = () => true; });
    await p.click(`#trace-app [data-trace="delete-room"][data-id="${ids.mainRoomId}"]`);
    await p.selectOption('#dlgbody select[name="roomId"]', ids.upstairsRoomId);
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(id => !P.trace.rooms[id] || P.trace.rooms[id].deleted, ids.mainRoomId);
    t.eq(await p.evaluate(({ firstId, upstairsRoomId }) => P.trace.devices[firstId].roomId === upstairsRoomId, ids),
      true, 'removing a room reassigns its linked device without recreating it');

    await p.click(`#trace-app [data-trace="delete-room"][data-id="${ids.upstairsRoomId}"]`);
    await p.selectOption('#dlgbody select[name="roomId"]', '');
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(id => P.trace.rooms[id] && P.trace.rooms[id].deleted, ids.upstairsRoomId);
    const removed = await p.evaluate(({ firstId, secondId }) => ({
      firstId: P.trace.devices[firstId].id, firstRoom: P.trace.devices[firstId].roomId,
      secondRoom: P.trace.devices[secondId].roomId, roomsDeleted: Object.values(P.trace.rooms).every(room => room.deleted),
    }), ids);
    t.eq(removed, { firstId: ids.firstId, firstRoom: '', secondRoom: '', roomsDeleted: true },
      'devices may be explicitly left unassigned when their room is removed');
  },

  'topology conflicts show both states and only allow a safe server resolution': async t => {
    const p = t.page;
    await t.open();
    const deviceId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceA = traceId(), deviceB = traceId();
      traceCreate('circuit', { id: circuitId, fn: 'CKT-CONFLICT', panelId, slot: '1', poles: 1 });
      traceCreate('device', { id: deviceA, circuitId, type: 'receptacle', feed: { sourceType: 'panel', sourceId: panelId, conductors: [] } });
      traceCreate('device', { id: deviceB, circuitId, type: 'light', feed: { sourceType: 'panel', sourceId: panelId, conductors: [] } });
      traceOpen();
      return { deviceA, deviceB };
    });
    await p.waitForFunction(() => traceVisible && traceSyncState === 'saved');
    await p.evaluate(({ deviceA, deviceB }) => {
      const record = P.trace.devices[deviceB], attempted = { sourceType: 'device', sourceId: deviceA, conductors: [] };
      const operation = traceMakeOperation('update', 'device', deviceB, { feed: attempted }, clone(record));
      traceOps = [operation];
      traceOpsScope = traceScopeKey();
      traceRemoteState = clone(P.trace);
      traceConflicts = [{
        operation,
        details: [{ field: 'topology', current: `device:${deviceA}:cycle`, value: 'invalid relationship' }],
      }];
      traceReplayOps(traceOps);
      traceSyncState = 'conflict';
      traceRender();
    }, deviceId);
    await p.waitForSelector('#trace-app .trace-conflicts [data-trace="resolve-remote"]');
    const conflict = await p.evaluate(() => ({
      text: document.querySelector('#trace-app .trace-conflicts').textContent,
      localChoice: !!document.querySelector('#trace-app .trace-conflicts [data-trace="resolve-local"]'),
    }));
    t.ok(conflict.text.includes('server has') && conflict.text.includes('your edit has') &&
      conflict.text.includes('not saved') && conflict.text.includes('valid source'), conflict.text);
    t.eq(conflict.localChoice, false, 'invalid topology cannot be blindly retried as a local override');
    await p.click('#trace-app .trace-conflicts [data-trace="resolve-remote"]');
    await p.waitForFunction(() => traceOps.length === 0 && traceConflicts.length === 0);
    const resolved = await p.evaluate(id => ({
      sourceType: P.trace.devices[id].feed.sourceType,
      feedSourceId: P.trace.devices[id].feed.sourceId,
    }), deviceId.deviceB);
    t.eq(resolved, { sourceType: 'panel', feedSourceId: await p.evaluate(id => P.trace.circuits[P.trace.devices[id].circuitId].panelId, deviceId.deviceB) },
      'choosing the valid server graph discards only the rejected feed change');
  },

  'circuit slots detect overlaps across both poles': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const firstId = traceId(), secondId = traceId();
      traceCreate('circuit', {
        id: firstId, fn: 'CKT-240', panelId, slot: '1,3', poles: 2,
      });
      traceCreate('circuit', {
        id: secondId, fn: 'CKT-2', panelId, slot: '4', poles: 1,
      });
      const candidate = (slot, poles = 1) => traceCircuitSlotConflict({
        id: traceId(), fn: 'CKT-NEW', panelId, slot, poles,
      });
      return {
        adjacent: candidate('2'),
        overlapSecondPole: candidate('3'),
        overlapPair: candidate('1,5', 2),
        freeSlot: candidate('5'),
        malformedSinglePole: candidate('2,4'),
        validation: traceValidate().filter(issue => issue.id === `trace:circuit:${firstId}` || issue.id === `trace:circuit:${secondId}`),
      };
    });
    t.eq(result.adjacent, '');
    t.ok(result.overlapSecondPole.includes('overlaps CKT-240'));
    t.ok(result.overlapPair.includes('overlaps CKT-240'));
    t.eq(result.freeSlot, '');
    t.ok(result.malformedSinglePole.includes('valid panel slot'));
    t.eq(result.validation, []);
  },

  'device reorder swaps presentation order without changing feed links': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, fn: 'CKT-ORDER', panelId, slot: '1', poles: 1,
      });
      const firstId = traceId(), secondId = traceId();
      traceCreate('device', {
        id: firstId, circuitId, type: 'receptacle', tag: 'OUT1', order: 0,
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
      });
      traceCreate('device', {
        id: secondId, circuitId, type: 'light', tag: 'LGT1', order: 1,
        feed: { sourceType: 'device', sourceId: firstId, conductors: [] },
      });
      traceOpen();
      return { firstId, secondId };
    });
    await p.waitForSelector('#trace-app.trace-open');
    await p.evaluate(id => { document.querySelector(`.trace-device[data-device="${id}"]`).open = true; }, ids.firstId);
    await p.click(`.trace-device[data-device="${ids.firstId}"] [data-trace="move-order"][data-dir="1"]`);
    await p.waitForFunction(({ firstId, secondId }) =>
      P.trace.devices[firstId].order === 1 && P.trace.devices[secondId].order === 0, ids);
    const result = await p.evaluate(({ firstId, secondId }) => ({
      feedSource: P.trace.devices[secondId].feed.sourceId,
      visibleOrder: [...document.querySelectorAll('.trace-device')].map(device => device.dataset.device),
    }), ids);
    t.eq(result.feedSource, ids.firstId);
    t.eq(result.visibleOrder, [ids.secondId, ids.firstId]);
    await p.evaluate(() => traceClose());
  },

  'every trace device type generates its mapped native symbol': async t => {
    const p = t.page;
    await t.open();
    const generated = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, fn: 'CKT-TYPES', panelId, slot: '1', poles: 1,
      });
      const devices = TRACE_DEVICE_TYPES.map(([type], index) => {
        const id = traceId();
        traceCreate('device', {
          id, nativeId: traceNewNativeId('device', id), circuitId, type, tag: `DEV${index + 1}`, order: index,
          feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
          verified: false, details: {}, control: {},
        });
        return { id, type, symbol: TRACE_MAP[type] };
      });
      traceGenerate(circuitId, 'initial');
      return devices.map(device => {
        const nativeId = P.trace.generation[circuitId].devices[device.id];
        const found = findItem(nativeId);
        return { ...device, nativeId, symbolFound: found && found.it.sym, traceId: found && found.it.traceId };
      });
    });
    t.eq(generated.length, 14);
    for (const device of generated) {
      t.ok(device.nativeId, `${device.type} should have a stable native identity`);
      t.eq(device.symbolFound, device.symbol, `${device.type} should use its mapped native symbol`);
      t.eq(device.traceId, device.id, `${device.type} should keep its trace identity`);
    }
  },

  'project export preserves referenced trace photos and omits orphaned photos': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const deviceId = traceId(), assetId = 'trace-photo-export12345678';
      const image = 'data:image/jpeg;base64,ZW1wdHk=';
      P.trace.devices[deviceId] = {
        id: deviceId, type: 'receptacle',
        photos: [{ id: 'photo-export-1', asset: assetId, name: 'outlet.jpg' }],
      };
      P.assets[assetId] = image;
      P.assets['trace-photo-orphan12345678'] = image;
      const exported = JSON.parse(projectJSON());
      const savedPhoto = exported.trace.devices[deviceId].photos[0];
      const savedAsset = exported.assets[assetId];
      const orphanSaved = Object.prototype.hasOwnProperty.call(exported.assets, 'trace-photo-orphan12345678');
      loadProject(exported, 'trace-photo-roundtrip.osp');
      return {
        savedPhoto,
        savedAsset,
        orphanSaved,
        restoredAsset: P.assets[assetId],
        restoredPhoto: P.trace.devices[deviceId].photos[0],
      };
    });
    t.eq(result.savedPhoto.asset, 'trace-photo-export12345678');
    t.eq(result.savedAsset, 'data:image/jpeg;base64,ZW1wdHk=');
    t.eq(result.orphanSaved, false, 'unreferenced photos remain excluded');
    t.eq(result.restoredAsset, result.savedAsset, 'photo data survives project import');
    t.eq(result.restoredPhoto, result.savedPhoto, 'photo metadata survives project import');
  },

  'native device Properties captures, views, removes and replaces trace photos': async t => {
    const p = t.page;
    await t.open();
    const device = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-PROPS',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      const nativeId = traceNewNativeId('device', deviceId);
      traceCreate('device', {
        id: deviceId, nativeId, circuitId, type: 'receptacle', tag: 'OUT1',
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [],
      });
      const native = P.pool.find(item => item.id === nativeId);
      P.pool = P.pool.filter(item => item.id !== nativeId);
      native.x = 100; native.y = 80; page().items.push(native);
      buildIndex(); sel = new Set([nativeId]); renderProps();
      return { id: deviceId, nativeId };
    });
    const addPhotos = async (container, photos) => p.evaluate(async ({ id, container, photos }) => {
      const input = document.querySelector(`${container} input[data-trace-photo="${id}"]`);
      const transfer = new DataTransfer();
      for (const { name, color, width = 3, height = 3 } of photos) {
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 3, 3);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
        transfer.items.add(new File([blob], name, { type: 'image/jpeg' }));
      }
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, { id: device.id, container, photos });

    await p.evaluate(() => { window.__tracePhotoOpened = ''; window.open = url => { window.__tracePhotoOpened = url; }; });
    await p.evaluate(id => traceOpenRecord(`trace:device:${id}`), device.id);
    await p.waitForSelector(`#trace-app [data-device="${device.id}"] form[data-id="${device.id}"]`);
    await addPhotos('#trace-app', [{ name: 'trace.jpg', color: '#463', width: 3000, height: 1800 }]);
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 1 &&
      tracePhotoStatus(P.trace.devices[id].photos[0]) === 'available', device.id, { timeout: 10000 });
    const tracePhoto = await p.evaluate(id => P.trace.devices[id].photos[0], device.id);
    const compressed = await p.evaluate(async id => {
      const photo = P.trace.devices[id].photos[0], image = new Image();
      image.src = P.assets[photo.asset];
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight, size: photo.size };
    }, device.id);
    t.ok(compressed.width <= 2000 && compressed.height <= 2000 && compressed.size < 1_500_000,
      `captured image is resized and compressed: ${JSON.stringify(compressed)}`);
    await p.evaluate(id => { document.querySelector(`#trace-app [data-device="${id}"]`).open = true; }, device.id);
    await p.click(`#trace-app [data-device="${device.id}"] [data-trace="view-photo"]`);
    t.ok((await p.evaluate(() => window.__tracePhotoOpened)).startsWith('data:image/jpeg;base64,'),
      'trace capture opens the stored photo at full size');
    await p.click(`#trace-app [data-device="${device.id}"] [data-trace="remove-photo"]`);
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 0, device.id);
    t.eq(await p.evaluate(asset => P.assets[asset], tracePhoto.asset), undefined,
      'trace photo removal prunes the unreferenced asset');
    await p.evaluate(() => { traceClose(); renderProps(); });
    await p.waitForFunction(id => !!document.querySelector(`#props input[data-trace-photo="${id}"]`), device.id);

    await addPhotos('#props', [{ name: 'field.jpg', color: '#346' }, { name: 'panel.jpg', color: '#634' }]);
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 2 &&
      P.trace.devices[id].photos.every(photo => tracePhotoStatus(photo) === 'available'), device.id, { timeout: 10000 });
    const captured = await p.evaluate(id => {
      const photos = P.trace.devices[id].photos;
      return {
        photos, assets: photos.map(photo => P.assets[photo.asset]),
        input: !!document.querySelector(`#props input[data-trace-photo="${id}"]`),
      };
    }, device.id);
    t.eq(captured.photos.map(photo => photo.name), ['field.jpg', 'panel.jpg']);
    t.ok(captured.assets.every(asset => asset.startsWith('data:image/jpeg;base64,')),
      'native Properties stores each compressed image');
    t.eq(captured.input, true, 'trace photo capture is available in native device Properties');

    await p.click('#props [data-trace="view-photo"]');
    t.ok((await p.evaluate(() => window.__tracePhotoOpened)).startsWith('data:image/jpeg;base64,'),
      'photo preview opens the stored image');
    await p.click('#props [data-trace="remove-photo"]');
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 1, device.id);
    const remaining = await p.evaluate(id => P.trace.devices[id].photos[0], device.id);
    t.eq(remaining.name, 'panel.jpg', 'removing one image keeps the other device attachments');
    t.ok(await p.evaluate(asset => !!P.assets[asset], remaining.asset));
    await p.click('#props [data-trace="remove-photo"]');
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 0, device.id);
    t.eq(await p.evaluate(asset => P.assets[asset], remaining.asset), undefined,
      'removing the final photo prunes its unreferenced asset');

    await addPhotos('#props', [{ name: 'replacement.jpg', color: '#634' }]);
    await p.waitForFunction(id => P.trace.devices[id].photos.length === 1 &&
      P.trace.devices[id].photos[0].name === 'replacement.jpg', device.id, { timeout: 10000 });
    const replacement = await p.evaluate(id => P.trace.devices[id].photos[0], device.id);
    t.ok(!captured.photos.some(photo => photo.asset === replacement.asset), 'replacement photos receive a new asset identity');
  },

  'panel home runs require a valid panel matching the circuit': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceId(), otherPanelId = traceId(), circuitId = traceId();
      P.trace.panels[panelId] = { id: panelId, tag: 'PNL1', name: 'Main' };
      P.trace.panels[otherPanelId] = { id: otherPanelId, tag: 'PNL2', name: 'Subpanel' };
      P.trace.circuits[circuitId] = { id: circuitId, fn: 'CKT-HOME-RUN', panelId, slot: '1', poles: 1 };
      for (const [tag, sourceId] of [['OUT1', otherPanelId], ['OUT2', 'missing-panel']]) {
        const id = traceId();
        P.trace.devices[id] = {
          id, circuitId, type: 'receptacle', tag,
          feed: { sourceType: 'panel', sourceId, conductors: [] },
        };
      }
      const validId = traceId();
      P.trace.devices[validId] = {
        id: validId, circuitId, type: 'receptacle', tag: 'OUT3',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
      };
      return {
        invalid: traceValidate().filter(issue =>
          ['OUT1', 'OUT2'].some(tag => issue.message.startsWith(`Device ${tag} `))).map(issue => issue.message),
        valid: traceValidate().filter(issue => issue.id === `trace:device:${validId}`).map(issue => issue.message),
      };
    });
    t.eq(result.invalid, [
      'Device OUT1 refers to a missing or mismatched panel feed',
      'Device OUT2 refers to a missing or mismatched panel feed',
    ]);
    t.eq(result.valid, []);
  },

  'GFCI coverage follows breaker protection or an explicit LOAD-side feed': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const standardId = traceId(), gfciId = traceId();
      traceCreate('circuit', {
        id: standardId, fn: 'CKT-GFCI-STD', panelId, slot: '1', amps: '15', poles: 1,
        protection: 'Standard', protectionSource: 'observed',
      });
      traceCreate('circuit', {
        id: gfciId, fn: 'CKT-GFCI-BRK', panelId, slot: '2', amps: '15', poles: 1,
        protection: 'GFCI', protectionSource: 'observed',
      });
      const parentId = traceId();
      traceCreate('device', {
        id: parentId, circuitId: standardId, type: 'gfci', tag: 'GFCI1',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
        details: { gfci: 'self' }, control: {},
      });
      const child = (fromPort, suffix) => {
        const id = traceId();
        traceCreate('device', {
          id, circuitId: standardId, type: 'receptacle', tag: `OUT-${suffix}`,
          feed: { sourceType: 'device', sourceId: parentId, conductors: fromPort
            ? [{ role: 'hot', fromPort, toPort: 'H' }] : [] },
          details: { gfci: 'unknown' }, control: {},
        });
        return id;
      };
      const loadId = child('LOAD', 'LOAD'), lineId = child('LINE', 'LINE'), unknownId = child('', 'UNKNOWN');
      const breakerId = traceId(), conflictId = traceId();
      traceCreate('device', {
        id: breakerId, circuitId: gfciId, type: 'receptacle', tag: 'OUT-BRK',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
        details: { gfci: 'unknown' }, control: {},
      });
      traceCreate('device', {
        id: conflictId, circuitId: gfciId, type: 'receptacle', tag: 'OUT-CONFLICT',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
        details: { gfci: 'not-protected' }, control: {},
      });
      return {
        load: traceDerivedGFCI(P.trace.devices[loadId]),
        line: traceDerivedGFCI(P.trace.devices[lineId]),
        unknown: traceDerivedGFCI(P.trace.devices[unknownId]),
        breaker: traceDerivedGFCI(P.trace.devices[breakerId]),
        contradiction: traceChecks().some(issue =>
          issue.id === `trace:device:${conflictId}` && issue.severity === 'error' &&
          issue.message.includes('conflicts with known upstream protection')),
      };
    });
    t.eq(result.load.state, 'protected', 'recorded GFCI LOAD-side feed protects the downstream device');
    t.eq(result.line.state, 'unknown', 'LINE-side feed does not imply GFCI protection');
    t.eq(result.unknown.state, 'unknown', 'GFCI device type without a terminal relationship does not imply coverage');
    t.eq(result.breaker.state, 'protected', 'known GFCI breaker protection applies to the circuit');
    t.eq(result.contradiction, true, 'explicit not-protected status conflicts with known protection');
  },

  'generation preserves unknown and unverified state and append keeps manual geometry': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT1', panelId,
        slot: '1', amps: '20', poles: 1, protection: 'unknown', protectionSource: 'unknown',
        description: 'Trace generation test',
      });
      const firstId = traceId();
      traceCreate('device', {
        id: firstId, nativeId: traceNewNativeId('device', firstId), circuitId, type: 'receptacle',
        tag: 'OUT1', order: 0, feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {},
      });
      return { circuitId, firstId };
    });
    await p.evaluate(id => traceGenerate(id, 'initial'), ids.circuitId);
    const initial = await p.evaluate(({ circuitId, firstId }) => {
      const gen = P.trace.generation[circuitId];
      const item = findItem(gen.devices[firstId]).it;
      const pageIds = [...gen.pageIds];
      const statuses = P.pages.flatMap(pg => pg.items).filter(it => it.traceDeviceId === firstId).map(it => it.text || '');
      return {
        pageIds,
        item: { id: item.id, x: item.x, tag: item.tag, traceId: item.traceId },
        statuses: statuses.join('\n'),
        wires: P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === circuitId).length,
        verified: P.trace.devices[firstId].verified,
      };
    }, ids);
    t.eq(initial.pageIds.length, 1, 'one device fits on the initial sheet');
    t.eq(initial.item.traceId, ids.firstId, 'native symbol maps back to its stable trace identity');
    t.eq(initial.item.tag, 'OUT1');
    t.ok(initial.statuses.includes('NOT VERIFIED') && initial.statuses.includes('FEED UNKNOWN'),
      'generated pages visibly preserve verification and feed uncertainty');
    t.eq(initial.wires, 0, 'unknown feeds do not create schematic wires');
    t.eq(initial.verified, false, 'generation does not promote an observation to verified');

    const secondId = await p.evaluate(({ circuitId, firstId }) => {
      const item = findItem(P.trace.generation[circuitId].devices[firstId]).it;
      item.x += 8;
      const id = traceId();
      traceCreate('device', {
        id, nativeId: traceNewNativeId('device', id), circuitId, type: 'light', tag: 'LGT1',
        order: 1, feed: { sourceType: 'device', sourceId: firstId, conductors: [] },
        verified: false, details: {}, control: {},
      });
      return id;
    }, ids);
    await p.evaluate(id => traceGenerate(id, 'append'), ids.circuitId);
    const appended = await p.evaluate(({ circuitId, firstId, secondId }) => {
      const gen = P.trace.generation[circuitId];
      return {
        firstX: findItem(gen.devices[firstId]).it.x,
        firstId: gen.devices[firstId],
        secondId: gen.devices[secondId],
        pages: gen.pageIds.map(id => P.pages.find(pg => pg.id === id)).filter(Boolean),
        stale: traceGenerationIsStale(circuitId, gen),
      };
    }, { ...ids, secondId });
    t.eq(appended.firstX, initial.item.x + 8, 'append-only generation preserves manually edited geometry');
    t.ok(appended.secondId && appended.secondId !== appended.firstId);
    t.ok(appended.pages.length >= 2, 'new devices are appended on a new generated page');
    t.ok(appended.stale, 'manual changes remain visible as generation divergence');
    const differences = await p.evaluate(({ circuitId, firstId, secondId }) => {
      traceEdit('device', firstId, { details: { notes: 'Observed after generation' } });
      traceDelete('device', secondId);
      return traceGenerationDifferences(circuitId, P.trace.generation[circuitId]);
    }, { ...ids, secondId });
    t.ok(differences.includes('Changed observation: OUT1'));
    t.ok(differences.includes('Removed observation: LGT1'));
    t.ok(differences.includes('Generated schematic content changed manually or is missing'));
    await p.evaluate(id => { traceGeneratePrompt(id); }, ids.circuitId);
    await p.waitForSelector('#dlg[open]');
    const prompt = await p.textContent('#dlgbody');
    t.ok(prompt.includes('Pending differences') && prompt.includes('Changed observation: OUT1') &&
      prompt.includes('Removed observation: LGT1'), 'the regeneration choice exposes pending differences');
    await p.evaluate(() => $('#dlg').close());
  },

  'two-pole generation draws only recorded conductor terminals and flags unmapped wiring': async t => {
    const p = t.page;
    await t.open();
    const circuitId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const circuitId = traceId(), rootId = traceId(), childId = traceId(), invalidId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-240',
        panelId, slot: '1,3', amps: '30', poles: 2, protection: 'unknown', protectionSource: 'unknown',
      });
      traceCreate('device', {
        id: rootId, nativeId: traceNewNativeId('device', rootId), circuitId, type: 'receptacle240',
        tag: 'OUT240', order: 0, feed: { sourceType: 'panel', sourceId: panelId, conductors: [
          { role: 'hot', fromPort: 'T1', toPort: 'L1', color: 'BK', awg: '10' },
          { role: 'hot', fromPort: 'T2', toPort: 'L2', color: 'RD', awg: '10' },
        ] },
        verified: false, details: { cable: '10/3' }, control: {},
      });
      traceCreate('device', {
        id: childId, nativeId: traceNewNativeId('device', childId), circuitId, type: 'receptacle',
        tag: 'OUT1', order: 1, feed: { sourceType: 'device', sourceId: rootId, conductors: [
          { role: 'hot', fromPort: 'L1', toPort: 'H', color: 'BK', awg: '12' },
        ] },
        verified: false, details: {}, control: {},
      });
      traceCreate('device', {
        id: invalidId, nativeId: traceNewNativeId('device', invalidId), circuitId, type: 'receptacle',
        tag: 'OUT2', order: 2, feed: { sourceType: 'device', sourceId: rootId, conductors: [
          { role: 'hot', fromPort: 'NOT A TERMINAL', toPort: 'H', color: 'BK', awg: '12' },
        ] },
        verified: false, details: {}, control: {},
      });
      traceGenerate(circuitId, 'initial');
      return circuitId;
    });
    const result = await p.evaluate(id => {
      const generation = P.trace.generation[id];
      const breaker = findItem(generation.breakerId).it;
      const page = P.pages.find(pg => pg.id === generation.pageIds[0]);
      return {
        breaker: breaker.sym,
        wires: page.wires.map(wire => ({ role: wire.traceConductor, color: wire.color, awg: wire.awg })),
        notes: page.items.filter(it => it.sym === 'text').map(it => it.text || '').join('\n'),
        verified: Object.values(P.trace.devices).filter(device => device.circuitId === id).some(device => device.verified),
      };
    }, circuitId);
    t.eq(result.breaker, 'rbrk2', 'two-pole circuits use the native two-pole breaker');
    t.eq(result.wires.length, 3, `only three explicitly mapped conductor runs are drawn: ${JSON.stringify(result)}`);
    t.ok(result.wires.every(wire => wire.role === 'hot' && wire.color && wire.awg),
      'drawn wires retain their recorded role, color, and gauge');
    t.ok(result.notes.includes('CONNECTION NOT DRAWN: terminal mapping unavailable'),
      'invalid terminal observations stay visibly unresolved');
    t.eq(result.verified, false, 'generation does not promote unverified devices');
  },

  'known switching relationships stay visibly unresolved until terminal wiring is recorded': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-SWITCH',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      const switchId = traceId(), lightId = traceId();
      for (const [id, type, tag, control] of [
        [switchId, 'switch', 'SW1', {}],
        [lightId, 'light', 'LGT1', { switchId }],
      ]) traceCreate('device', {
        id, nativeId: traceNewNativeId('device', id), circuitId, type, tag,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control,
      });
      traceGenerate(circuitId, 'initial');
      return { circuitId, lightId };
    });
    const result = await p.evaluate(({ circuitId, lightId }) => ({
      note: P.pages.flatMap(pg => pg.items).filter(it => it.traceDeviceId === lightId).map(it => it.text || '').join('\n'),
      issues: traceChecks().filter(issue => issue.id === `trace:device:${lightId}`).map(issue => issue.message),
      wires: P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === circuitId).length,
    }), ids);
    t.ok(result.note.includes('CONTROL WIRING UNRESOLVED'), 'generated device is not presented as fully connected');
    t.ok(result.issues.some(message => message.includes('terminal wiring is unresolved')), 'project checks flag the unrepresented control relationship');
    t.eq(result.wires, 0, 'a switch link alone never fabricates a conductor');
    await p.evaluate(id => traceOpenRecord(`trace:device:${id}`), ids.lightId);
    await p.waitForSelector(`#trace-app [data-device="${ids.lightId}"] .trace-device-form`);
    await p.waitForFunction(() => traceCanEdit());
    const controlDetails = `#trace-app [data-device="${ids.lightId}"] [data-control-connections]`;
    await p.click(`${controlDetails} summary`);
    await p.click(`${controlDetails} [data-trace="add-control-conductor"]`);
    const controlRow = `#trace-app [data-device="${ids.lightId}"] .trace-control-conductor`;
    await p.selectOption(`${controlRow} [data-control-from-device]`, await p.evaluate(({ lightId }) => P.trace.devices[lightId].control.switchId, ids));
    await p.selectOption(`${controlRow} [data-control-to-device]`, '__self__');
    await p.selectOption(`${controlRow} [data-control-from]`, 'COM');
    await p.selectOption(`${controlRow} [data-control-to]`, 'H');
    await p.selectOption(`${controlRow} [data-control-role]`, 'hot');
    await p.selectOption(`${controlRow} [data-control-color]`, 'BK');
    await p.selectOption(`${controlRow} [data-control-awg]`, '14');
    const formState = await p.evaluate(id => {
      const row = document.querySelector(`#trace-app [data-device="${id}"] .trace-control-conductor`);
      return row && {
        rowCount: document.querySelectorAll(`#trace-app [data-device="${id}"] .trace-control-conductor`).length,
        fromId: row.querySelector('[data-control-from-device]').value,
        toId: row.querySelector('[data-control-to-device]').value,
        fromPort: row.querySelector('[data-control-from]').value,
        toPort: row.querySelector('[data-control-to]').value,
      };
    }, ids.lightId);
    t.eq(formState.rowCount, 1, JSON.stringify(formState));
    const formValidity = await p.evaluate(id => {
      const form = document.querySelector(`#trace-app [data-device="${id}"] .trace-device-form`);
      return form.checkValidity();
    }, ids.lightId);
    t.eq(formValidity, true, 'control conductor form is valid for saving');
    await p.click(`#trace-app [data-device="${ids.lightId}"] .trace-device-form .trace-form-actions button.primary`);
    const saved = await p.evaluate(id => ({
      control: P.trace.devices[id].control, revision: P.trace.revision, canEdit: traceCanEdit(),
      form: document.querySelector(`#trace-app [data-device="${id}"] .trace-device-form`) && {
        kind: document.querySelector(`#trace-app [data-device="${id}"] .trace-device-form`).dataset.traceForm,
        rows: document.querySelectorAll(`#trace-app [data-device="${id}"] .trace-control-conductor`).length,
      },
    }), ids.lightId);
    t.eq(saved.control.conductors && saved.control.conductors.length, 1, `control form saves explicit terminal data: ${JSON.stringify(saved)}`);
    const mapped = await p.evaluate(({ circuitId, lightId }) => {
      traceGenerate(circuitId, 'replace');
      const wires = P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === circuitId);
      const note = P.pages.flatMap(pg => pg.items).filter(it => it.traceDeviceId === lightId).map(it => it.text || '').join('\n');
      return { wires: wires.map(w => [w.traceConductor, w.color, w.awg]), unresolved: note.includes('CONTROL WIRING UNRESOLVED'), issues: traceChecks().filter(issue => issue.id === `trace:device:${lightId}`) };
    }, ids);
    t.eq(mapped.wires, [['hot', 'BK', '14']], 'explicit control terminal mappings generate the recorded conductor');
    t.eq(mapped.unresolved, false);
    t.eq(mapped.issues.some(issue => issue.message.includes('terminal wiring is unresolved')), false);
  },

  'shared-box check findings navigate to a linked device record': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-BOX-CHECK',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      const deviceId = traceId(), boxId = traceId();
      traceCreate('device', {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId, type: 'receptacle', tag: 'OUT1',
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] }, verified: false, details: {}, control: {},
      });
      traceCreate('box', { id: boxId, members: [deviceId], gangCount: 2 });
      traceOpen();
      return { deviceId, boxId };
    });
    await p.evaluate(boxId => {
      traceShowChecks();
      document.querySelector(`[data-trace-check="trace:box:${CSS.escape(boxId)}"]`).click();
    }, ids.boxId);
    await p.waitForTimeout(50);
    const navigation = await p.evaluate(id => {
      const device = document.querySelector(`#trace-app [data-device="${CSS.escape(id)}"]`);
      return { visible: !!device, open: !!device && device.open, hash: location.hash };
    }, ids.deviceId);
    t.eq(navigation.open, true, JSON.stringify(navigation));
    t.ok(navigation.visible, 'the linked device record is brought into view');
  },

  'recorded three-way, four-way, split-outlet, and separate fan-light conductors generate natively': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-TRAVEL',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      const a = traceId(), b = traceId(), c = traceId(), outlet = traceId(), sw = traceId(), fan = traceId();
      const wire = (fromId, toId, fromPort, toPort, role, color) =>
        ({ fromId, toId, fromPort, toPort, role, color, awg: '14' });
      const records = [
        [a, 'switch3', 'SWT1', { travelerToId: b, conductors: [
          wire(a, b, 'T1', 'T1 IN', 'traveler', 'RD'),
          wire(a, b, 'T2', 'T2 IN', 'traveler', 'BK'),
        ] }],
        [b, 'switch4', 'SWT2', { travelerFromId: a, travelerToId: c, conductors: [
          wire(b, c, 'T1 OUT', 'T1', 'traveler', 'RD'),
          wire(b, c, 'T2 OUT', 'T2', 'traveler', 'BK'),
        ] }],
        [c, 'switch3', 'SWT3', { travelerFromId: b }],
        [sw, 'switch', 'SWT4', {}],
        [outlet, 'half-switched', 'OUT1', { switchId: sw, conductors: [
          wire(sw, outlet, 'SW', 'H SW', 'hot', 'BK'),
        ] }],
        [fan, 'fan-light', 'FAN1', { switchId: sw, separateFanLight: true, conductors: [
          wire(sw, fan, 'SW', 'FAN H', 'hot', 'BK'),
          wire(c, fan, 'COM', 'LIGHT H', 'hot', 'RD'),
        ] }],
      ];
      for (const [id, type, tag, control] of records) traceCreate('device', {
        id, nativeId: traceNewNativeId('device', id), circuitId, type, tag,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        details: type === 'half-switched' ? { split: 'top' } : {},
        control,
      });
      traceGenerate(circuitId, 'initial');
      return {
        wires: P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === circuitId)
          .map(w => ({ role: w.traceConductor, color: w.color, awg: w.awg })),
        halfSplit: P.trace.devices[outlet].details.split,
        separateFanLight: P.trace.devices[fan].control.separateFanLight,
        travelerNotes: P.pages.flatMap(pg => pg.items).filter(it =>
          ['CONTROL WIRING UNRESOLVED', 'CONTROL CONNECTION NOT DRAWN'].some(note => (it.text || '').includes(note)))
          .map(it => it.text),
      };
    });
    t.eq(result.wires.length, 7, `only seven explicitly recorded control conductors are generated: ${JSON.stringify(result)}`);
    t.eq(result.wires.filter(w => w.role === 'traveler').length, 4);
    t.ok(result.wires.every(w => w.color && w.awg));
    t.eq(result.halfSplit, 'top');
    t.eq(result.separateFanLight, true);
    t.ok(!result.travelerNotes.some(note => note.includes('CONTROL CONNECTION NOT DRAWN')),
      'valid terminal mappings generate without unresolved-connection notes');
  },

  'regeneration cancellation and undo preserve manual and unrelated page content': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const circuitId = traceId(), deviceId = traceId();
      traceCreate('circuit', {
        id: circuitId, breakerId: traceNewNativeId('breaker', circuitId), fn: 'CKT-REGEN',
        panelId, slot: '1', amps: '15', poles: 1, protection: 'unknown', protectionSource: 'unknown',
      });
      const nativeId = traceNewNativeId('device', deviceId), assetId = 'regeneration-photo';
      P.assets[assetId] = { mime: 'image/jpeg', data: 'data:image/jpeg;base64,ZmFrZQ==' };
      traceCreate('device', {
        id: deviceId, nativeId, circuitId, type: 'receptacle',
        tag: 'OUT1', order: 0, feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {}, photos: [{ asset: assetId, name: 'device.jpg' }],
      });
      const levelId = uid();
      P.levels.push({ id: levelId, name: 'Main', scale: 48, rooms: [], places: [{ id: uid(), item: nativeId, x: 50, y: 50, rot: 0 }] });
      const floorPage = newFloorPage(levelId, '1', 'Main floor', 'level');
      floorPage.cables = []; floorPage.gfx = [];
      P.pages.push(floorPage);
      traceGenerate(circuitId, 'initial');
      const generatedPage = P.pages.find(pg => pg.traceCircuitId === circuitId);
      const handDrawn = { id: traceId(), sym: 'text', x: generatedPage.items[0].x + 80, y: generatedPage.items[0].y, size: 3, text: 'Manual note' };
      generatedPage.items.push(handDrawn);
      const unrelatedPage = newPage('HAND', '', '1', 'Unrelated hand-drawn page');
      const unrelated = { id: traceId(), sym: 'text', x: 25, y: 25, size: 3, text: 'Keep this page' };
      unrelatedPage.items.push(unrelated);
      P.pages.push(unrelatedPage);
      return { circuitId, deviceId, nativeId, assetId, levelId, generatedPageId: generatedPage.id, handDrawnId: handDrawn.id, unrelatedPageId: unrelatedPage.id, unrelatedId: unrelated.id };
    });
    const before = await p.evaluate(() => snapshot());

    await p.evaluate(id => { void traceGeneratePrompt(id); }, ids.circuitId);
    await p.waitForSelector('#dlg[open]');
    await p.click('#dlgbtns button[data-v=""]');
    await p.waitForFunction(() => !$('#dlg').open);
    t.eq(await p.evaluate(() => snapshot()), before, 'cancel leaves the project unchanged');

    await p.evaluate(id => traceGenerate(id, 'replace'), ids.circuitId);
    const regenerated = await p.evaluate(({ circuitId, deviceId, nativeId, assetId, levelId, generatedPageId, handDrawnId, unrelatedPageId, unrelatedId }) => {
      const gen = P.trace.generation[circuitId];
      const level = P.levels.find(l => l.id === levelId);
      return {
        mapped: gen.devices[deviceId],
        nativeId: P.trace.devices[deviceId].nativeId,
        photos: P.trace.devices[deviceId].photos,
        assetKept: !!P.assets[assetId],
        placements: level.places.filter(pl => pl.item === nativeId).length,
        oldPageKept: P.pages.some(pg => pg.id === generatedPageId && pg.items.some(it => it.id === handDrawnId)),
        unrelatedKept: P.pages.some(pg => pg.id === unrelatedPageId && pg.items.some(it => it.id === unrelatedId && it.text === 'Keep this page')),
        duplicateDevices: P.pages.flatMap(pg => pg.items).filter(it => it.traceId === deviceId).length,
      };
    }, ids);
    t.eq(regenerated.mapped, regenerated.nativeId, 'regeneration retains the stable native identity');
    t.eq(regenerated.photos, [{ asset: ids.assetId, name: 'device.jpg' }], 'regeneration retains the device photo reference');
    t.ok(regenerated.assetKept, 'regeneration retains the associated project asset');
    t.eq(regenerated.placements, 1, 'regeneration preserves the linked floor-plan placement');
    t.ok(regenerated.oldPageKept, 'manual objects remain on the former generated page');
    t.ok(regenerated.unrelatedKept, 'unrelated pages and objects are untouched');
    t.eq(regenerated.duplicateDevices, 1, 'regeneration does not duplicate the traced device');

    await p.evaluate(() => undo());
    t.eq(await p.evaluate(() => snapshot()), before, 'undo restores the prior generated page and mappings');
    await p.evaluate(() => redo());
    t.ok(await p.evaluate(({ circuitId, deviceId }) => !!P.trace.generation[circuitId].devices[deviceId], ids),
      'redo restores the regenerated circuit');
  },

  'long circuits paginate on the selected sheet without losing native identities': async t => {
    const p = t.page;
    await t.open();
    const circuitId = await p.evaluate(() => {
      ensureTraceProject(P);
      P.size = 'A4L';
      const panelId = traceId(), circuitId = traceId();
      P.trace.panels[panelId] = { id: panelId, name: 'Main panel', tag: 'PNL1', nativeId: traceNewNativeId('panel', panelId) };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-LONG', panelId, slot: '1', amps: '20', poles: 1,
        protection: 'unknown', protectionSource: 'unknown', description: 'Pagination test',
        breakerId: traceNewNativeId('breaker', circuitId),
      };
      let rootId = '';
      for (let i = 0; i < 20; i++) {
        const id = traceId();
        if (i === 0) rootId = id;
        P.trace.devices[id] = {
          id, nativeId: traceNewNativeId('device', id), circuitId, type: 'receptacle',
          tag: `OUT${i + 1}`, order: i,
          feed: i === 0 ? { sourceType: 'unknown', sourceId: '', conductors: [] } : {
            sourceType: 'device', sourceId: rootId,
            conductors: i === 4 ? [{ role: 'hot', fromPort: 'H', toPort: 'H', color: 'BK', awg: '12' }] : [],
          },
          verified: false, details: {}, control: {},
        };
      }
      traceEnsureNativeStubs(P);
      return circuitId;
    });
    await p.evaluate(id => traceGenerate(id, 'initial'), circuitId);
    const result = await p.evaluate(id => {
      const gen = P.trace.generation[id];
      const pages = gen.pageIds.map(pageId => P.pages.find(pg => pg.id === pageId));
      const mapped = Object.values(gen.devices);
      return {
        pages: pages.map(pg => ({
          label: pg.tracePageLabel, size: pg.size,
          sheet: sheetOf(pg),
          devices: pg.items.filter(it => it.traceId && P.trace.devices[it.traceId]).map(it => [it.id, it.x, it.y]),
          breakerCount: pg.items.filter(it => SYM[it.sym] && SYM[it.sym].brk && it.traceGeneratedBy === id).length,
        })),
        mapped: mapped.length,
        uniqueMapped: new Set(mapped).size,
        refs: P.pages.flatMap(pg => pg.items.filter(it => it.sym === 'ip' && it.ipName && it.ipName.includes('OUT5'))
          .map(it => ({ id: it.id, name: it.ipName, page: pg.tracePageLabel }))),
        indexedRefCount: IX.ips.get(P.pages.flatMap(pg => pg.items).find(it =>
          it.sym === 'ip' && it.ipName && it.ipName.includes('OUT5')).ipName).length,
      };
    }, circuitId);
    t.eq(result.pages.length, 5, 'A4 landscape pages fit four generated device rows each');
    t.eq(result.mapped, 20);
    t.eq(result.uniqueMapped, 20, 'each trace device maps to a unique native object');
    t.eq(result.pages.map(pg => pg.label), ['CKT-LONG.1', 'CKT-LONG.2', 'CKT-LONG.3', 'CKT-LONG.4', 'CKT-LONG.5']);
    t.ok(result.pages.every(pg => pg.size === 'A4L' && pg.devices.every(([, x, y]) =>
      x > pg.sheet.x0 && x < pg.sheet.x1 && y > pg.sheet.hdr && y < pg.sheet.tb)),
    'all generated device centers remain inside the selected sheet body');
    t.eq(result.pages.reduce((n, pg) => n + pg.breakerCount, 0), 1, 'continuation pages do not duplicate the breaker');
    t.eq(result.refs.length, 2, 'cross-page conductors create a marker at each endpoint');
    t.eq(result.refs[0].name, result.refs[1].name, 'continuation markers share one native net identity');
    t.ok(result.refs[0].page !== result.refs[1].page, 'reciprocal markers are placed on different continuation pages');
    t.eq(result.indexedRefCount, 2, 'native cross-reference index exposes both marker endpoints');
    const destination = await p.evaluate(id => {
      const partner = IX.ips.get(P.pages.flatMap(pg => pg.items).find(it => it.id === id).ipName)
        .find(it => it.id !== id);
      gotoItem(partner.id);
      return curId;
    }, result.refs[0].id);
    t.eq(destination, await p.evaluate(id => P.pages.find(pg => pg.tracePageLabel === id).id, result.refs[1].page),
      'following a generated cross-reference navigates to its reciprocal page');

    const beforeRepeat = await p.evaluate(id => {
      const gen = P.trace.generation[id];
      return {
        pages: gen.pageIds.length,
        objects: P.pages.flatMap(pg => pg.items).filter(it => it.traceGeneratedBy === id).length,
        wires: P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === id).length,
        mappings: Object.values(gen.devices).length,
      };
    }, circuitId);
    await p.evaluate(id => { void traceGeneratePrompt(id); }, circuitId);
    await p.waitForSelector('#dlg[open]');
    await p.click('#dlgbtns button[data-v="append"]');
    await p.waitForFunction(() => !$('#dlg').open);
    const afterRepeat = await p.evaluate(id => {
      const gen = P.trace.generation[id];
      return {
        pages: gen.pageIds.length,
        objects: P.pages.flatMap(pg => pg.items).filter(it => it.traceGeneratedBy === id).length,
        wires: P.pages.flatMap(pg => pg.wires).filter(w => w.traceGeneratedBy === id).length,
        mappings: Object.values(gen.devices).length,
      };
    }, circuitId);
    t.eq(afterRepeat, beforeRepeat, 'unchanged append does not duplicate pages, objects, wires or mappings');
  },

  'generator paginates more than one hundred devices without a fixed limit': async t => {
    const p = t.page;
    await t.open();
    const circuitId = await p.evaluate(() => {
      P.size = 'A4L';
      const panelId = traceId(), circuitId = traceId();
      P.trace.panels[panelId] = { id: panelId, name: 'Main panel', tag: 'PNL1' };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-120', panelId, slot: '1', amps: '20', poles: 1,
        protection: 'unknown', protectionSource: 'unknown', breakerId: traceNewNativeId('breaker', circuitId),
      };
      for (let i = 0; i < 120; i++) {
        const id = traceId();
        P.trace.devices[id] = {
          id, nativeId: traceNewNativeId('device', id), circuitId, type: 'receptacle',
          tag: `OUT${i + 1}`, order: i, feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
          verified: false, details: {}, control: {},
        };
      }
      traceEnsureNativeStubs(P);
      traceGenerate(circuitId, 'initial');
      return circuitId;
    });
    const result = await p.evaluate(id => {
      const gen = P.trace.generation[id];
      return {
        pages: gen.pageIds.length,
        mappings: Object.keys(gen.devices).length,
        uniqueNativeIds: new Set(Object.values(gen.devices)).size,
        allOnGeneratedPages: Object.values(gen.devices).every(nativeId =>
          P.pages.some(pg => pg.items.some(item => item.id === nativeId && item.traceGeneratedBy === id))),
      };
    }, circuitId);
    t.eq(result.pages, 30, 'A4L layout continues at four devices per page');
    t.eq(result.mappings, 120);
    t.eq(result.uniqueNativeIds, 120, 'every observed device retains a unique native identity');
    t.eq(result.allOnGeneratedPages, true);
  },

  'continuation markers and conductor lanes stay separated and inside the sheet': async t => {
    const p = t.page;
    await t.open();
    const circuitId = await p.evaluate(() => {
      P.size = 'A4L';
      const panelId = traceId(), circuitId = traceId();
      P.trace.panels[panelId] = { id: panelId, name: 'Main panel', tag: 'PNL1' };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-MARKERS', panelId, slot: '1', amps: '20', poles: 1,
        protection: 'unknown', protectionSource: 'unknown', breakerId: traceNewNativeId('breaker', circuitId),
      };
      let rootId = '';
      for (let i = 0; i < 20; i++) {
        const id = traceId();
        if (i === 0) rootId = id;
        P.trace.devices[id] = {
          id, nativeId: traceNewNativeId('device', id), circuitId, type: 'receptacle',
          tag: `OUT${i + 1}`, order: i,
          feed: i === 0 ? { sourceType: 'unknown', sourceId: '', conductors: [] } : {
            sourceType: 'device', sourceId: rootId,
            conductors: [{ role: 'hot', fromPort: 'H', toPort: 'H', color: 'BK', awg: '12' }],
          },
          verified: true, details: {}, control: {},
        };
      }
      traceEnsureNativeStubs(P);
      traceGenerate(circuitId, 'initial');
      return circuitId;
    });
    const layout = await p.evaluate(id => {
      const gen = P.trace.generation[id];
      const pages = gen.pageIds.map(pageId => P.pages.find(pg => pg.id === pageId));
      return {
        markers: pages.map(pg => {
          const sheet = sheetOf(pg);
          const markers = pg.items.filter(it => it.sym === 'ip' && it.traceGeneratedBy === id);
          return {
            points: markers.map(it => [it.x, it.y]).sort((a, b) => a[1] - b[1]),
            sheet,
          };
        }),
        wireCount: pages.reduce((n, pg) => n + pg.wires.filter(w => w.traceGeneratedBy === id).length, 0),
        wiresInside: pages.every(pg => {
          const sheet = sheetOf(pg);
          return pg.wires.filter(w => w.traceGeneratedBy === id).every(w => w.pts.every(([x, y]) =>
            x > sheet.x0 && x < sheet.x1 && y > sheet.hdr && y < sheet.tb));
        }),
        unresolved: pages.flatMap(pg => pg.items).filter(it => it.traceGeneratedBy === id && it.sym === 'text')
          .some(it => (it.text || '').includes('continuation marker capacity unavailable')),
      };
    }, circuitId);
    t.eq(layout.wireCount, 35, 'all same-page and cross-page conductors are represented');
    t.eq(layout.wiresInside, true, 'all generated conductor points stay inside page bounds');
    t.eq(layout.unresolved, false);
    for (const page of layout.markers) {
      t.ok(page.points.every(([x, y]) => x > page.sheet.x0 && x < page.sheet.x1 &&
        y > page.sheet.hdr && y + 4.5 < page.sheet.tb), 'continuation marker stays in the printable body');
      t.ok(page.points.slice(1).every((point, i) => point[1] - page.points[i][1] >= 8),
        'continuation markers have enough vertical clearance not to overlap');
    }
  },

  'cross-circuit shared boxes remain one floor-plan object and one BOM item': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1');
      const firstCircuit = traceId(), secondCircuit = traceId();
      for (const [id, fn, slot] of [[firstCircuit, 'CKT-BOX1', '1'], [secondCircuit, 'CKT-BOX2', '2']]) {
        traceCreate('circuit', {
          id, breakerId: traceNewNativeId('breaker', id), fn, panelId, slot, amps: '15', poles: 1,
          protection: 'unknown', protectionSource: 'unknown',
        });
      }
      const roomId = traceCreate('room', { name: 'Entry', area: 'Main', order: 0 });
      const firstId = traceId(), secondId = traceId();
      for (const [id, circuitId, tag] of [[firstId, firstCircuit, 'OUT1'], [secondId, secondCircuit, 'SW1']]) {
        traceCreate('device', {
          id, nativeId: traceNewNativeId('device', id), circuitId, type: id === firstId ? 'receptacle' : 'switch',
          tag, roomId, feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
          verified: false, details: {}, control: {},
        });
      }
      const levelId = uid(), floorRoom = { id: uid(), name: 'Entry', pts: [[0, 0], [100, 0], [100, 100], [0, 100]] };
      const level = { id: levelId, name: 'Main', scale: 1, rooms: [floorRoom], places: [], shapes: [] };
      P.levels.push(level);
      traceLinkFloorRoom(level, floorRoom);
      const floorPage = newFloorPage(levelId, '1', 'Main floor', 'level');
      P.pages.push(floorPage);
      curId = floorPage.id;
      sel.clear();
      render();
      return { firstId, secondId, levelId };
    });
    await p.evaluate(id => traceOpenRecord(`trace:device:${id}`), ids.firstId);
    await p.waitForSelector(`#trace-app [data-device="${ids.firstId}"] [data-trace="share-box"]`);
    await p.waitForFunction(() => traceCanEdit());
    await p.click(`#trace-app [data-device="${ids.firstId}"] [data-trace="share-box"]`);
    await p.waitForSelector('#dlg[open] input[name="traceMember"]');
    const permission = await p.evaluate(() => ({ editable: traceCanEdit(), hasServer: host.has, access: host.srv && host.srv.access }));
    t.eq(permission.editable, true, `shared box remains editable in its dialog: ${JSON.stringify(permission)}`);
    await p.check(`#dlgbody input[name="traceMember"][value="${ids.secondId}"]`);
    t.eq(await p.isChecked(`#dlgbody input[name="traceMember"][value="${ids.secondId}"]`), true, 'second circuit member is selected');
    await p.fill('#dlgbody input[name="name"]', 'Entry 2-gang');
    await p.fill('#dlgbody input[name="location"]', 'North wall');
    await p.fill('#dlgbody input[name="gangCount"]', '2');
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(() => !$('#dlg').open);
    await p.waitForFunction(id => {
      const boxId = P.trace.devices[id].boxId;
      return boxId && P.trace.boxes[boxId];
    }, ids.firstId);
    const shared = await p.evaluate(({ firstId, secondId }) => {
      const a = P.trace.devices[firstId], b = P.trace.devices[secondId], box = P.trace.boxes[a.boxId];
      buildIndex();
      const rows = bomRows().filter(row => row.key === `trace-box:${box.id}`);
      return {
        membership: { firstBoxId: a.boxId, secondBoxId: b.boxId, members: box.members },
        bom: rows.map(row => [row.qty, row.desc, row.tags]),
        boxId: box.id,
        nativeId: box.nativeId,
        unplaced: unplacedDevices().filter(entry => entry.item.traceBoxId === box.id).map(entry => [entry.group, entry.label]),
      };
    }, ids);
    t.eq(shared.membership.firstBoxId, shared.membership.secondBoxId, 'cross-circuit device records share one box ID');
    t.eq(shared.membership.members, [ids.firstId, ids.secondId], 'box membership lists both selected devices');
    t.eq(shared.bom.length, 1, 'a shared box creates one BOM row');
    t.eq(shared.bom[0][0], 1, 'one physical box is counted once');
    t.eq(shared.bom[0].slice(1), ['Entry 2-gang (2-gang)', ['OUT1, SW1']]);
    t.eq(shared.unplaced.length, 1, 'the shared box appears once in the unplaced list');
    t.ok(shared.unplaced[0][0].includes('Main / Entry') && shared.unplaced[0][1].includes('OUT1, SW1'));
    await p.evaluate(levelId => { traceClose(); curId = P.pages.find(x => x.kind === 'floor' && x.level === levelId).id; render(); }, ids.levelId);
    await p.waitForSelector(`#props [data-fpplace="${shared.nativeId}"]`);
    await p.click(`#props [data-fpplace="${shared.nativeId}"]`);
    const placed = await p.evaluate(({ nativeId, levelId }) => {
      const level = P.levels.find(x => x.id === levelId);
      const floorPage = P.pages.find(x => x.kind === 'floor' && x.level === levelId);
      fpPlaceAt(floorPage, level, [50, 50]);
      const box = Object.values(P.trace.boxes).find(x => x.nativeId === nativeId);
      return { placements: level.places.filter(x => x.item === nativeId).length, roomId: box.roomId };
    }, { nativeId: shared.nativeId, levelId: ids.levelId });
    t.eq(placed.placements, 1, 'one stable box identity creates one floor-plan placement');
    t.ok(placed.roomId, 'floor placement links the box to the shared trace room');
    await p.evaluate(id => traceOpenRecord(`trace:device:${id}`), ids.firstId);
    await p.waitForSelector(`#trace-app [data-device="${ids.firstId}"] [data-trace="share-box"]`);
    await p.click(`#trace-app [data-device="${ids.firstId}"] [data-trace="share-box"]`);
    await p.waitForSelector(`#dlgbody input[name="traceMember"][value="${ids.secondId}"]`);
    await p.uncheck(`#dlgbody input[name="traceMember"][value="${ids.secondId}"]`);
    await p.click('#dlgbtns .primary');
    await p.waitForFunction(() => !$('#dlg').open);
    await p.waitForFunction(({ firstId, secondId }) =>
      P.trace.devices[secondId].boxId === '' &&
      P.trace.boxes[P.trace.devices[firstId].boxId].members.length === 1,
    ids);
    const unlinked = await p.evaluate(({ firstId, secondId }) => ({
      firstExists: !!P.trace.devices[firstId] && !P.trace.devices[firstId].deleted,
      secondExists: !!P.trace.devices[secondId] && !P.trace.devices[secondId].deleted,
      remainingMembers: P.trace.boxes[P.trace.devices[firstId].boxId].members,
    }), ids);
    t.eq(unlinked, { firstExists: true, secondExists: true, remainingMembers: [ids.firstId] },
      'unlinking one member preserves the other device and the physical box');
    const cleanup = await p.evaluate(({ firstId, secondId, boxId, nativeId, levelId }) => {
      traceDeleteDevice(firstId, false);
      const box = P.trace.boxes[boxId];
      const level = P.levels.find(x => x.id === levelId);
      return {
        secondDeviceExists: !!P.trace.devices[secondId] && !P.trace.devices[secondId].deleted,
        boxDeleted: box.deleted,
        boxPlacementCount: level.places.filter(x => x.item === nativeId).length,
      };
    }, { ...ids, boxId: shared.boxId, nativeId: shared.nativeId });
    t.eq(cleanup, { secondDeviceExists: true, boxDeleted: true, boxPlacementCount: 0 },
      'deleting the final member removes only the empty box association and placement');
  },

  'Trace status report exposes trace state and exports the same fields as CSV': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceId(), circuitId = traceId(), roomId = traceId(), deviceId = traceId(), boxId = traceId();
      P.trace.panels[panelId] = { id: panelId, tag: 'PNL1', name: 'Main' };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-REPORT', panelId, slot: '3', amps: '20', poles: 1,
        protection: 'GFCI', protectionSource: 'observed', description: 'Kitchen, dining circuit',
      };
      P.trace.rooms[roomId] = { id: roomId, name: 'Kitchen', area: 'Main' };
      P.trace.boxes[boxId] = { id: boxId, name: 'Counter box', roomId, members: [deviceId], gangCount: 1 };
      P.trace.devices[deviceId] = {
        id: deviceId, circuitId, roomId, boxId, type: 'receptacle', tag: 'OUT1',
        location: 'Counter', verified: false,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        details: { cable: 'unknown', termination: 'unknown' }, photos: [{ id: 'photo1', asset: 'missing-photo' }],
      };
      traceEnsureNativeStubs(P);
      traceOpenReport();
      return {
        headers: TRACE_REPORT_HEAD,
        row: traceReportRows()[0],
        title: $('#dlgtitle').textContent,
        body: $('#dlgbody').textContent,
        exportButton: !!$('#dlgbody [data-trace-report-export]'),
      };
    });
    t.eq(result.headers.length, 18);
    t.eq(result.row, [
      'PNL1', 'CKT-REPORT', '3', '20 A / 1 pole', 'GFCI (observed)', 'Kitchen, dining circuit',
      'OUT1', 'Receptacle', 'Main', 'Kitchen', 'Counter', 'Not verified', 'Unknown',
      'Counter box (1 gang, OUT1)', '1 photo(s), missing, 1 unavailable', 'No floor plan',
      'Not generated', 'protected',
    ]);
    t.eq(result.title, 'Trace status report');
    t.ok(result.body.includes('Kitchen, dining circuit'));
    t.eq(result.exportButton, true);

    await p.evaluate(() => {
      window.__traceOriginalSaveText = host.saveText;
      host.saveText = async (csv, name) => { window.__traceExport = { csv, name }; return name; };
      $('#dlgbody [data-trace-report-export]').click();
    });
    await p.waitForFunction(() => !!window.__traceExport);
    const exported = await p.evaluate(() => window.__traceExport);
    t.ok(exported.name.endsWith('Trace status.csv'));
    t.ok(exported.csv.startsWith('\uFEFFPanel,Circuit,Slot'));
    t.ok(exported.csv.includes('"Kitchen, dining circuit"'), 'CSV quotes comma-containing descriptions');
    t.ok(exported.csv.includes('Counter box (1 gang, OUT1)'));
    await p.evaluate(() => { host.saveText = window.__traceOriginalSaveText; delete window.__traceOriginalSaveText; });
  },

  'moving devices previews dependent changes and preserves stable physical records': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelA = traceId(), panelB = traceId(), circuitA = traceId(), circuitB = traceId();
      const rootId = traceId(), childId = traceId(), boxId = traceId(), nativeId = traceNewNativeId('device', rootId);
      const asset = 'trace-photo-move12345678';
      P.trace.panels[panelA] = { id: panelA, tag: 'PNL1', name: 'Main' };
      P.trace.panels[panelB] = { id: panelB, tag: 'PNL2', name: 'Garage' };
      P.trace.circuits[circuitA] = { id: circuitA, fn: 'CKT-A', panelId: panelA, slot: '1', amps: '15', poles: 1 };
      P.trace.circuits[circuitB] = { id: circuitB, fn: 'CKT-B', panelId: panelB, slot: '2', amps: '15', poles: 1 };
      P.trace.devices[rootId] = {
        id: rootId, nativeId, circuitId: circuitA, type: 'switch', tag: 'SWT1', boxId,
        feed: { sourceType: 'panel', sourceId: panelA, conductors: [] },
        photos: [{ id: 'photo-move-1', asset, name: 'switch.jpg' }],
      };
      P.trace.devices[childId] = {
        id: childId, circuitId: circuitA, type: 'light', tag: 'LT1', order: 1,
        feed: { sourceType: 'device', sourceId: rootId, conductors: [] },
        control: { switchId: rootId }, photos: [],
      };
      P.trace.boxes[boxId] = { id: boxId, name: 'Shared box', members: [rootId], gangCount: 1 };
      P.assets[asset] = 'data:image/jpeg;base64,ZW1wdHk=';
      const levelId = uid();
      P.levels.push({ id: levelId, name: 'Main', scale: 48, rooms: [], places: [{ id: uid(), item: nativeId, x: 25, y: 30, rot: 0 }] });
      P.trace.generation[circuitA] = { devices: { [rootId]: nativeId }, snapshots: {} };
      const originalConfirm = window.confirm, prompts = [];
      window.confirm = message => { prompts.push(message); return false; };
      const cancelled = traceMoveDevice(rootId, circuitB, { circuitId: circuitB });
      const unchanged = P.trace.devices[rootId].circuitId === circuitA;
      window.confirm = () => true;
      const moved = traceMoveDevice(rootId, circuitB, { circuitId: circuitB });
      window.confirm = originalConfirm;
      const level = P.levels.find(x => x.id === levelId);
      return {
        cancelled, unchanged, prompt: prompts[0], moved,
        circuit: P.trace.devices[rootId].circuitId, targetCircuit: circuitB,
        feed: P.trace.devices[rootId].feed,
        childFeed: P.trace.devices[childId].feed,
        childControl: P.trace.devices[childId].control,
        boxId: P.trace.devices[rootId].boxId,
        photos: P.trace.devices[rootId].photos,
        assetKept: !!P.assets[asset],
        nativeId: P.trace.devices[rootId].nativeId,
        placement: level.places.filter(place => place.item === nativeId).length,
      };
    });
    t.eq(result.cancelled, 'Move cancelled.');
    t.eq(result.unchanged, true, 'cancel leaves the record unchanged');
    t.ok(result.prompt.includes('LT1: feed becomes unknown; control link is removed'));
    t.eq(result.moved, '');
    t.eq(result.circuit, result.targetCircuit);
    t.eq(result.feed.sourceType, 'panel');
    t.ok(result.feed.sourceId, 'panel home run follows the target circuit panel');
    t.eq(result.childFeed.sourceType, 'unknown');
    t.eq(result.childFeed.sourceId, '');
    t.eq(result.childControl.switchId, '');
    t.eq(result.photos, [{ id: 'photo-move-1', asset: 'trace-photo-move12345678', name: 'switch.jpg' }]);
    t.eq(result.assetKept, true);
    t.ok(result.nativeId && result.placement === 1, 'stable native mapping and floor placement survive the move');
    t.ok(result.boxId, 'shared-box membership stays associated with the moved device');
  },

  'deleting a device previews effects and never invents replacement connections': async t => {
    const p = t.page;
    await t.open();
    const result = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceId(), circuitId = traceId(), deviceId = traceId(), childId = traceId(), boxId = traceId();
      const nativeId = traceNewNativeId('device', deviceId), asset = 'trace-photo-delete12345678';
      P.trace.panels[panelId] = { id: panelId, tag: 'PNL1', name: 'Main' };
      P.trace.circuits[circuitId] = { id: circuitId, fn: 'CKT-DELETE', panelId, slot: '1', amps: '15', poles: 1 };
      P.trace.devices[deviceId] = {
        id: deviceId, nativeId, circuitId, type: 'switch', tag: 'SWT1', boxId,
        feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        photos: [{ id: 'photo-delete-1', asset, name: 'switch.jpg' }],
      };
      P.trace.devices[childId] = {
        id: childId, circuitId, type: 'light', tag: 'LT1', boxId,
        feed: { sourceType: 'device', sourceId: deviceId, conductors: [] },
        control: { switchId: deviceId }, photos: [],
      };
      P.trace.boxes[boxId] = { id: boxId, name: 'Two-gang box', members: [deviceId, childId], gangCount: 2 };
      P.assets[asset] = 'data:image/jpeg;base64,ZW1wdHk=';
      P.trace.generation[circuitId] = { devices: { [deviceId]: nativeId }, snapshots: {} };
      P.pages[0].items.push({
        id: nativeId, sym: 'rswt', x: 20, y: 20, rot: 0, tag: 'SWT1',
        traceId: deviceId, traceGeneratedBy: circuitId,
      });
      const levelId = uid();
      P.levels.push({ id: levelId, name: 'Main', scale: 48, rooms: [], places: [{ id: uid(), item: nativeId, x: 10, y: 10, rot: 0 }] });
      const originalConfirm = window.confirm;
      let prompt = '';
      window.confirm = message => { prompt = message; return false; };
      traceDeleteDevice(deviceId);
      const unchanged = !P.trace.devices[deviceId].deleted && !!P.assets[asset];
      window.confirm = () => true;
      traceDeleteDevice(deviceId);
      window.confirm = originalConfirm;
      const level = P.levels.find(x => x.id === levelId);
      return {
        prompt, unchanged, childId, boxId,
        deleted: P.trace.devices[deviceId].deleted,
        childFeed: P.trace.devices[childId].feed,
        childControl: P.trace.devices[childId].control,
        boxMembers: P.trace.boxes[boxId].members,
        childBoxId: P.trace.devices[childId].boxId,
        photoKept: !!P.assets[asset],
        nativePlacement: level.places.filter(place => place.item === nativeId).length,
        generatedItemKept: P.pages.some(pg => pg.items.some(item => item.id === nativeId)),
        generationKept: !!P.trace.generation[circuitId],
      };
    });
    t.ok(result.prompt.includes('LT1 feed(s) become unknown'));
    t.ok(result.prompt.includes('LT1 control link(s) are removed'));
    t.ok(result.prompt.includes('Two-gang box membership is updated'));
    t.ok(result.prompt.includes('Generated schematic content remains until you explicitly reconcile it'));
    t.eq(result.unchanged, true, 'cancel leaves device and photo intact');
    t.eq(result.deleted, true);
    t.eq(result.childFeed.sourceType, 'unknown');
    t.eq(result.childFeed.sourceId, '');
    t.eq(result.childControl.switchId, '');
    t.eq(result.boxMembers, [result.childId], 'remaining box membership is preserved');
    t.eq(result.childBoxId, result.boxId);
    t.eq(result.photoKept, false);
    t.eq(result.nativePlacement, 0, 'floor placement is removed');
    t.eq(result.generatedItemKept, true, 'generated schematic is left for explicit reconciliation');
    t.eq(result.generationKept, true);
  },

  'generated circuits keep unobserved loads and missing voltage drop explicitly unknown': async t => {
    const p = t.page;
    await t.open();
    const ids = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceId(), circuitId = traceId(), deviceId = traceId();
      P.trace.panels[panelId] = { id: panelId, tag: 'PNL1', name: 'Main' };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-UNKNOWN-LOAD', panelId, slot: '5', amps: '15', poles: 1,
        protection: 'unknown', protectionSource: 'unknown', description: 'Unmeasured circuit',
        breakerId: traceNewNativeId('breaker', circuitId),
      };
      P.trace.devices[deviceId] = {
        id: deviceId, nativeId: traceNewNativeId('device', deviceId), circuitId, type: 'receptacle', tag: 'OUT1',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
        details: {}, photos: [], verified: false,
      };
      traceOpen();
      return { circuitId, deviceId };
    });
    await p.waitForSelector('#trace-app.trace-open');
    await p.evaluate(id => traceGenerate(id, 'initial'), ids.circuitId);
    const unknown = await p.evaluate(id => {
      buildIndex();
      const breaker = allItems().find(item => item.traceCircuitId === id);
      const row = panelRows().get('PNL1')[0];
      REPORTS = buildReports();
      const report = REPORTS.find(r => r.report === 'panel');
      return {
        info: circuitInfo(breaker),
        device: allItems().find(item => item.traceId === Object.keys(P.trace.devices)[0]),
        cells: report.rows[0].cells.map(cell => cell.join(' ')),
      };
    }, ids.circuitId);
    t.eq(unknown.info.load, null, 'the project-wide 180 VA receptacle default is not presented as observed');
    t.eq(unknown.info.pct, null);
    t.eq(unknown.info.vd, null, 'voltage drop needs both an observed load and a run length');
    t.eq(unknown.cells[8], 'Unknown');
    t.eq(unknown.cells[10], 'Unknown');
    t.eq(unknown.device.traceLoadUnknown, true);

    const checkText = await p.evaluate(() => {
      checkProject();
      const text = $('#dlgbody').textContent;
      $('#dlg').close();
      return text;
    });
    t.ok(checkText.includes('load is unknown') && checkText.includes('voltage drop is unknown'));

    await p.evaluate(id => { document.querySelector(`#trace-app .trace-device[data-device="${id}"]`).open = true; }, ids.deviceId);
    const form = `#trace-app form[data-trace-form="device"][data-id="${ids.deviceId}"]`;
    await p.fill(`${form} [name="loadVA"]`, '360');
    await p.click(`${form} button.primary`);
    await p.waitForFunction(id => P.trace.devices[id].details.loadVA === '360', ids.deviceId);
    await p.evaluate(id => traceGenerate(id, 'replace'), ids.circuitId);
    const measured = await p.evaluate(id => {
      buildIndex();
      const breaker = allItems().find(item => item.traceCircuitId === id);
      REPORTS = buildReports();
      const report = REPORTS.find(r => r.report === 'panel');
      return {
        info: circuitInfo(breaker),
        device: allItems().find(item => item.traceId === Object.keys(P.trace.devices)[0]),
        cells: report.rows[0].cells.map(cell => cell.join(' ')),
      };
    }, ids.circuitId);
    t.eq(measured.info.load, 360);
    t.eq(measured.info.vd, null, 'a recorded load does not invent a missing run length');
    t.eq(measured.cells[8], '360');
    t.eq(measured.cells[10], 'Unknown');
    t.eq(measured.device.va, '360');
    t.eq(measured.device.traceLoadUnknown, undefined);
    await p.evaluate(() => traceClose());
  },

  'phone trace capture uses one column and touch-sized controls without horizontal overflow': async t => {
    const p = t.page;
    await p.setViewportSize({ width: 390, height: 844 });
    await t.open();
    const deviceId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceCreatePanel('PNL1'), circuitId = traceId(), deviceId = traceId();
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-PHONE', panelId, slot: '1', amps: '15', poles: 1,
        protection: 'unknown', protectionSource: 'unknown',
      };
      P.trace.devices[deviceId] = {
        id: deviceId, circuitId, type: 'receptacle', tag: 'OUT1',
        feed: { sourceType: 'panel', sourceId: panelId, conductors: [] },
        details: {}, photos: [], verified: false,
      };
      traceOpen();
      return deviceId;
    });
    await p.waitForSelector('#trace-app.trace-open');
    await p.evaluate(id => { document.querySelector(`.trace-device[data-device="${id}"]`).open = true; }, deviceId);
    const layout = await p.evaluate(() => {
      const root = document.querySelector('#trace-app');
      const sidebar = root.querySelector('.trace-sidebar'), circuits = root.querySelector('.trace-circuits');
      const form = root.querySelector(`form[data-trace-form="device"]`);
      const field = form.querySelector('[name="loadVA"]');
      const photo = form.querySelector('input[type="file"]');
      return {
        width: innerWidth,
        rootWidth: root.clientWidth,
        overflow: Math.max(root.scrollWidth, document.documentElement.scrollWidth) > innerWidth,
        display: getComputedStyle(root.querySelector('.trace-layout')).display,
        direction: getComputedStyle(root.querySelector('.trace-layout')).flexDirection,
        sidebarWidth: sidebar.getBoundingClientRect().width,
        circuitWidth: circuits.getBoundingClientRect().width,
        formColumns: getComputedStyle(form.querySelector('.trace-form-grid')).gridTemplateColumns.split(' ').length,
        inputHeight: field.getBoundingClientRect().height,
        buttonHeight: form.querySelector('button.primary').getBoundingClientRect().height,
        photo: { accept: photo.accept, capture: photo.getAttribute('capture'), multiple: photo.multiple },
      };
    });
    t.eq(layout.display, 'flex');
    t.eq(layout.direction, 'column');
    t.eq(layout.sidebarWidth, layout.circuitWidth);
    t.eq(layout.formColumns, 1);
    t.ok(layout.inputHeight >= 40 && layout.buttonHeight >= 40, `touch targets: ${JSON.stringify(layout)}`);
    t.eq(layout.photo, { accept: 'image/*', capture: 'environment', multiple: true });
    t.eq(layout.overflow, false, `viewport should not scroll horizontally: ${JSON.stringify(layout)}`);
    await p.evaluate(() => traceClose());
  },

  'floor-plan placement groups and filters traced devices by area and room': async t => {
    const p = t.page;
    await t.open();
    const deviceId = await p.evaluate(() => {
      ensureTraceProject(P);
      const panelId = traceId(), circuitId = traceId(), roomId = traceId();
      P.trace.panels[panelId] = { id: panelId, name: 'Main panel', tag: 'PNL1', nativeId: traceNewNativeId('panel', panelId) };
      P.trace.rooms[roomId] = { id: roomId, name: 'Bedroom', area: 'Upstairs' };
      P.trace.circuits[circuitId] = {
        id: circuitId, fn: 'CKT-FLOOR', panelId, slot: '1', amps: '15', poles: 1,
        protection: 'unknown', protectionSource: 'unknown', breakerId: traceNewNativeId('breaker', circuitId),
      };
      const id = traceId();
      P.trace.devices[id] = {
        id, nativeId: traceNewNativeId('device', id), circuitId, type: 'receptacle', roomId,
        location: 'North wall', tag: 'OUT1', feed: { sourceType: 'unknown', sourceId: '', conductors: [] },
        verified: false, details: {}, control: {},
      };
      traceEnsureNativeStubs(P);
      const levelId = uid();
      const floorRoom = { id: uid(), name: 'Bedroom', pts: [[0, 0], [100, 0], [100, 100], [0, 100]] };
      const level = { id: levelId, name: 'Upstairs', scale: 1, rooms: [floorRoom], places: [], shapes: [] };
      P.levels.push(level);
      traceLinkFloorRoom(level, floorRoom);
      const floorPage = newFloorPage(levelId, '1', 'Bedroom floor plan', 'level');
      P.pages.push(floorPage);
      curId = floorPage.id;
      sel.clear();
      render();
      return { nativeId: P.trace.devices[id].nativeId, roomId, levelId };
    });
    const group = p.locator('#props [data-fp-group]');
    await p.waitForSelector('#props [data-fp-filter]');
    t.ok((await group.first().textContent()).includes('Upstairs / Bedroom'));
    t.ok(await p.locator(`#props [data-fpplace="${deviceId.nativeId}"]`).count(), 'trace-native device is available before schematic generation');
    await p.fill('#props [data-fp-filter]', 'not a room');
    t.eq(await p.locator(`#props [data-fpplace="${deviceId.nativeId}"]`).isVisible(), false, 'search filters nonmatching devices');
    await p.fill('#props [data-fp-filter]', 'bedroom');
    t.eq(await p.locator(`#props [data-fpplace="${deviceId.nativeId}"]`).isVisible(), true, 'search restores matching floor/room group');
    await p.click(`#props [data-fpplace="${deviceId.nativeId}"]`);
    const placed = await p.evaluate(ids => {
      const level = P.levels.find(l => l.id === ids.levelId);
      const floorPage = P.pages.find(pg => pg.kind === 'floor' && pg.level === ids.levelId);
      const device = Object.values(P.trace.devices).find(d => d.nativeId === ids.nativeId);
      device.roomId = '';
      fpPlaceAt(floorPage, level, [50, 50]);
      return {
        count: level.places.filter(pl => pl.item === ids.nativeId).length,
        item: level.places.find(pl => pl.item === ids.nativeId).item,
        roomId: device.roomId,
      };
    }, deviceId);
    t.eq(placed, { count: 1, item: deviceId.nativeId, roomId: deviceId.roomId },
      'placing before schematic generation reuses one stable device and assigns its linked room');
    const linked = await p.evaluate(ids => {
      const level = P.levels.find(l => l.id === ids.levelId), floorRoom = level.rooms[0];
      const device = P.trace.devices[Object.keys(P.trace.devices).find(id => P.trace.devices[id].nativeId === ids.nativeId)];
      const sameRoom = floorRoom.traceRoomId === ids.roomId;
      traceEdit('room', ids.roomId, { name: 'Bedroom updated' });
      return [sameRoom, device.roomId === ids.roomId, floorRoom.name];
    }, deviceId);
    t.eq(linked, [true, true, 'Bedroom updated'], 'floor plans and trace reuse the same room identity and rename together');
  },
};
