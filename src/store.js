'use strict';
// Saves levels and settings as a small JSON file inside a private channel in the server,
// because files on a free host are wiped on every restart.

const { AttachmentBuilder, ChannelType } = require('discord.js');

const MARKER = 'mpw-bot-data';
const FILE = 'mpw-data.json';
const fresh = () => ({ version: 1, ids: {}, xp: {}, tickets: {}, ticketCount: 0, setupDone: false });

class Store {
  constructor(guild, { delay = 60_000, download = defaultDownload } = {}) {
    this.guild = guild;
    this.delay = delay;
    this.download = download;
    this.data = fresh();
    this.message = null;
    this.timer = null;
    this.saving = Promise.resolve();
    this.dirty = false;
  }

  findChannel() {
    return this.guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.topic?.startsWith(MARKER));
  }

  // Throws if saved data exists but cannot be read, so it is never overwritten with an empty file.
  async load() {
    const channel = this.findChannel();
    if (!channel) return this;
    const messages = await channel.messages.fetch({ limit: 50 });
    const saved = [...messages.values()]
      .filter((m) => m.author.id === this.guild.client.user.id && m.attachments.some((a) => a.name === FILE))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    let lastError;
    for (const message of saved) {
      try {
        const file = message.attachments.find((a) => a.name === FILE);
        this.data = { ...fresh(), ...JSON.parse(await this.download(file.url)) };
        this.message = message;
        return this;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) throw lastError;
    return this;
  }

  touch() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => this.save().catch((e) => console.error('Could not save:', e.message)), this.delay);
    this.timer.unref?.();
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    this.saving = this.saving.catch(() => {}).then(() => this.write());
    return this.saving;
  }

  async write() {
    const channel = this.findChannel();
    if (!channel) return;
    this.dirty = false;
    try {
      const file = new AttachmentBuilder(Buffer.from(JSON.stringify(this.data)), { name: FILE });
      const next = await channel.send({ content: '💾 Bot save file. Do not delete.', files: [file] });
      const old = this.message;
      this.message = next;
      await old?.delete().catch(() => {});
    } catch (error) {
      this.touch();
      throw error;
    }
  }
}

async function defaultDownload(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Save file download failed (${response.status})`);
  return response.text();
}

module.exports = { Store, MARKER };
