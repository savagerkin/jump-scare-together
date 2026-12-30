const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, readdirSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io } = require('socket.io-client');
const { createLobbyServer } = require('../server/index.cjs');
const fixture = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
function once(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`Timed out: ${event}`)), 2500);
    socket.once(event, data => { clearTimeout(timer); resolve(data); });
  });
}
function request(s, event, data) { return new Promise(resolve => s.emit(event, data, resolve)); }
async function setup(t, options = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nightshift-upload-'));
  const server = createLobbyServer({ clipsDir: dir, ...options });
  await new Promise(resolve => server.http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.http.address().port}`, sockets = [];
  t.after(async () => { sockets.forEach(s => s.disconnect()); await server.close(); rmSync(dir, { recursive: true, force: true }); });
  async function connect() {
    const socket = io(origin, { transports: ['websocket'], reconnection: false }); sockets.push(socket);
    const token = once(socket, 'upload-access'); await once(socket, 'connect');
    return { socket, token: await token };
  }
  const host = await connect();
  const state = once(host.socket, 'state'); await request(host.socket, 'join', { name: 'Host' });
  const { code } = await state;
  const guest = await connect(); await request(guest.socket, 'join', { name: 'Guest', code });
  const upload = (token, body = fixture, name = 'My clip!.mp4') => fetch(`${origin}/api/clips`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-clip-name': encodeURIComponent(name), 'content-type': 'video/mp4' }, body });
  return { host, guest, server, origin, upload, dir };
}
test('uploads require a lobby host and reject unsafe names, size and container headers', async t => {
  const { host, guest, upload, dir } = await setup(t, { maxUploadBytes: 64 });
  assert.equal((await upload('invalid')).status, 403);
  assert.equal((await upload(guest.token)).status, 403);
  assert.equal((await upload(host.token, fixture, '../outside.mp4')).status, 400);
  assert.equal((await upload(host.token, Buffer.alloc(100))).status, 413);
  assert.equal((await upload(host.token, Buffer.alloc(24))).status, 400);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(readdirSync(dir), []);
});
test('upload broadcasts library changes, sanitizes names, serves media and avoids overwrite', async t => {
  const { host, guest, upload, origin } = await setup(t);
  const h = once(host.socket, 'library'), g = once(guest.socket, 'library');
  const result = await upload(host.token); assert.equal(result.status, 201);
  const { clip } = await result.json(); assert.match(clip, /^My clip_-[\da-f-]+\.mp4$/);
  assert.deepEqual(await h, [clip]); assert.deepEqual(await g, [clip]);
  const media = await fetch(`${origin}/clips/${encodeURIComponent(clip)}`);
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), fixture);
  assert.equal(media.headers.get('access-control-allow-origin'), '*');
  const second = await (await upload(host.token)).json(); assert.notEqual(second.clip, clip);
});
test('uploads stop at quota and are blocked during a live session', async t => {
  const { host, guest, upload } = await setup(t, { maxLibraryBytes: fixture.length + 1 });
  assert.equal((await upload(host.token)).status, 201);
  assert.equal((await upload(host.token)).status, 413);
  host.socket.emit('armed', true); guest.socket.emit('armed', true);
  await new Promise(resolve => guest.socket.emit('clock', resolve));
  assert.equal((await request(host.socket, 'start', {})).ok, true);
  assert.equal((await upload(host.token)).status, 409);
});
test('disconnect revokes upload access', async t => {
  const { host, server, upload } = await setup(t);
  const disconnected = once(server.io.sockets.sockets.get(host.socket.id), 'disconnect');
  host.socket.disconnect(); await disconnected;
  assert.equal((await upload(host.token)).status, 403);
});
