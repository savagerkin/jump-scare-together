const express = require('express');
const { createServer } = require('node:http');
const { randomBytes, randomInt, randomUUID } = require('node:crypto');
const { readdirSync, mkdirSync, createWriteStream } = require('node:fs');
const { open, rename, unlink, stat } = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');
const { Server } = require('socket.io');
const { defaults, validSettings } = require('../client/settings.cjs');

function createLobbyServer({ clipsDir = path.join(__dirname, '../clips'), preparationMs = 15000, leadMs = 2500, tickMs = 1000, roll = randomInt, maxUploadBytes = 50 * 1024 * 1024, maxLibraryBytes = 1024 * 1024 * 1024 } = {}) {
  mkdirSync(clipsDir, { recursive: true });
  const app = express();
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 16384 });
  const rooms = new Map();
  const uploadTokens = new Map();
  let uploading = false;
  const clips = () => readdirSync(clipsDir).filter(x => /^[\w .()-]+\.mp4$/i.test(x)).sort();
  app.get('/health', (_, res) => res.json({ ok: true }));
  app.use('/clips', (_, res, next) => { res.set('Access-Control-Allow-Origin', '*'); next(); }, express.static(clipsDir, { dotfiles: 'deny', index: false }));
  app.post('/api/clips', async (req, res) => {
    const socketId = uploadTokens.get(req.headers.authorization?.replace(/^Bearer /, ''));
    const room = [...rooms.values()].find(r => r.host === socketId);
    if (!socketId || !room) return res.status(403).json({ error: 'Only a connected lobby host can upload clips.' });
    if (room.running) return res.status(409).json({ error: 'Stop the session before uploading.' });
    if (uploading) return res.status(409).json({ error: 'Another upload is in progress. Try again shortly.' });
    const size = Number(req.headers['content-length']);
    if (!Number.isInteger(size) || size < 12 || size > maxUploadBytes) return res.status(413).json({ error: 'Choose an MP4 up to 50 MB.' });
    let original;
    try { original = decodeURIComponent(req.headers['x-clip-name'] || ''); } catch { original = ''; }
    if (!original || original.length > 200 || !/\.mp4$/i.test(original) || /[/\\]/.test(original)) return res.status(400).json({ error: 'Choose an MP4 filename without folder paths.' });
    uploading = true;
    const temporary = path.join(clipsDir, `.upload-${randomUUID()}`);
    try {
      const names = clips();
      const total = (await Promise.all(names.map(name => stat(path.join(clipsDir, name))))).reduce((sum, s) => sum + s.size, 0);
      if (names.length >= 200 || total + size > maxLibraryBytes) return res.status(413).json({ error: 'Server library is full (200 clips or 1 GB). Remove unused clips on the server.' });
      let received = 0;
      const limit = new Transform({ transform(chunk, _, callback) {
        received += chunk.length;
        callback(received > maxUploadBytes ? Error('Upload exceeds the size limit.') : null, chunk);
      } });
      req.setTimeout(120000, () => req.destroy());
      await pipeline(req, limit, createWriteStream(temporary, { flags: 'wx' }));
      const file = await open(temporary, 'r');
      const header = Buffer.alloc(12);
      try { await file.read(header, 0, 12, 0); } finally { await file.close(); }
      if (received !== size || header.toString('ascii', 4, 8) !== 'ftyp') return res.status(400).json({ error: 'This file does not look like an MP4 container.' });
      if (!io.sockets.sockets.has(socketId) || rooms.get(room.code)?.host !== socketId || room.running) return res.status(409).json({ error: 'Lobby changed during upload. Try again.' });
      const base = original.slice(0, -4).replace(/[^\w .()-]/g, '_').replace(/^\.+/, '').trim().slice(0, 70) || 'clip';
      const filename = `${base}-${randomUUID()}.mp4`;
      await rename(temporary, path.join(clipsDir, filename));
      io.emit('library', clips());
      res.status(201).json({ ok: true, clip: filename });
    } catch (error) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: 'Upload failed. Check the file and server storage, then try again.' });
    } finally { uploading = false; await unlink(temporary).catch(() => {}); }
  });
  function publish(r) {
    io.to(r.code).emit('state', { code: r.code, host: r.host, running: r.running,
      settings: r.settings, players: [...r.players].map(([id, p]) => ({ id, ...p })), clips: clips() });
  }
  function cancel(r) {
    clearTimeout(r.timer); clearTimeout(r.deadline); r.pending = null; r.running = false;
    io.to(r.code).emit('cancel'); publish(r);
  }
  function schedule(r) {
    r.timer = setTimeout(() => {
      if (!r.running) return;
      if (roll(r.settings.chance) === 0) prepare(r);
      else schedule(r);
    }, tickMs);
  }
  function prepare(r) {
    if (!r.running) return;
    const available = clips();
    const clip = r.settings.clip === '*' ? available[randomInt(Math.max(1, available.length))] : r.settings.clip;
    if (!available.includes(clip) || [...r.players.values()].some(p => !p.armed)) return cancel(r);
    const event = { id: randomUUID(), clip, effect: r.settings.effect };
    r.pending = { ...event, ready: new Set() };
    io.to(r.code).emit('prepare', event);
    r.deadline = setTimeout(() => { io.to(r.code).emit('notice', 'A player could not load the clip. Session stopped.'); cancel(r); }, preparationMs);
  }
  io.on('connection', socket => {
    const token = randomBytes(32).toString('hex');
    uploadTokens.set(token, socket.id);
    socket.emit('upload-access', token);
    let room;
    const respond = (ack, result) => { if (typeof ack === 'function') ack(result); };
    const leave = () => {
      if (!room) return;
      const r = room; room = undefined; socket.leave(r.code); r.players.delete(socket.id);
      cancel(r);
      if (!r.players.size) rooms.delete(r.code);
      else { if (r.host === socket.id) r.host = r.players.keys().next().value; publish(r); }
    };
    socket.on('clock', ack => respond(ack, Date.now()));
    socket.on('join', (data, ack) => {
      if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 32) return respond(ack, { error: 'Enter a name (1–32 characters).' });
      const code = String(data.code || '').trim().toUpperCase();
      if (code && !rooms.has(code)) return respond(ack, { error: 'Lobby not found.' });
      if (code && rooms.get(code).players.size >= 12) return respond(ack, { error: 'Lobby is full.' });
      if (room && code === room.code) { respond(ack, { ok: true }); publish(room); return; }
      leave();
      if (code) room = rooms.get(code);
      else {
        let fresh; do { fresh = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(fresh));
        room = { code: fresh, host: socket.id, players: new Map(), settings: structuredClone(defaults), running: false };
        rooms.set(fresh, room);
      }
      if (room.running) cancel(room);
      room.players.set(socket.id, { name: data.name.trim(), armed: false }); socket.join(room.code);
      respond(ack, { ok: true }); publish(room);
    });
    socket.on('armed', value => {
      if (!room) return;
      room.players.get(socket.id).armed = value === true;
      if (value !== true) cancel(room); else publish(room);
    });
    socket.on('configure', (data, ack) => {
      if (!room || room.host !== socket.id) return respond(ack, { error: 'Only the host can edit settings.' });
      if (!validSettings(data) || (data.clip !== '*' && !clips().includes(data.clip))) return respond(ack, { error: 'Use a chance denominator of 1–1,000,000 and valid effect settings and clip.' });
      cancel(room); room.settings = { chance: data.chance, clip: data.clip, effect: { ...data.effect } }; publish(room); respond(ack, { ok: true });
    });
    socket.on('start', (data, ack) => {
      if (!room || room.host !== socket.id) return respond(ack, { error: 'Only the host can start.' });
      if (!clips().length || [...room.players.values()].some(p => !p.armed)) return respond(ack, { error: 'Add an MP4 and have everyone enable playback.' });
      cancel(room); room.running = true; publish(room);
      if (data?.preview === true) prepare(room); else schedule(room);
      respond(ack, { ok: true });
    });
    socket.on('ready', id => {
      const pending = room?.pending;
      if (!pending || pending.id !== id || !room.players.get(socket.id)?.armed) return;
      pending.ready.add(socket.id);
      if (pending.ready.size !== room.players.size) return;
      clearTimeout(room.deadline);
      io.to(room.code).emit('play', { id, at: Date.now() + leadMs });
      room.pending = null;
      // Clips are limited to 15 seconds by the client; leave room for playback before the next cycle.
      const currentRoom = room;
      room.timer = setTimeout(() => { if (currentRoom.running) schedule(currentRoom); }, leadMs + 15000);
    });
    socket.on('stop', () => { if (room) cancel(room); });
    socket.on('leave', leave);
    socket.on('disconnect', () => { uploadTokens.delete(token); leave(); });
  });
  return { http, io, rooms, close: () => { for (const r of rooms.values()) cancel(r); return new Promise(resolve => io.close(resolve)); } };
}
if (require.main === module) {
  const server = createLobbyServer();
  const port = Number(process.env.PORT || 3000);
  server.http.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Nightshift server listening on port ${port}. Set HOST=0.0.0.0 for LAN access.`));
}
module.exports = { createLobbyServer };
