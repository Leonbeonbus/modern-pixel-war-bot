'use strict';
const { EmbedBuilder } = require('discord.js');
const { LEVEL_ROLES } = require('./layout');
const { bold } = require('./style');

const COOLDOWN = 60_000;
const lastXp = new Map();

/** XP needed to go from this level to the next one. */
const needed = (level) => 5 * level * level + 50 * level + 100;

function progress(xp) {
  let level = 0;
  let left = xp;
  while (left >= needed(level)) left -= needed(level++);
  return { level, current: left, next: needed(level) };
}

const rankFor = (level) => LEVEL_ROLES.find((r) => level >= r.level);

async function syncRankRole(member, level, ids) {
  const want = rankFor(level);
  const wantId = want && ids[want.key];
  const remove = LEVEL_ROLES.map((r) => ids[r.key]).filter((id) => id && id !== wantId && member.roles.cache.has(id));
  if (wantId && !member.roles.cache.has(wantId)) await member.roles.add(wantId, 'Level rank');
  if (remove.length) await member.roles.remove(remove, 'Level rank');
}

async function onMessage(message, store, { now = Date.now(), random = Math.random } = {}) {
  if (message.author.bot || message.system || !message.member) return null;
  const { ids, xp } = store.data;
  if (Object.values(store.data.tickets).some((t) => t.channelId === message.channelId)) return null;
  const key = `${message.guildId}:${message.author.id}`;
  if (now - (lastXp.get(key) ?? 0) < COOLDOWN) return null;
  lastXp.set(key, now);

  const before = progress(xp[message.author.id] ?? 0).level;
  xp[message.author.id] = (xp[message.author.id] ?? 0) + 15 + Math.floor(random() * 11);
  const after = progress(xp[message.author.id]).level;
  store.touch();
  if (after <= before) return null;

  await syncRankRole(message.member, after, ids).catch((e) => console.error('Rank role failed:', e.message));
  const rank = rankFor(after);
  const newRank = rank && rank.level > before;
  const embed = new EmbedBuilder()
    .setColor(rank?.color ?? 0x57f287)
    .setDescription(newRank
      ? `⭐ ${message.author} reached ${bold(`Level ${after}`)} and is now ${rank.emoji} ${bold(rank.text)}!`
      : `⭐ ${message.author} reached ${bold(`Level ${after}`)}!`);
  const channel = message.guild.channels.cache.get(ids.levelups) ?? message.channel;
  await channel.send({ content: `${message.author}`, embeds: [embed] }).catch((e) => console.error('Level message failed:', e.message));
  return after;
}

const ranking = (xp) => Object.entries(xp).sort((a, b) => b[1] - a[1]);

function rankEmbed(user, store) {
  const total = store.data.xp[user.id] ?? 0;
  const { level, current, next } = progress(total);
  const place = ranking(store.data.xp).findIndex(([id]) => id === user.id) + 1;
  const filled = Math.round((current / next) * 12);
  const rank = rankFor(level);
  const upcoming = [...LEVEL_ROLES].reverse().find((r) => r.level > level);
  return new EmbedBuilder()
    .setColor(rank?.color ?? 0x57f287)
    .setAuthor({ name: user.displayName ?? user.username, iconURL: user.displayAvatarURL?.() })
    .setTitle(`${rank ? `${rank.emoji} ${bold(rank.text)}  •  ` : ''}${bold(`Level ${level}`)}`)
    .setDescription(`${'🟩'.repeat(filled)}${'⬛'.repeat(12 - filled)}\n**${current} / ${next} XP** to level ${level + 1}`)
    .addFields(
      { name: 'Place', value: place ? `#${place}` : 'Not ranked yet', inline: true },
      { name: 'Total XP', value: String(total), inline: true },
      { name: 'Next rank', value: upcoming ? `${upcoming.emoji} ${upcoming.text} at level ${upcoming.level}` : 'Top rank reached', inline: true },
    );
}

function leaderboardEmbed(store) {
  const medals = ['🥇', '🥈', '🥉'];
  const lines = ranking(store.data.xp).slice(0, 10)
    .map(([id, xp], i) => `${medals[i] ?? `**${i + 1}.**`} <@${id}> • Level ${progress(xp).level} • ${xp} XP`);
  return new EmbedBuilder().setColor(0xffd700).setTitle(`🏆 ${bold('Leaderboard')}`)
    .setDescription(lines.join('\n') || 'Nobody has XP yet. Start chatting!');
}

module.exports = { needed, progress, rankFor, syncRankRole, onMessage, rankEmbed, leaderboardEmbed };
