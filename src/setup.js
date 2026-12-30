'use strict';
// Builds the roles, channels and panels. Only ever adds things: nothing that already exists is deleted.

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits: P,
} = require('discord.js');
const { ROLES, OWNER_ROLE, STAFF_ROLES, PING_ROLES, CATEGORIES, TICKET_TYPES } = require('./layout');
const { small, bold, channelName, voiceName, roleName, categoryName } = require('./style');

const BOT_ALLOW = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.Connect];
const TALK = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AddReactions, P.AttachFiles, P.EmbedLinks, P.Connect, P.Speak];

function overwrites(guild, ids, access) {
  const everyone = guild.roles.everyone.id;
  const role = (id, allow, deny = []) => ({ id, type: OverwriteType.Role, allow, deny });
  const staff = STAFF_ROLES.map((r) => role(ids[r.key], TALK));
  const list = {
    gate: [role(everyone, [P.ViewChannel, P.ReadMessageHistory], [P.SendMessages]), role(ids.verified, [], [P.ViewChannel]), ...staff],
    open: [role(everyone, [P.ViewChannel, P.ReadMessageHistory], [P.SendMessages]), ...staff],
    read: [role(everyone, [], [P.ViewChannel, P.SendMessages]), role(ids.verified, [P.ViewChannel, P.ReadMessageHistory]), ...staff],
    chat: [role(everyone, [], [P.ViewChannel]), role(ids.verified, TALK), ...staff],
    staff: [role(everyone, [], [P.ViewChannel]), ...staff],
    private: [role(everyone, [], [P.ViewChannel])],
  }[access];
  return [...list, { id: guild.client.user.id, type: OverwriteType.Member, allow: BOT_ALLOW, deny: [] }];
}

async function makeRoles(guild, ids, only) {
  let made = 0;
  for (const r of ROLES.filter((x) => !only || only.includes(x.key))) {
    const name = roleName(r.emoji, r.text);
    const existing = guild.roles.cache.get(ids[r.key]) ?? guild.roles.cache.find((x) => x.name === name);
    const role = existing ?? await guild.roles.create({
      name, colors: { primaryColor: r.color }, hoist: Boolean(r.hoist), permissions: r.permissions, reason: 'Server setup',
    });
    if (!existing) made += 1;
    ids[r.key] = role.id;
  }
  return made;
}

// Makes a forum, or returns null if this server is not allowed to have one.
async function makeForum(guild, ids, ch, parent, brackets) {
  try {
    return await guild.channels.create({
      name: channelName(ch.emoji, ch.text, brackets),
      type: ChannelType.GuildForum,
      parent,
      topic: ch.topic,
      permissionOverwrites: overwrites(guild, ids, ch.access),
      availableTags: ch.tags.map((t) => ({ name: t.name, moderated: Boolean(t.moderated), emoji: { id: null, name: t.emoji } })),
      defaultReactionEmoji: { id: null, name: '👍' },
    });
  } catch (error) {
    console.error(`Could not make ${ch.text} a forum:`, error.message);
    return null;
  }
}

// The old text channel is only removed if nobody has written in it.
async function removeIfEmpty(channel) {
  const messages = await channel.messages.fetch({ limit: 1 }).catch(() => null);
  if (messages?.size === 0) await channel.delete('Replaced by a forum');
  else console.log(`Kept the old ${channel.name} channel because it has messages`);
}

// only: make just these channels. Channels someone deleted on purpose stay deleted.
async function makeChannels(guild, ids, only) {
  let made = 0;
  let brackets = ids.brackets ?? '[]';
  for (const cat of CATEGORIES) {
    const wanted = only ? cat.channels.filter((c) => only.includes(c.key)) : cat.channels;
    if (only && !wanted.length) continue;
    const catName = categoryName(cat.emoji, cat.text);
    const category = guild.channels.cache.get(ids[cat.key])
      ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === catName)
      ?? await guild.channels.create({
        name: catName,
        type: ChannelType.GuildCategory,
        ...(cat.access && { permissionOverwrites: overwrites(guild, ids, cat.access) }),
      });
    ids[cat.key] = category.id;

    for (const ch of wanted) {
      const ending = small(ch.text).replace(/\s+/g, '-');
      const type = ch.voice ? ChannelType.GuildVoice : ChannelType.GuildText;
      const types = ch.forum ? [ChannelType.GuildForum, ChannelType.GuildText] : [type];
      const existing = guild.channels.cache.get(ids[ch.key]) ?? guild.channels.cache.find((c) => types.includes(c.type)
        && (ch.voice ? c.name === voiceName(ch.emoji, ch.text) : c.name.endsWith(ending) && c.name.includes(ch.emoji)));
      if (existing) ids[ch.key] = existing.id;
      if (ch.forum && existing?.type !== ChannelType.GuildForum) {
        const forum = await makeForum(guild, ids, ch, category.id, brackets);
        if (forum) {
          made += 1;
          ids[ch.key] = forum.id;
          if (existing) await removeIfEmpty(existing);
          continue;
        }
      }
      if (existing) continue;
      const channel = await guild.channels.create({
        name: ch.voice ? voiceName(ch.emoji, ch.text) : channelName(ch.emoji, ch.text, brackets),
        type,
        parent: category.id,
        permissionOverwrites: overwrites(guild, ids, ch.access),
        ...(ch.topic && { topic: ch.topic }),
        ...(ch.limit && { userLimit: ch.limit }),
      });
      made += 1;
      ids[ch.key] = channel.id;
      // If Discord stripped the plain brackets, use the wide ones from here on.
      if (!ch.voice && brackets === '[]' && !channel.name.startsWith('[')) {
        brackets = '【】';
        await channel.setName(channelName(ch.emoji, ch.text, brackets));
      }
    }
  }
  ids.brackets = brackets;
  return made;
}

// Puts our own roles and channels in the order from layout.js. Only runs when something new was made.
async function sortEverything(guild, ids, { roles, channels }) {
  try {
    if (roles) await guild.roles.setPositions(ROLES.map((r, i) => ({ role: ids[r.key], position: ROLES.length - i })));
    if (channels) {
      const order = CATEGORIES.flatMap((c) => c.channels).map((ch) => ids[ch.key]);
      await guild.channels.setPositions(order.map((channel, position) => ({ channel, position })));
    }
  } catch (error) {
    console.error('Could not sort roles and channels:', error.message);
  }
}

async function giveOwnerRole(guild, ids) {
  try {
    const owner = await guild.fetchOwner();
    if (owner.roles.cache.has(ids[OWNER_ROLE.key])) return;
    await owner.roles.add(ids[OWNER_ROLE.key], 'Server owner');
    console.log(`Gave the Owner role to ${owner.user.username}`);
  } catch (error) {
    console.error('Could not give the Owner role:', error.message);
  }
}

// The rules and faq channels are left alone: Leon writes those himself.
function panels() {
  const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
  return {
    welcome: {
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle(`👋 ${bold('Welcome to Modern Pixel War')}`)
        .setDescription("We're glad you're here. Make yourself at home and have fun! 💛")],
      components: [],
    },
    verify: {
      embeds: [new EmbedBuilder().setColor(0x57f287).setTitle(`🪖 ${bold('Welcome to Modern Pixel War')}`)
        .setDescription('Press **Verify** and tap the right emoji to unlock the server.\n\nBy verifying you agree to follow the rules.')],
      components: [new ActionRowBuilder().addComponents(button('verify:start', 'Verify', '✅', ButtonStyle.Success))],
    },
    roles: {
      embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`🔔 ${bold('Get Roles')}`)
        .setDescription('Pick what you want to be pinged for. Press again to remove it.\n\n📢 **Announcements**: news and game updates\n🎉 **Events**: events in the game and server\n👀 **Sneak Peeks**: a first look at new things')],
      components: [new ActionRowBuilder().addComponents(PING_ROLES.map((r) => button(`ping:${r.key}`, r.text, r.emoji, ButtonStyle.Primary)))],
    },
    tickets: {
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle(`🎫 ${bold('Need Help?')}`)
        .setDescription(`Pick a topic to open a private ticket with staff.\n\n${TICKET_TYPES.map((t) => `${t.emoji} **${t.label}**: ${t.description}`).join('\n')}`)],
      components: [new ActionRowBuilder().addComponents(TICKET_TYPES.map((t) => button(`ticket:new:${t.value}`, t.label, t.emoji, ButtonStyle.Secondary)))],
    },
  };
}

async function postPanels(guild, ids, only) {
  for (const [key, payload] of Object.entries(panels()).filter(([k]) => !only || only.includes(k))) {
    const channel = guild.channels.cache.get(ids[key]);
    if (!channel) continue;
    const id = ids[`panel_${key}`];
    const old = id && await channel.messages.fetch(id).catch(() => null);
    const message = old ? await old.edit(payload) : await channel.send(payload);
    ids[`panel_${key}`] = message.id;
  }
}

// One-time renames for servers that were set up with an older layout. Later manual renames are left alone.
const RENAMED = { 2: ['gamechat', 'squads', 'voiceSquad1', 'voiceSquad2'], 3: ['squads'] };
const LAYOUT_VERSION = 8;

async function updateLayout(guild, store) {
  const from = store.data.layoutVersion ?? 1;
  if (!store.data.setupDone || from >= LAYOUT_VERSION) return;
  const renamed = Object.entries(RENAMED).filter(([version]) => Number(version) > from).flatMap(([, keys]) => keys);
  const { ids } = store.data;
  let failed = false;
  if (from < 4) {
    await setupServer(guild, store); // adds the channels and roles that are new in version 4
    const admin = STAFF_ROLES.find((r) => r.key === 'admin');
    await guild.roles.cache.get(ids.admin)?.edit({ name: roleName(admin.emoji, admin.text) })
      .catch((error) => { failed = true; console.error('Could not rename Admin:', error.message); });
  }
  if (from >= 4 && from < 7) await postPanels(guild, ids, ['welcome']); // new welcome text
  if (from >= 4) {
    // Version 8: sneak peek pings.
    await makeRoles(guild, ids, ['pingSneakpeeks']);
    await makeChannels(guild, ids, ['sneakpeeks']);
    await postPanels(guild, ids, ['roles']);
  }
  for (const key of ['rules', 'faq']) {
    await removePanel(guild, ids, key).catch((error) => { failed = true; console.error(`Could not remove my ${key} message:`, error.message); });
  }
  for (const ch of CATEGORIES.flatMap((c) => c.channels).filter((c) => renamed.includes(c.key))) {
    const channel = guild.channels.cache.get(ids[ch.key]);
    if (!channel) continue;
    try {
      await channel.edit(ch.voice
        ? { name: voiceName(ch.emoji, ch.text), userLimit: ch.limit ?? 0 }
        : { name: channelName(ch.emoji, ch.text, ids.brackets), topic: ch.topic });
    } catch (error) {
      failed = true;
      console.error(`Could not update ${ch.key}:`, error.message);
    }
  }
  if (failed) return; // tries again on the next start
  store.data.layoutVersion = LAYOUT_VERSION;
  await store.save();
  console.log('Channel names updated');
}

// Deletes the bot's own message in a channel it no longer posts in. Nobody else's messages are touched.
async function removePanel(guild, ids, key) {
  const id = ids[`panel_${key}`];
  if (!id) return;
  const message = await guild.channels.cache.get(ids[key])?.messages.fetch(id).catch(() => null);
  if (message?.author.id === guild.client.user.id) await message.delete();
  delete ids[`panel_${key}`];
}

const running = new Set();

async function setupServer(guild, store) {
  if (running.has(guild.id)) return false;
  running.add(guild.id);
  try {
    await guild.roles.fetch();
    await guild.channels.fetch();
    const { ids } = store.data;
    const roles = await makeRoles(guild, ids);
    const channels = await makeChannels(guild, ids);
    await sortEverything(guild, ids, { roles, channels });
    await giveOwnerRole(guild, ids);
    await postPanels(guild, ids);
    if (!store.data.setupDone) store.data.layoutVersion = LAYOUT_VERSION;
    store.data.setupDone = true;
    await store.save();
    return true;
  } finally {
    running.delete(guild.id);
  }
}

module.exports = { setupServer, updateLayout, overwrites, panels, TALK, BOT_ALLOW };
