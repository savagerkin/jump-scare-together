function serverOrigin(value) {
  if (typeof value !== 'string' || value.length > 1000) throw Error('Enter a valid server address.');
  let url;
  try { url = new URL(value.trim()); } catch { throw Error('Enter a server address such as http://localhost:3000.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('Use an HTTP or HTTPS server origin without a path or credentials.');
  return url.origin;
}
function makeInvite(address, code) {
  const server = serverOrigin(address);
  if (!/^[\dA-F]{6}$/.test(code)) throw Error('Join a lobby before sharing an invite.');
  return `NS1.${Buffer.from(JSON.stringify({ s: server, c: code })).toString('base64url')}`;
}
function parseInvite(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^NS1\.[\w-]+$/.test(value.trim())) throw Error('Paste a complete NS1 invite code.');
  try {
    const data = JSON.parse(Buffer.from(value.trim().slice(4), 'base64url').toString('utf8'));
    if (!data || !/^[\dA-F]{6}$/.test(data.c)) throw Error();
    return { server: serverOrigin(data.s), code: data.c };
  } catch { throw Error('That invite code is invalid. Ask the host to copy a new one.'); }
}
module.exports = { serverOrigin, makeInvite, parseInvite };
