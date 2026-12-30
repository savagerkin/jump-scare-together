const { app, BrowserWindow, ipcMain, globalShortcut, screen, session, clipboard } = require('electron');
const path = require('node:path');
const { io } = require('socket.io-client');
const { validSettings } = require('./settings.cjs');
const { serverOrigin, makeInvite, parseInvite } = require('./invites.cjs');
const { LocalHost, networkOrigins } = require('../server/local-host.cjs');
const { defaultServer } = require('./connection-defaults.cjs');
let control, overlay, socket, origin, armed = false, offset = 0, bestRtt = Infinity, playTimer, hideTimer, clockTimer, prepared;
let uploadToken, library = [];
let localHost, currentState = null, hostBusy = false, connecting = false;
function send(channel, data) { if (control && !control.isDestroyed()) control.webContents.send(channel, data); }
function hide() {
  clearTimeout(playTimer); clearTimeout(hideTimer); prepared = undefined;
  if (overlay && !overlay.isDestroyed()) { overlay.webContents.send('hide'); overlay.hide(); }
}
function disarm() { armed = false; hide(); socket?.emit('armed', false); send('armed', false); }
function disconnect() {
  disarm(); clearInterval(clockTimer);
  socket?.removeAllListeners(); socket?.disconnect(); socket = undefined;
  uploadToken = undefined; library = []; currentState = null; connecting = false; send('state', null);
  send('connection', { status: 'disconnected' });
}
function waitForConnection(timeout = 95000) {
  const pending = socket;
  if (pending?.connected) return Promise.resolve();
  if (!pending) return Promise.reject(Error('No server connection.'));
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); pending.off('connect', ready); pending.off('connect_error', failed); pending.off('disconnect', failed); };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(Error('Could not reach the server. It may still be waking up; try again, or check the invite address.')); };
    const timer = setTimeout(failed, timeout);
    pending.once('connect', ready); pending.once('connect_error', failed); pending.once('disconnect', failed);
  });
}
const preferences = { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false };
function lock(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
}
function syncClock() {
  const start = Date.now();
  socket?.timeout(3000).emit('clock', (error, serverTime) => {
    const rtt = Date.now() - start;
    if (!error && Number.isFinite(serverTime) && rtt <= bestRtt) { bestRtt = rtt; offset = serverTime - (start + rtt / 2); }
  });
}
app.whenReady().then(async () => {
  localHost = new LocalHost({ clipsDir: path.join(app.getPath('userData'), 'hosted-clips') });
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
  control = new BrowserWindow({ width: 1060, height: 800, minWidth: 800, minHeight: 650, backgroundColor: '#10121b', webPreferences: preferences });
  control.setMenuBarVisibility(false); lock(control);
  overlay = new BrowserWindow({ show: false, frame: false, transparent: true, focusable: false, resizable: false, skipTaskbar: true, backgroundColor: '#00000000', alwaysOnTop: true, webPreferences: { ...preferences, autoplayPolicy: 'no-user-gesture-required' } });
  overlay.setIgnoreMouseEvents(true);
  lock(overlay); overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.on('close', event => { if (!app.isQuitting) { event.preventDefault(); disarm(); } });
  overlay.webContents.on('render-process-gone', disarm);
  await overlay.loadFile(path.join(__dirname, 'overlay.html'));
  await control.loadFile(path.join(__dirname, 'index.html'));
  const shortcutAvailable = globalShortcut.register('CommandOrControl+Shift+Escape', disarm);
  if (!shortcutAvailable) send('notice', 'Global stop shortcut unavailable. Use Stop session in the control window.');
  control.on('closed', () => app.quit());
});
app.on('before-quit', event => {
  if (app.isQuitting) return;
  app.isQuitting = true; disconnect(); globalShortcut.unregisterAll();
  if (localHost?.status().active || hostBusy) {
    event.preventDefault();
    localHost.stop().finally(() => app.quit());
  }
});
async function handleCommand(event, action, data) {
  if (event.sender !== control?.webContents) return { error: 'Invalid sender.' };
  if (action === 'connection-defaults') return { server: defaultServer() };
  if (action === 'connect-default') {
    if (socket || localHost.status().active) return { ok: true };
    return handleCommand(event, 'connect', { url: defaultServer() });
  }
  if (action === 'create-online') {
    if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 32) return { error: 'Enter your name first (1–32 characters).' };
    const connected = await ensureOnlineConnection(event);
    if (connected.error) return connected;
    return handleCommand(event, 'join', { name: data.name, code: '' });
  }
  if (action === 'hosting-status') return localHost.status();
  if (action === 'host-lobby') {
    if (hostBusy) return { error: 'Hosting is already starting. Please wait.' };
    if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 32) return { error: 'Enter your name first (1–32 characters).' };
    hostBusy = true;
    try {
      const hosting = await localHost.start(data.port ?? 3000);
      send('hosting', hosting);
      const connected = await handleCommand(event, 'connect', { url: `http://127.0.0.1:${hosting.port}` });
      if (connected.error) throw Error(connected.error);
      await waitForConnection();
      const joined = await handleCommand(event, 'join', { name: data.name, code: '' });
      if (joined.error) throw Error(joined.error);
      return { ok: true, hosting };
    } catch (error) {
      disconnect(); await localHost.stop(); send('hosting', localHost.status());
      return { error: error.message };
    } finally { hostBusy = false; }
  }
  if (action === 'stop-hosting') {
    if (hostBusy) return { error: 'Please wait until hosting finishes starting.' };
    if (localHost.status().active) disconnect();
    const hosting = await localHost.stop(); send('hosting', hosting); return { ok: true };
  }
  if (action === 'join-invite') {
    if (localHost.status().active) return { error: 'Stop hosting on this computer before joining another server.' };
    try {
      const invite = parseInvite(data?.invite);
      if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 32) throw Error('Enter your name first (1–32 characters).');
      if (invite.server === defaultServer()) {
        const connected = await ensureOnlineConnection(event);
        if (connected.error) return connected;
      } else {
        const connected = await handleCommand(event, 'connect', { url: invite.server });
        if (connected.error) return connected;
        await waitForConnection();
      }
      return await handleCommand(event, 'join', { name: data.name, code: invite.code });
    } catch (error) { return { error: error.message }; }
  }
  if (action === 'get-invite' || action === 'copy-invite') {
    if (!socket?.connected || !currentState) return { error: 'Create or join a lobby first.' };
    try {
      const hosted = localHost.status();
      const url = new URL(origin);
      const origins = hosted.active ? hosted.origins :
        (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) ? networkOrigins(Number(url.port || 80)) : [{ label: 'Connected server', url: origin }]);
      const address = serverOrigin(data?.address || origins[0].url);
      const invite = makeInvite(address, currentState.code);
      if (action === 'copy-invite') clipboard.writeText(invite);
      return { ok: true, invite, address, room: currentState.code, origins };
    } catch (error) { return { error: error.message }; }
  }
  if (action === 'connect') {
    let url;
    try { url = new URL(serverOrigin(data?.url)); }
    catch { return { error: 'Enter a server origin, such as http://localhost:3000.' }; }
    const hosted = localHost.status();
    if (hosted.active && url.origin !== `http://127.0.0.1:${hosted.port}`) return { error: 'Stop hosting before connecting to another server.' };
    disconnect(); origin = url.origin; bestRtt = Infinity; offset = 0;
    connecting = true; send('connection', { status: 'connecting', server: origin });
    send('notice', 'Connecting to the server… the first connection may take a minute.');
    socket = io(origin, { reconnection: false, timeout: 90000, transports: ['websocket'] });
    socket.on('connect', () => { connecting = false; syncClock(); clockTimer = setInterval(syncClock, 10000); send('connection', { status: 'connected', server: origin }); send('notice', 'Connected. Enter your name, then create a lobby or join by invite.'); });
    socket.on('connect_error', e => { connecting = false; send('connection', { status: 'error', server: origin }); send('notice', `Connection failed: ${e.message}. Try creating a lobby again.`); });
    socket.on('disconnect', () => { connecting = false; disarm(); clearInterval(clockTimer); currentState = null; send('state', null); send('connection', { status: 'disconnected' }); send('notice', 'Disconnected. Create a lobby or join by invite to reconnect.'); });
    socket.on('state', state => { library = state.clips; currentState = { ...state, self: socket.id }; send('state', currentState); });
    socket.on('upload-access', token => { uploadToken = token; });
    socket.on('library', clips => { library = clips; send('library', clips); });
    socket.on('notice', message => send('notice', message));
    socket.on('cancel', hide);
    socket.on('prepare', event => {
      if (!armed || !event || typeof event.id !== 'string' || typeof event.clip !== 'string' || !/^[\w .()-]+\.mp4$/i.test(event.clip)) return;
      if (!validSettings({ chance: 1, clip: event.clip, effect: event.effect })) { disarm(); return; }
      hide(); prepared = event.id;
      overlay.webContents.send('prepare', { id: event.id, effect: event.effect, url: `${origin}/clips/${encodeURIComponent(event.clip)}` });
    });
    socket.on('play', event => {
      if (!armed || event?.id !== prepared || !Number.isFinite(event.at)) return;
      const delay = event.at - (Date.now() + offset);
      if (delay < -500 || delay > 10000) { disarm(); return; }
      playTimer = setTimeout(() => {
        if (!armed) return;
        overlay.setBounds(screen.getPrimaryDisplay().bounds); overlay.showInactive();
        overlay.webContents.send('play'); hideTimer = setTimeout(hide, 15000);
      }, Math.max(0, delay));
    });
    return { ok: true };
  }
  if (action === 'volume') { overlay.webContents.send('volume', Math.max(0, Math.min(0.7, Number(data) || 0))); return { ok: true }; }
  if (action === 'arm') { if (!socket?.connected) return { error: 'Connect and join a lobby first.' }; armed = data === true; if (!armed) hide(); socket.emit('armed', armed); send('armed', armed); return { ok: true }; }
  if (action === 'disconnect') { disconnect(); return { ok: true }; }
  if (action === 'clip-url') {
    if (!socket?.connected || typeof data !== 'string' || !library.includes(data)) return { error: 'Select a clip from the connected server.' };
    return { url: `${origin}/clips/${encodeURIComponent(data)}` };
  }
  if (action === 'upload-clip') {
    if (!socket?.connected || !uploadToken) return { error: 'Connect and create a lobby before uploading.' };
    if (!data || typeof data.name !== 'string' || !/\.mp4$/i.test(data.name) || !(data.bytes instanceof ArrayBuffer) || data.bytes.byteLength < 12 || data.bytes.byteLength > 50 * 1024 * 1024 || !Number.isFinite(data.duration) || data.duration <= 0 || data.duration > 15) return { error: 'Choose a playable MP4, up to 15 seconds and 50 MB.' };
    const currentSocket = socket;
    const currentOrigin = origin;
    try {
      const response = await fetch(`${currentOrigin}/api/clips`, { method: 'POST', headers: { authorization: `Bearer ${uploadToken}`, 'content-type': 'video/mp4', 'x-clip-name': encodeURIComponent(data.name) }, body: Buffer.from(data.bytes), signal: AbortSignal.timeout(120000), redirect: 'error' });
      const result = await response.json();
      if (socket !== currentSocket || !currentSocket.connected) return { error: 'Connection changed during upload. Reconnect to check the library.' };
      return result;
    } catch { return { error: 'Upload failed. Check the server connection and try again.' }; }
  }
  if (!socket?.connected) return { error: 'Connect to a server first.' };
  if (!['join', 'configure', 'start', 'stop', 'leave'].includes(action)) return { error: 'Unknown action.' };
  if (action === 'leave') { disarm(); socket.emit('leave'); currentState = null; send('state', null); return { ok: true }; }
  if (action === 'stop') { socket.emit('stop'); hide(); return { ok: true }; }
  if (action === 'join') disarm();
  return new Promise(resolve => socket.timeout(5000).emit(action, data, (error, response) => resolve(error ? { error: 'Server did not respond.' } : response)));
}
async function ensureOnlineConnection(event) {
  if (localHost.status().active) return { error: 'Stop local hosting before creating or joining an online lobby.' };
  try {
    const target = defaultServer();
    if (origin !== target || !socket || (!socket.connected && !connecting)) {
      const result = await handleCommand(event, 'connect', { url: target });
      if (result.error) return result;
    }
    await waitForConnection();
    return { ok: true };
  } catch (error) { return { error: error.message }; }
}
ipcMain.handle('command', handleCommand);
ipcMain.on('overlay', (event, data) => {
  if (event.sender !== overlay?.webContents) return;
  if (data?.type === 'ready' && armed && data.id === prepared) socket?.emit('ready', data.id);
  if (data?.type === 'ended') hide();
  if (data?.type === 'stop') disarm();
  if (data?.type === 'error') { send('notice', 'Clip failed to load or play. Use an MP4 of 15 seconds or less.'); disarm(); }
});
