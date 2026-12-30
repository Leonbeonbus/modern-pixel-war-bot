'use strict';
const http = require('node:http');
const { createBot } = require('./bot');

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('DISCORD_TOKEN is missing. Add it under Environment on Render.');
  process.exit(1);
}

const { client, stores } = createBot();

// Render's web services need something listening on a port.
http.createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'text/plain' });
  response.end(client.isReady() ? 'online' : 'starting');
}).listen(process.env.PORT || 3000);

// Free web services sleep after 15 minutes without visits, so visit our own page every 5.
// That leaves room for a visit or two to fail.
if (process.env.RENDER_EXTERNAL_URL) {
  setInterval(() => {
    fetch(process.env.RENDER_EXTERNAL_URL, { signal: AbortSignal.timeout(30_000) })
      .then((r) => { if (!r.ok) console.error('Keep-awake got status', r.status); })
      .catch((e) => console.error('Keep-awake failed:', e.message));
  }, 5 * 60_000);
}

// discord.js reconnects by itself. If it has been stuck offline for 5 minutes, quit so Render starts a fresh copy.
let lastOnline = Date.now();
setInterval(() => {
  if (client.isReady() && client.ws.status === 0) lastOnline = Date.now();
  else if (Date.now() - lastOnline > 5 * 60_000) {
    console.error('Offline for 5 minutes, restarting');
    stop(1);
  }
}, 30_000);

// Shows in the log that the bot is still running.
const started = Date.now();
setInterval(() => console.log(`Still online after ${Math.round((Date.now() - started) / 60_000)} minutes`), 20 * 60_000);

async function stop(code = 0) {
  setTimeout(() => process.exit(code), 15_000).unref();
  await Promise.allSettled([...stores.values()].filter((s) => s.dirty).map((s) => s.save()));
  await client.destroy();
  process.exit(code);
}
process.once('SIGTERM', () => stop());
process.once('SIGINT', () => stop());
process.on('unhandledRejection', (error) => console.error('Unhandled:', error));

client.login(token).catch((error) => {
  console.error('Login failed:', error.message);
  process.exit(1);
});
