# Host without a terminal

## Default online service

Nightshift now connects to https://jump-scare-together.onrender.com automatically. Enter your name, click **Create online lobby**, then **Copy invite for friends**. Friends paste the full invite into **Join by invite**. The first connection may take about a minute if the service is waking up; the app displays its status and waits for the connection. Creating a lobby retries after a connection failure.

The options below remain available under **Local hosting / custom server**.

## On the same network

1. Open Nightshift, enter your name, and click **Host on this computer instead**.
2. Click **Copy invite for friends**. Friends paste the full `NS1.…` invite and click **Join by invite**.
3. If you have several adapters, expand **Invite address & code** and select the address on your shared LAN. If Windows requests network access, allow it for the network you intend to use.
4. Upload your MP4, adjust its preview, save settings, and have everyone enable playback.

Keep the host app open and the computer awake. Stopping hosting disconnects every lobby on that embedded server. Uploaded media persists locally; lobby codes and settings reset. The host port defaults to 3000; under advanced settings, choose 0 for an available port if that port is in use.

## Internet friends: private VPN

For a small friend group, use a private VPN so the host computer is reachable without a public server. Tailscale's Personal plan currently permits up to six users free. [Tailscale pricing](https://tailscale.com/pricing?plan=personal)

Install and configure Tailscale on the participating computers with access to the host. Start hosting in Nightshift, select the host's Tailscale adapter under **Invite address & code**, and copy the invite again. Friends paste that invite. The app uses your existing VPN; it does not install or configure it. Confirm the host's firewall permits the selected port from those computers.

Alternatively, manually configure port forwarding and use a reachable public address in the invite. This app does not detect your public address, set up NAT traversal, or configure your router.

## Internet friends: free Render server

Render offers free Node.js web services. They sleep after 15 minutes without inbound traffic and can take about a minute to wake. Files are ephemeral: uploaded clips and in-memory lobbies can be lost when the service sleeps, restarts or redeploys. Free services have resource and bandwidth limits and are intended for hobby/testing use. [Render free services](https://render.com/docs/free)

1. Push the contents of `jump-scare-together/`, including `render.yaml`, to the root of your GitHub repository. The Blueprint uses branch `main`, service name `jump-scare-together`, and repository root (`rootDir: .`); do not enter a Windows filesystem path into Render.
2. In Render, create a **Blueprint** from that repository and review the service using the **Free** plan. The included file defines:
   - Runtime: Node.js
   - Build: `npm ci --omit=dev`
   - Start: `node server/index.cjs`
   - Bind address: `HOST=0.0.0.0`
   - Health check: `/health`
3. Deploy the service and copy its `https://…onrender.com` address.
4. In Nightshift, enter your name, expand **Local hosting / custom server**, enter that address and click **Connect to server**. Leave the short code empty and click **Create / join on server**.
5. Upload clips, then **Copy invite for friends**. Friends only paste the full invite; they do not need a VPN or to enter the server address separately.

Render reads its deployment definition from `render.yaml`. [Blueprint reference](https://render.com/docs/blueprint-spec)

The default Render service is deployed; this configuration can also be used to deploy your own service. This remains a prototype for trusted participants, with public clip URLs and no accounts. Persistent clip storage would require an additional storage service or suitable persistent hosting.

## What the invite does

The full invite bundles a server origin with a six-character lobby code. It is longer than the short lobby code so it can carry the address too. It is neither encrypted nor a password. It does not configure a network route. If a friend cannot connect, check that the host is online, the address is correct, and the port is reachable. Both clients should use the current app version.
