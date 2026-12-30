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

// Free web services sleep after 15 minutes without visits, so visit our own page every 10.
if (process.env.RENDER_EXTERNAL_URL) {
  setInterval(() => {
    fetch(process.env.RENDER_EXTERNAL_URL, { signal: AbortSignal.timeout(30_000) }).catch((e) => console.error('Keep-awake failed:', e.message));
  }, 10 * 60_000);
}

async function stop() {
  await Promise.allSettled([...stores.values()].filter((s) => s.dirty).map((s) => s.save()));
  await client.destroy();
  process.exit(0);
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
process.on('unhandledRejection', (error) => console.error('Unhandled:', error));

client.login(token).catch((error) => {
  console.error('Login failed:', error.message);
  process.exit(1);
});
