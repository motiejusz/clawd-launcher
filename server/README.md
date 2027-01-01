# Clawd friends server

The launcher and the in-game menu need one small server that everybody connects to. It keeps friend lists, who is online and the last 200 messages per friendship (30 days).

**Run it**
- On any computer or VPS with Node 22.13 or newer: `npm install`, then `npm start`. It listens on port 8787.
- With Docker: `docker build -t clawd-friends . && docker run -d -p 8787:8787 -v clawd-data:/data clawd-friends`
- On a hosting service that runs Dockerfiles: deploy this folder and attach a **persistent disk at `/data`**. Without it every restart forgets all friends.

**Use HTTPS.** Put it behind your host's TLS (most do this for you) and use an address that starts with `wss://`. Set `TRUST_PROXY=1` only behind a proxy.

**Connect the launcher**
- To try it: Friends page, enter the address.
- For the version you share: put the address in `src/main/config.js` as `friendsServer` before building, so players do not have to type anything.

**Good to know**
- Players prove who they are through Mojang, the same way as on a Minecraft server. This server never receives a password or Minecraft token.
- Only people who accepted each other can chat. Players can block. Messages are limited to 500 characters.
- Messages are stored as normal text, so whoever runs the server can read them. Say so in your privacy text if you publish the launcher.
