# Nightshift

An editable Electron prototype for opt-in, synchronized MP4 jumpscares over desktop apps. Plain JavaScript, Electron, Node.js and Socket.IO; no frontend build step.

## Default online lobbies

The app automatically connects to https://jump-scare-together.onrender.com when opened. Enter your name and click **Create online lobby**, then **Copy invite for friends**. Friends enter their names, paste the full invite and click **Join by invite**. No manual server setup is needed in the app. A cold first connection can take about a minute; the app waits up to 90 seconds and shows connection status. Creating a lobby retries after a failed connection.

Local hosting and custom server addresses remain under **Local hosting / custom server**. Developers can set `NIGHTSHIFT_SERVER_URL` to override the default origin; the desktop smoke test uses this to avoid contacting the live server.

## Optional local hosting

Open the Windows app, enter your name, and click **Host on this computer instead**. It starts the included server and creates your lobby automatically. Click **Copy invite for friends**; friends paste the complete `NS1.…` code into **Friend’s invite code** and click **Join by invite**. Neither side needs a terminal or a separate Node.js installation when using the portable app.

The host computer must remain online with the app open. **Stop hosting** or closing the app disconnects everyone on that embedded server. Uploaded clips are saved in the app's user-data folder under `hosted-clips` and survive restarting the app. Lobby settings and codes do not persist.

On the same LAN, use the offered LAN address. Across the internet, choose a reachable private VPN address or forward the host port; the app does not set up router forwarding or a VPN automatically. Windows may ask whether to allow network access. Expand **Invite address & code** to choose a network adapter or enter a custom address. The full invite includes that address and the short lobby code; it is not a global lookup service and cannot make an unreachable address reachable.

See [HOSTING.md](HOSTING.md) for private VPN and free cloud hosting options. A cloud service lets everyone join through its public address without keeping a desktop host online. `render.yaml` describes the Render deployment used by the default online connection.

## Run from source

Install Node.js 22+ and Git, then open this folder:

```powershell
npm install
npm start
```

1. Use your own short MP4 files: H.264 video / AAC audio, at most 15 seconds and 50 MB each. No media is bundled. Choose a file inside the app to preview it locally, then upload after creating a lobby.
2. Enter your name and choose **Create online lobby**, or use local hosting under advanced settings.
3. Run another client and join with the copied full invite. For a test on the same computer, set the invite address to `http://127.0.0.1:PORT`, using the actual host port. Host port `0` chooses an available port if the default `3000` is busy.
4. Every player checks the playback consent box. Local volume defaults to 35% and is capped at 70%; this does not change system volume.
5. The host sets **1 in X chance each second**, selects a clip, and adjusts the desktop effect, then saves settings and starts the session. The default `9000` means a 1/9000 chance each second, averaging 9000 seconds (2.5 hours) of eligible waiting. There is no maximum wait: it could happen on the first second or take much longer. **Trigger together** bypasses the random wait for an immediate preparation cycle, then resumes random rolls.
6. Anyone can stop the shared session. **Ctrl/Cmd+Shift+Esc** globally hides the overlay and disables your playback; this also stops the shared session. Re-enable playback before starting again. The overlay passes mouse clicks through and never takes keyboard focus, so Escape belongs to your current app. You can also use **Stop session** in the control window. Closing the app disconnects.

## Customize the desktop effect

### Import and preview inside the app

1. Choose an MP4 using **Add your MP4**. A muted local preview loads without uploading anything; it also works before connecting to a server.
2. Adjust key color, tolerance, softness, spill, size and position. The preview updates immediately, including while paused. The transparency grid represents the desktop behind your effect. Change the preview background to light or dark to check edges.
3. Use **Play preview**, pause, or scrub to another frame. **Show original** temporarily bypasses keying in the preview without changing your saved effect.
4. As lobby host, stop any active session and click **Upload to lobby library**. The server stores a copy with a unique filename, all connected clients get the updated library, and your uploaded clip is selected for the session. No manual copying or rejoining is needed. Choosing a local file alone does not publish it.
5. Click **Save settings** to apply your chosen clip and effect to the lobby. Other players can preview and experiment locally; only the host can upload or save shared settings. Lobby readiness and library updates preserve your unsaved edits.

You can also select an existing clip under **Preview a server clip**. Previews never trigger another player's desktop overlay. The connection panel collapses when you join so the editor has more space; expand it to see lobby details or leave.

### Effect controls

The host's saved effect settings apply to everyone in the lobby:

- **Remove green-screen background** enables chroma keying. Turn it off to show the original rectangular video at the chosen size.
- **Key color** selects the background to remove; use the actual green or blue from your clip.
- **Color tolerance** removes colors close to the key color. Increase it if background patches remain; reduce it if parts of the subject disappear.
- **Edge softness** feathers the boundary, and **Green spill removal** reduces green fringes around keyed edges.
- **Effect width** controls size relative to each player's screen. It defaults to 40%, rather than filling the screen.
- **Horizontal / vertical position** place the center of the clip as a percentage of the primary display. At 50/50 it is centered; 50/80 moves it down. Near the edges, the effect can be cropped.

Save settings, then use **Trigger together** to test with everyone who has enabled playback. Only the subject should appear over your desktop when the clip has a clean keyed background. Use your own MP4; no meme video or audio is downloaded or bundled. MP4 backgrounds are removed at runtime rather than requiring an alpha channel. Clean, evenly lit backgrounds work best. Settings last for the lifetime of the lobby.

## Optional standalone server

Start the server listening on your network interface:

```powershell
$env:HOST = '0.0.0.0'
npm run server
```

The app's **Local hosting / custom server** section retains manual server connection and six-character lobby codes. Connect to the server origin, leave the short code empty to create a lobby, or enter an existing short code to join. Share the generated full invite so friends do not have to type the server address separately. Standalone uploads live in `clips/` next to the server source; this is separate from the desktop app's hosted library.

This prototype has no accounts, persistent lobbies, or Internet-facing abuse controls. Run it with trusted participants on a private network. Upload access is tied to a live host connection; lobby codes remain invitations rather than account authentication. The server exposes files in `clips/` to connected network users. Do not put private material there. Uploaded files remain on disk across server restarts, although lobby settings do not.

The upload endpoint accepts a single streamed MP4 up to 50 MB, checks its container header, and bounds the shared library to 200 clips / 1 GB. Only one upload runs at a time; uploads are blocked during a live session. Partial uploads are removed and duplicate names receive unique suffixes. The app checks duration and playback before upload; the server does not independently decode or transcode uploaded media. The clients still reject unplayable or overlong clips at playback time. Configure a reverse proxy to permit 50 MB request bodies and a 120-second upload timeout if hosting remotely.

## How synchronization works

While waiting, the server rolls once per second using the configured denominator. On a winning roll it chooses one clip and sends the same effect settings to everyone, then asks all joined players to preload it. Each client reports readiness after decoding enough media. Once everyone is ready, the server schedules a shared start 2.5 seconds ahead. This loading and synchronization time is additional to the random wait. Clients estimate clock offset using the lowest round-trip-time clock sample. Missing readiness stops the session after 15 seconds. Joining, leaving, disconnecting, changing settings, or disabling playback stops an active session.

Playback is approximately synchronized, not frame-accurate. Window creation is avoided at playback time, but OS scheduling, media buffering, latency, sleep, and display behavior still affect timing. Rolls pause during preparation and the 15-second playback allowance, then resume; this prevents overlapping effects. The transparent window spans the primary display, with only the sized, keyed subject visible. It does not activate or capture mouse clicks. Exclusive-fullscreen games, protected OS screens and platform window managers can prevent overlays. Canvas processing is capped at 960 pixels per dimension; heavy clips can still affect performance.

## Edit and build

- `client/main.cjs`: Electron windows, global stop shortcut, networking and playback scheduling.
- `client/preload.cjs`: narrow IPC bridge; renderers run sandboxed without Node access.
- `client/index.html`, `style.css`, `renderer.js`: lobby controls and appearance.
- `client/overlay.*`: video presentation.
- `client/chroma.js`: background removal and spill reduction.
- `client/editor-preview.js`: muted local/server preview, compositing, playback and scrubbing.
- `client/settings.cjs`: effect defaults and shared validation.
- `client/invites.cjs`: full invite encoding, parsing and server-address validation.
- `server/index.cjs`: lobby rules, file library and random scheduler.
- `server/local-host.cjs`: embedded server lifecycle and LAN/VPN address choices.
- `test/lobby.test.cjs`: multiplayer protocol integration tests.
- `test/upload.test.cjs`: upload access, validation, storage limits and library broadcasts.
- `test/hosting.test.cjs`: embedded host lifecycle, ports, network choices and invite parsing.
- `render.yaml`: optional free Render web-service configuration.

```powershell
npm test
npm run test:electron
npm run dist
```

The Windows portable app is written outside this repository to `../jump-scare-together-builds/` and includes the server. Run `npm run dist` when you need a Windows executable; Render only deploys the Node.js server. Portable builds are unsigned; signing and automatic updates are future work. `package-lock.json` pins the installed dependency tree; use `npm ci` for a repeatable install.

The Electron smoke test checks the lobby UI, IPC, hosting, invite joining, and server shutdown using a temporary profile. For optional media checks, set `NIGHTSHIFT_TEST_CLIP` to an absolute path to a harmless MP4 of 15 seconds or less before running `npm run test:electron`. It will briefly show that clip on your primary display.

For a green-screen fixture with a green background and opaque red rectangle centered at x=240, y=80, width=160, height=200 in a 640×360 frame, also set `NIGHTSHIFT_TEST_GREEN=1`; the test checks local preview keying, live changes while paused, preserved edits, import/upload, server preview and transparent desktop playback. `npm test` includes deterministic scheduler rolls, effect validation, pixel-level chroma-key and upload tests.

At setup, `npm audit` still reported advisories in development/packaging dependencies (including tar, minimatch and semver). Compatible automatic fixes were applied; review the remaining packaging dependency updates before a public release. The app is a private-network prototype.

## Git

The local Git repository is initialized. To publish to your empty remote:

```powershell
git add .
git commit -m "Build initial Nightshift multiplayer prototype"
git branch -M main
git remote add origin YOUR_REPO_URL
git push -u origin main
```

Clips, dependencies and generated installers are ignored. If you want bundled media later, only add material you have permission to distribute.
