const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io } = require('socket.io-client');
const { LocalHost, networkOrigins } = require('../server/local-host.cjs');
const { makeInvite, parseInvite, serverOrigin } = require('../client/invites.cjs');
function once(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`Timed out: ${event}`)), 2500);
    socket.once(event, data => { clearTimeout(timer); resolve(data); });
  });
}
test('invite round trip includes the server address and lobby code', () => {
  for (const address of ['http://192.168.1.5:3000', 'http://100.100.10.5:3333', 'https://nightshift.example']) {
    const invite = makeInvite(address, 'ABC123');
    assert.deepEqual(parseInvite(` ${invite} `), { server: address, code: 'ABC123' });
  }
});
test('invite validation rejects unsupported origins, malformed payloads and short codes', () => {
  for (const origin of ['file:///C:/test', 'javascript:alert(1)', 'https://user:pass@example.com', 'https://example.com/path', 'https://example.com?token=abc']) assert.throws(() => serverOrigin(origin));
  for (const invite of ['ABC123', 'NS2.invalid', 'NS1.!', `NS1.${Buffer.from('{"s":"file:///test","c":"ABC123"}').toString('base64url')}`, 'x'.repeat(3000)]) assert.throws(() => parseInvite(invite));
  assert.throws(() => makeInvite('http://localhost:3000', 'short'));
});
test('network choices include LAN/VPN IPv4 addresses and exclude loopback and duplicates', () => {
  const choices = networkOrigins(3000, {
    loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
    WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.8' }, { family: 'IPv6', internal: false, address: '::1' }],
    VPN: [{ family: 4, internal: false, address: '100.100.1.2' }, { family: 4, internal: false, address: '192.168.1.8' }]
  });
  assert.deepEqual(choices.map(c => c.url), ['http://192.168.1.8:3000', 'http://100.100.1.2:3000']);
  assert.equal(networkOrigins(8000, {})[0].url, 'http://127.0.0.1:8000');
});
test('embedded host serves clients, stops sockets, releases its port and keeps clips on restart', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nightshift-host-'));
  const host = new LocalHost({ clipsDir: dir });
  let guest;
  t.after(async () => { guest?.disconnect(); await host.stop(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(host.status().active, false);
  const [first, second] = await Promise.all([host.start(0), host.start(0)]);
  assert.equal(first.port, second.port); assert.equal(first.active, true);
  const origin = `http://127.0.0.1:${first.port}`;
  assert.equal((await (await fetch(`${origin}/health`)).json()).ok, true);
  guest = io(origin, { transports: ['websocket'], reconnection: false }); await once(guest, 'connect');
  const state = once(guest, 'state'); await new Promise(resolve => guest.emit('join', { name: 'Friend' }, resolve));
  assert.equal((await state).players[0].name, 'Friend');
  writeFileSync(path.join(dir, 'saved.mp4'), 'saved clip fixture');
  const disconnected = once(guest, 'disconnect'); await host.stop(); await disconnected;
  assert.equal(host.status().active, false);
  await host.start(first.port);
  assert.equal(await (await fetch(`${origin}/clips/saved.mp4`)).text(), 'saved clip fixture');
});
test('busy ports give a recoverable error and invalid ports are rejected', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nightshift-port-'));
  const host = new LocalHost({ clipsDir: dir }), occupied = createServer();
  await new Promise(resolve => occupied.listen(0, '0.0.0.0', resolve));
  t.after(async () => { await host.stop(); await new Promise(resolve => occupied.close(resolve)); rmSync(dir, { recursive: true, force: true }); });
  await assert.rejects(host.start(occupied.address().port), /already in use/);
  assert.equal(host.status().active, false);
  await assert.rejects(host.start(-1), /port/);
  assert.equal((await host.start(0)).active, true);
});
