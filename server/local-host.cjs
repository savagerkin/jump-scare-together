const { networkInterfaces } = require('node:os');
const { createLobbyServer } = require('./index.cjs');
function networkOrigins(port, interfaces = networkInterfaces()) {
  const seen = new Set(), origins = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses || []) {
      if (address.internal || !['IPv4', 4].includes(address.family) || seen.has(address.address)) continue;
      seen.add(address.address);
      origins.push({ label: `${name} · ${address.address}`, url: `http://${address.address}:${port}` });
    }
  }
  return origins.length ? origins : [{ label: 'This computer only', url: `http://127.0.0.1:${port}` }];
}
class LocalHost {
  constructor({ clipsDir }) { this.clipsDir = clipsDir; this.server = null; this.starting = null; }
  status() {
    if (!this.server) return { active: false, origins: [] };
    const port = this.server.http.address().port;
    return { active: true, port, origins: networkOrigins(port) };
  }
  async start(port = 3000) {
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Use a port between 1 and 65535, or 0 for automatic.');
    if (this.starting) return this.starting;
    if (this.server) return this.status();
    this.starting = (async () => {
      const server = createLobbyServer({ clipsDir: this.clipsDir });
      try {
        await new Promise((resolve, reject) => {
          const error = e => { server.http.off('listening', ready); reject(e); };
          const ready = () => { server.http.off('error', error); resolve(); };
          server.http.once('error', error); server.http.once('listening', ready);
          server.http.listen(port, '0.0.0.0');
        });
      } catch (error) {
        await server.close();
        throw Error(error.code === 'EADDRINUSE' ? 'That port is already in use. Set Host port to 0 for an available port.' : 'Could not start hosting. Check the port and local network permissions.');
      }
      this.server = server;
      return this.status();
    })();
    try { return await this.starting; } finally { this.starting = null; }
  }
  async stop() {
    if (this.starting) await this.starting.catch(() => {});
    const server = this.server; this.server = null;
    if (server) { const closed = server.close(); server.http.closeAllConnections(); await closed; }
    return this.status();
  }
}
module.exports = { LocalHost, networkOrigins };
