const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createLobbyServer } = require('../server/index.cjs');
const { io } = require('socket.io-client');
const { makeInvite, parseInvite } = require('../client/invites.cjs');
const dir = mkdtempSync(path.join(os.tmpdir(), 'nightshift-smoke-'));
const profile = path.join(dir, 'profile'); mkdirSync(profile);
app.setPath('userData', profile);
const server = createLobbyServer({ clipsDir: dir });
const serverReady = new Promise(resolve => server.http.listen(0, '127.0.0.1', () => {
  process.env.NIGHTSHIFT_SERVER_URL = 'http://127.0.0.1:' + server.http.address().port;
  require('../client/main.cjs');
  resolve();
}));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn) {
  for (let i = 0; i < 80; i++) { const result = await fn(); if (result) return result; await delay(100); }
  throw Error('Timed out waiting for Electron UI');
}
app.whenReady().then(async () => {
  let exitCode = 0;
  let guest, cloudHost;
  let run;
  try {
    await serverReady;
    const window = await waitFor(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html') && !w.webContents.isLoading()));
    run = script => window.webContents.executeJavaScript(script);
    assert.equal(await run('document.title'), 'Nightshift');
    const url = `http://127.0.0.1:${server.http.address().port}`;
    await waitFor(() => run("document.querySelector('#status').textContent === 'ONLINE'"));
    assert.equal(await run("document.querySelector('#url').value"), url);
    await run("document.querySelector('#createOnline').click()");
    await waitFor(() => run("document.querySelector('#notice').textContent.includes('Enter your name first')"));
    assert.equal(await run("document.querySelector('#lobby').textContent"), 'No lobby yet');
    await run("document.querySelector('#name').value = 'Smoke tester'; document.querySelector('#createOnline').click()");
    await waitFor(() => run("document.querySelector('#lobby').textContent.startsWith('Lobby ')"));
    assert.equal(await run("document.querySelectorAll('#players li').length"), 1);
    await run("nightshift.command('arm', true)");
    await waitFor(() => run("document.querySelector('#armed').checked"));
    assert.match((await run("nightshift.command('start', {})")).error, /MP4/);
    if (process.env.NIGHTSHIFT_TEST_CLIP) {
      const base64 = readFileSync(process.env.NIGHTSHIFT_TEST_CLIP).toString('base64');
      await run(`(() => {
        const bytes = Uint8Array.from(atob(${JSON.stringify(base64)}), c => c.charCodeAt(0));
        const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'my-green-screen.mp4', {type:'video/mp4'}));
        document.querySelector('#file').files = transfer.files;
        document.querySelector('#file').dispatchEvent(new Event('change'));
      })()`);
      await waitFor(() => run("!document.querySelector('#previewPlay').disabled && document.querySelector('#previewEmpty').hidden"));
      assert.equal(await run("document.querySelector('#editorVideo').muted"), true);
      if (process.env.NIGHTSHIFT_TEST_GREEN === '1') {
        const sample = (x, y) => run(`Array.from(document.querySelector('#editorCanvas').getContext('2d').getImageData(${x},${y},1,1).data)`);
        assert.equal((await sample(480, 351))[3], 255);
        assert.equal((await sample(300, 250))[3], 0);
        await run("document.querySelector('#keyEnabled').checked = false; document.querySelector('#keyEnabled').dispatchEvent(new Event('input'))");
        assert.equal((await sample(300, 250))[3], 255);
        await run("document.querySelector('#keyEnabled').checked = true; document.querySelector('#keyEnabled').dispatchEvent(new Event('input'))");
        assert.equal((await sample(550, 351))[3], 0);
        await run("document.querySelector('#width').value = 70; document.querySelector('#width').dispatchEvent(new Event('input'))");
        assert.equal((await sample(550, 351))[3], 255);
        await run("nightshift.command('arm', true)"); await delay(150);
        assert.equal(await run("document.querySelector('#width').value"), '70');
        await run("document.querySelector('#width').value = 40; document.querySelector('#width').dispatchEvent(new Event('input'))");
      }
      await run("document.querySelector('#previewPlay').click()");
      await waitFor(() => run("!document.querySelector('#editorVideo').paused"));
      await run("document.querySelector('#previewPlay').click(); document.querySelector('#previewSeek').value = 500; document.querySelector('#previewSeek').dispatchEvent(new Event('input'))");
      await waitFor(() => run("Math.abs(document.querySelector('#editorVideo').currentTime - document.querySelector('#editorVideo').duration / 2) < .1"));
      await run("document.querySelector('#upload').click()");
      await waitFor(() => run("document.querySelector('#uploadStatus').textContent.startsWith('Uploaded ' )"));
      assert.equal(await run("document.querySelector('#clips').value.startsWith('my-green-screen-')"), true);
      await run("document.querySelector('#save').click()");
      await waitFor(() => run("document.querySelector('#notice').textContent.startsWith('Settings saved.')"));
      await run("document.querySelector('#previewClip').dispatchEvent(new Event('change'))");
      await waitFor(() => run("document.querySelector('#editorVideo').src.startsWith('http:') && !document.querySelector('#previewPlay').disabled && document.querySelector('#previewEmpty').hidden"));
      if (process.env.NIGHTSHIFT_TEST_SCREENSHOT) {
        window.setSize(1160, 1000); await delay(200);
        writeFileSync(process.env.NIGHTSHIFT_TEST_SCREENSHOT, (await window.webContents.capturePage()).toPNG());
      }
      console.log('Editor smoke passed: local MP4, muted live keying, paused adjustments, preserved drafts, play/scrub, upload and server preview.');
      assert.equal((await run("nightshift.command('start', {preview:true})")).ok, true);
      const overlay = await waitFor(() => BrowserWindow.getAllWindows().find(w => w !== window && w.isVisible()));
      await waitFor(() => overlay.webContents.executeJavaScript("!document.querySelector('video').paused"));
      assert.equal(overlay.isFocusable(), false);
      const pixels = await waitFor(() => overlay.webContents.executeJavaScript(`(() => {
        const c = document.querySelector('canvas'), ctx = c.getContext('2d');
        const center = ctx.getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
        if (!center[3]) return null;
        return { center: [...center], corner: [...ctx.getImageData(0,0,1,1).data], width: c.style.width };
      })()`));
      assert.equal(pixels.width, '40vw');
      if (process.env.NIGHTSHIFT_TEST_GREEN === '1') {
        assert.equal(pixels.corner[3], 0); assert.ok(pixels.center[0] > 200); assert.equal(pixels.center[3], 255);
      }
      await waitFor(() => !overlay.isVisible());
      console.log('Media smoke passed: MP4 preload, scheduled overlay, playback and automatic hide.');
    }
    await run("nightshift.command('leave')");
    await waitFor(() => run("!document.querySelector('#armed').checked"));
    await run("document.querySelector('#name').value = 'Desktop host'; document.querySelector('#hostPort').value = 0; document.querySelector('#host').click()");
    await waitFor(() => run("!document.querySelector('#hostingPanel').hidden && document.querySelector('#shareInvite').value.startsWith('NS1.') && !document.querySelector('#stopHosting').disabled"));
    const hosting = await run("nightshift.command('hosting-status')");
    assert.equal(hosting.active, true);
    const hostedOrigin = `http://127.0.0.1:${hosting.port}`;
    const shared = await run(`nightshift.command('get-invite', {address: ${JSON.stringify(hostedOrigin)}})`);
    const invite = parseInvite(shared.invite);
    assert.equal(invite.server, hostedOrigin);
    assert.match((await run(`nightshift.command('join-invite', {name:'Test',invite:${JSON.stringify(shared.invite)}})`)).error, /Stop hosting/);
    guest = io(invite.server, { transports: ['websocket'], reconnection: false });
    await new Promise((resolve, reject) => { guest.once('connect', resolve); guest.once('connect_error', reject); });
    assert.equal((await new Promise(resolve => guest.emit('join', { name: 'Joining friend', code: invite.code }, resolve))).ok, true);
    await waitFor(() => run("document.querySelectorAll('#players li').length === 2"));
    if (process.env.NIGHTSHIFT_TEST_CLIP) {
      await waitFor(() => run("!document.querySelector('#upload').disabled"));
      await run("document.querySelector('#upload').click()");
      await waitFor(() => run("document.querySelector('#uploadStatus').textContent.startsWith('Uploaded ') && !document.querySelector('#file').disabled"));
      assert.equal(readdirSync(path.join(profile, 'hosted-clips')).filter(name => name.endsWith('.mp4')).length, 1);
    }
    const disconnected = new Promise(resolve => guest.once('disconnect', resolve));
    await run("document.querySelector('#stopHosting').click()"); await disconnected;
    await waitFor(() => run("document.querySelector('#hostingPanel').hidden && !document.querySelector('#host').disabled"));
    assert.equal((await run("nightshift.command('hosting-status')")).active, false);
    // Simulate a deployed/shared server with the independent fixture server.
    cloudHost = io(url, { transports: ['websocket'], reconnection: false });
    await new Promise((resolve, reject) => { cloudHost.once('connect', resolve); cloudHost.once('connect_error', reject); });
    const cloudState = new Promise(resolve => cloudHost.once('state', resolve));
    await new Promise(resolve => cloudHost.emit('join', { name: 'Cloud host' }, resolve));
    const cloud = await cloudState;
    const cloudInvite = makeInvite(url, cloud.code);
    await run(`document.querySelector('#invite').value = ${JSON.stringify(cloudInvite)}; document.querySelector('#joinInvite').click()`);
    await waitFor(() => run(`document.querySelector('#lobby').textContent === ${JSON.stringify(`Lobby ${cloud.code}`)} && document.querySelectorAll('#players li').length === 2`));
    assert.equal((await run("nightshift.command('hosting-status')")).active, false);
    await run("nightshift.command('disconnect')");
    await waitFor(() => run("document.querySelector('#status').textContent === 'OFFLINE'"));
    await run("document.querySelector('#createOnline').click()");
    await waitFor(() => run("document.querySelector('#lobby').textContent.startsWith('Lobby ') && document.querySelectorAll('#players li').length === 1"));
    const retriedInvite = await run("nightshift.command('get-invite')");
    assert.equal(new URL(parseInvite(retriedInvite.invite).server).port, new URL(url).port);
    console.log('Hosting smoke passed: in-app server, invite creation, friend join, upload to hosted storage, clean stop and joining another server by invite.');
    console.log('Electron smoke passed: automatic default connection, one-click online lobby, name validation, IPC, consent and invite joining.');
  } catch (error) { console.error(error); exitCode = 1; }
  finally {
    guest?.disconnect(); cloudHost?.disconnect();
    if (run) await run("nightshift.command('stop-hosting')").catch(() => {});
    await server.close(); app.exit(exitCode);
  }
});
