const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io } = require('socket.io-client');
const { createLobbyServer } = require('../server/index.cjs');
const { defaults } = require('../client/settings.cjs');
function once(socket, event) {
  return new Promise((resolve, reject) => {
    const handler = value => { clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => { socket.off(event, handler); reject(Error(`Timed out: ${event}`)); }, 3000);
    socket.once(event, handler);
  });
}
const request = (socket, event, data) => new Promise((resolve, reject) => {
  const ack = (err, response) => err ? reject(err) : resolve(response);
  if (event === 'clock') socket.timeout(1500).emit(event, ack);
  else socket.timeout(1500).emit(event, data, ack);
});
async function setup(t, options = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nightshift-test-'));
  writeFileSync(path.join(dir, 'test.mp4'), 'fixture: clients simulate readiness; not a playable video');
  const server = createLobbyServer({ clipsDir: dir, ...options });
  await new Promise(resolve => server.http.listen(0, '127.0.0.1', resolve));
  const sockets = [];
  t.after(async () => { sockets.forEach(s => s.disconnect()); await server.close(); rmSync(dir, { recursive: true, force: true }); });
  async function connect() {
    const s = io(`http://127.0.0.1:${server.http.address().port}`, { transports: ['websocket'], reconnection: false });
    sockets.push(s); await once(s, 'connect'); return s;
  }
  const host = await connect();
  const state = once(host, 'state'); await request(host, 'join', { name: 'Host' });
  const { code } = await state;
  const guest = await connect(); await request(guest, 'join', { name: 'Guest', code });
  return { host, guest, server, code };
}
test('host permissions, validation, explicit consent and identical scheduled events', async t => {
  const { host, guest } = await setup(t);
  assert.match((await request(guest, 'configure', defaults)).error, /host/);
  assert.match((await request(host, 'configure', { ...defaults, chance: 0 })).error, /denominator/);
  assert.equal((await request(host, 'configure', { ...defaults, chance: 9000 })).ok, true);
  assert.match((await request(host, 'start', {})).error, /everyone/);
  host.emit('armed', true); guest.emit('armed', true);
  await request(guest, 'clock');
  const a = once(host, 'prepare'), b = once(guest, 'prepare');
  assert.equal((await request(host, 'start', { preview: true })).ok, true);
  const [first, second] = await Promise.all([a, b]); assert.deepEqual(first, second);
  assert.deepEqual(first.effect, defaults.effect);
  let prematurelyPlayed = false;
  const listener = () => { prematurelyPlayed = true; }; host.on('play', listener);
  host.emit('ready', first.id); await request(host, 'clock');
  assert.equal(prematurelyPlayed, false); host.off('play', listener);
  const pa = once(host, 'play'), pb = once(guest, 'play'); guest.emit('ready', first.id);
  const [playA, playB] = await Promise.all([pa, pb]);
  assert.deepEqual(playA, playB); assert.equal(playA.id, first.id); assert.ok(playA.at > Date.now());
  const cancellation = once(host, 'cancel'); guest.emit('armed', false); await cancellation;
});
test('readiness timeout stops session', async t => {
  const { host, guest, server, code } = await setup(t, { preparationMs: 80 });
  host.emit('armed', true); guest.emit('armed', true); await request(guest, 'clock');
  const notice = once(host, 'notice'); await request(host, 'start', { preview: true });
  assert.match(await notice, /could not load/); assert.equal(server.rooms.get(code).running, false);
});
test('host disconnect transfers ownership and cancels pending playback', async t => {
  const { host, guest, server, code } = await setup(t);
  const state = once(guest, 'state'); host.disconnect(); await state;
  assert.equal(server.rooms.get(code).host, guest.id); assert.equal(server.rooms.get(code).running, false);
});
test('one-in-X scheduler rolls once per tick and only triggers on a winning roll', async t => {
  const rolls = [8, 4, 0]; let calls = 0;
  const { host, guest } = await setup(t, { tickMs: 20, roll: denominator => {
    assert.equal(denominator, 9000); calls++; return rolls.shift();
  } });
  host.emit('armed', true); guest.emit('armed', true); await request(guest, 'clock');
  const prepared = once(host, 'prepare'); await request(host, 'start', { preview: false });
  await prepared; assert.equal(calls, 3);
});
