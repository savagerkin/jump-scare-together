const $ = id => document.getElementById(id);
let state = null, knownLibrary = [], savedSignature = '', draftDirty = false;
let localFile = null, localDuration = null, localUploaded = false, blobUrl, uploadBusy = false, previewKind = '', sourceRequest = 0;
let hosting = { active: false }, networkBusy = false, shareRequest = 0, shareLobby = '';
let connection = { status: 'disconnected' };
function connectionLabel() { return connection.status === 'connected' ? 'ONLINE' : connection.status === 'connecting' ? 'CONNECTING' : 'OFFLINE'; }
function updateHostingControls() {
  $('createOnline').disabled = networkBusy || hosting.active;
  $('host').disabled = networkBusy || hosting.active;
  $('joinInvite').disabled = networkBusy || hosting.active;
  $('connect').disabled = networkBusy || hosting.active;
  $('join').disabled = networkBusy || hosting.active;
  $('hostPort').disabled = networkBusy || hosting.active;
  $('hostingPanel').hidden = !hosting.active;
  $('stopHosting').disabled = networkBusy;
  $('hostingStatus').textContent = hosting.active ? `Hosting on this computer · port ${hosting.port}. Closing the app ends hosted lobbies.` : '';
}
async function updateInvite(reset = false) {
  const request = ++shareRequest;
  if (!state) { $('sharing').hidden = true; shareLobby = ''; return; }
  const result = await command('get-invite', { address: reset ? undefined : $('shareAddress').value.trim() });
  if (request !== shareRequest || !result?.ok) return;
  $('sharing').hidden = false;
  $('shareNetwork').replaceChildren(...result.origins.map(item => new Option(item.label, item.url)), new Option('Custom / public address', ''));
  $('shareAddress').value = result.address;
  $('shareNetwork').value = result.origins.some(item => item.url === result.address) ? result.address : '';
  $('shareInvite').value = result.invite;
  $('shareSummary').textContent = `Lobby ${result.room} · ${result.address}`;
}
async function networkAction(action, data) {
  if (networkBusy) return;
  networkBusy = true; updateHostingControls();
  try { return await command(action, data); }
  finally { networkBusy = false; updateHostingControls(); }
}
const effectFields = ['threshold', 'softness', 'spill', 'width', 'x', 'y'];
function readEffect() {
  return { enabled: $('keyEnabled').checked, color: $('keyColor').value,
    ...Object.fromEntries(effectFields.map(k => [k, Number($(k).value)])) };
}
function isHost() { return state && state.host === state.self; }
function updateUpload() {
  $('upload').disabled = uploadBusy || !localFile || !localDuration || localUploaded || !isHost() || state.running;
  $('file').disabled = uploadBusy;
  $('upload').textContent = uploadBusy ? 'Uploading…' : 'Upload to lobby library';
}
async function command(action, data) {
  try { const result = await nightshift.command(action, data); if (result?.error) $('notice').textContent = result.error; return result; }
  catch { $('notice').textContent = 'Something went wrong. Reconnect and try again.'; return { error: 'Could not complete the request.' }; }
}
const editor = new EffectPreview({ video: $('editorVideo'), canvas: $('editorCanvas'), readEffect,
  onReady: duration => {
    if (previewKind === 'local' && localFile) {
      localDuration = duration;
      $('uploadStatus').textContent = `${localFile.name} · ${duration.toFixed(1)} s · ${(localFile.size / 1048576).toFixed(1)} MB. ${isHost() ? 'Ready to upload.' : 'Create a lobby as host to upload.'}`;
    }
    $('previewPlay').disabled = false; $('previewSeek').disabled = false;
    editor.updateTransport(); updateUpload();
  },
  onError: message => { if (previewKind === 'local') localDuration = null; $('uploadStatus').textContent = message; updateUpload(); }
});
async function previewServerClip(name) {
  const request = ++sourceRequest;
  if (!name) return;
  const result = await command('clip-url', name);
  if (request !== sourceRequest || !result?.url) return;
  previewKind = 'server'; editor.load(result.url);
}
function refreshLibrary(clips) {
  knownLibrary = clips;
  const chosen = $('clips').value, previewChosen = $('previewClip').value;
  $('clips').replaceChildren(new Option('Random from library', '*'), ...clips.map(name => new Option(name, name)));
  $('clips').value = clips.includes(chosen) ? chosen : '*';
  $('previewClip').replaceChildren(...(clips.length ? clips.map(name => new Option(name, name)) : [new Option('No server clips yet', '')]));
  if (clips.includes(previewChosen)) $('previewClip').value = previewChosen;
  if (!previewKind && clips.length) previewServerClip($('previewClip').value);
}
$('file').onchange = () => {
  const file = $('file').files[0];
  if (!file) return;
  if (!/\.mp4$/i.test(file.name) || file.size < 12 || file.size > 50 * 1024 * 1024) {
    localFile = null; localDuration = null; localUploaded = false; updateUpload();
    $('uploadStatus').textContent = 'Choose an MP4 up to 50 MB.'; return;
  }
  sourceRequest++; localFile = file; localDuration = null; localUploaded = false; previewKind = 'local';
  const previous = blobUrl; blobUrl = URL.createObjectURL(file); editor.load(blobUrl);
  if (previous) URL.revokeObjectURL(previous);
  $('uploadStatus').textContent = `Checking ${file.name}…`; updateUpload();
};
$('upload').onclick = async () => {
  if ($('upload').disabled) return;
  const file = localFile, duration = localDuration;
  uploadBusy = true; updateUpload(); $('uploadStatus').textContent = 'Uploading to the shared server library…';
  try {
    const result = await command('upload-clip', { name: file.name, duration, bytes: await file.arrayBuffer() });
    if (result?.error) { $('uploadStatus').textContent = result.error; return; }
    if (!result?.clip) throw Error();
    if (!knownLibrary.includes(result.clip)) refreshLibrary([...knownLibrary, result.clip]);
    $('clips').value = result.clip; $('previewClip').value = result.clip; draftDirty = true;
    if (localFile === file) localUploaded = true;
    $('uploadStatus').textContent = `Uploaded ${file.name}. Selected for the session; save settings when ready.`;
  } catch { $('uploadStatus').textContent = 'Upload failed. Try again.'; }
  finally { uploadBusy = false; updateUpload(); }
};
$('previewClip').onchange = () => previewServerClip($('previewClip').value);
$('previewPlay').onclick = () => {
  if (!editor.ready) return;
  if (editor.video.paused) editor.video.play().catch(() => { $('uploadStatus').textContent = 'Preview playback failed. Try selecting the clip again.'; });
  else editor.video.pause();
};
$('previewSeek').oninput = () => { if (editor.ready) editor.video.currentTime = Number($('previewSeek').value) / 1000 * editor.video.duration; };
$('showOriginal').onchange = () => editor.draw();
$('previewBackground').onchange = () => { $('previewStage').className = `preview-stage ${$('previewBackground').value}`; };
for (const id of ['keyEnabled', 'keyColor', ...effectFields]) {
  $(id).addEventListener('input', () => {
    draftDirty = true; $('widthValue').textContent = `${$('width').value}%`; editor.draw();
  });
}
$('chance').addEventListener('input', () => { draftDirty = true; showOdds(); });
$('clips').onchange = () => {
  draftDirty = true;
  if ($('clips').value !== '*') { $('previewClip').value = $('clips').value; previewServerClip($('clips').value); }
};
$('connect').onclick = () => networkAction('connect', { url: $('url').value.trim() });
$('createOnline').onclick = () => networkAction('create-online', { name: $('name').value });
$('join').onclick = () => networkAction('join', { name: $('name').value, code: $('code').value });
$('host').onclick = () => networkAction('host-lobby', { name: $('name').value, port: Number($('hostPort').value) });
$('stopHosting').onclick = () => networkAction('stop-hosting');
$('joinInvite').onclick = () => networkAction('join-invite', { name: $('name').value, invite: $('invite').value.trim() });
$('shareNetwork').onchange = () => { if ($('shareNetwork').value) { $('shareAddress').value = $('shareNetwork').value; updateInvite(); } else $('shareAddress').focus(); };
$('shareAddress').onchange = () => updateInvite();
$('copyInvite').onclick = async () => {
  const result = await command('copy-invite', { address: $('shareAddress').value.trim() });
  if (result?.ok) $('notice').textContent = 'Invite copied. Friends paste it into Join by invite; they must be able to reach the shown address.';
};
$('leave').onclick = () => command('leave');
$('save').onclick = async () => {
  const result = await command('configure', { chance: Number($('chance').value), clip: $('clips').value, effect: readEffect() });
  if (result?.ok) { draftDirty = false; $('notice').textContent = 'Settings saved. Start the session or trigger a test.'; }
};
function showOdds() {
  const n = Number($('chance').value);
  $('odds').textContent = n >= 1 ? `Each second has a 1 in ${n.toLocaleString()} chance. Average wait: ${(n / 3600).toFixed(2)} hours; it can happen sooner or much later.` : 'Enter a positive whole number.';
}
$('start').onclick = () => command('start', { preview: false });
$('preview').onclick = () => command('start', { preview: true });
$('stop').onclick = () => command('stop');
$('armed').onchange = () => command('arm', $('armed').checked);
$('volume').oninput = () => command('volume', Number($('volume').value) / 100);
nightshift.on('notice', message => { $('notice').textContent = message; });
nightshift.on('armed', value => { $('armed').checked = value; });
nightshift.on('library', refreshLibrary);
nightshift.on('connection', info => { connection = info; if (!state) $('status').textContent = connectionLabel(); });
nightshift.on('hosting', info => { hosting = info; updateHostingControls(); if (state) updateInvite(true); });
nightshift.on('state', next => {
  const lobbyChanged = state?.code !== next?.code;
  state = next;
  if (lobbyChanged) localUploaded = false;
  const lobbyKey = state ? `${state.code}:${state.self}` : '';
  if (lobbyKey !== shareLobby) { shareLobby = lobbyKey; updateInvite(true); }
  if (state && lobbyChanged) $('connectionPanel').open = false;
  if (!state) $('connectionPanel').open = true;
  $('status').textContent = state ? (state.running ? 'SESSION LIVE' : 'IN LOBBY') : connectionLabel();
  $('lobby').textContent = state ? `Lobby ${state.code}` : 'No lobby yet';
  $('armed').disabled = !state;
  if (!state) $('armed').checked = false;
  for (const id of ['save', 'start', 'preview', 'chance', 'clips']) $(id).disabled = !isHost();
  $('players').replaceChildren(); updateUpload();
  if (!state) { savedSignature = ''; refreshLibrary([]); return; }
  for (const p of state.players) {
    const li = document.createElement('li'); li.append(document.createTextNode(`${p.name}${p.id === state.host ? ' · host' : ''}`));
    const badge = document.createElement('span'); badge.textContent = p.armed ? 'READY' : 'WAITING'; li.append(badge); $('players').append(li);
  }
  refreshLibrary(state.clips);
  const signature = JSON.stringify(state.settings);
  if ((lobbyChanged && !draftDirty) || (savedSignature && savedSignature !== signature) || !savedSignature && !draftDirty) {
    $('clips').value = state.settings.clip; $('chance').value = state.settings.chance;
    const effect = state.settings.effect;
    $('keyEnabled').checked = effect.enabled; $('keyColor').value = effect.color;
    for (const k of effectFields) $(k).value = effect[k];
    $('widthValue').textContent = `${effect.width}%`; showOdds(); editor.draw(); draftDirty = false;
  }
  savedSignature = signature;
  $('armed').checked = state.players.find(p => p.id === state.self)?.armed === true;
});
window.addEventListener('beforeunload', () => { if (blobUrl) URL.revokeObjectURL(blobUrl); });
async function bootstrapConnection() {
  const info = await command('hosting-status');
  if (info && !info.error) { hosting = info; updateHostingControls(); }
  const defaults = await command('connection-defaults');
  if (defaults?.server) $('url').value = defaults.server;
  await command('connect-default');
}
bootstrapConnection();
