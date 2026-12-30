'use strict';
// Builds the roles, channels and panels. Only ever adds things: nothing that already exists is deleted.

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits: P,
} = require('discord.js');
const { ROLES, OWNER_ROLE, STAFF_ROLES, PING_ROLES, CATEGORIES, RULES, TICKET_TYPES } = require('./layout');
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

async function makeRoles(guild, ids) {
  let made = 0;
  for (const r of ROLES) {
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

async function makeChannels(guild, ids) {
  let made = 0;
  let brackets = ids.brackets ?? '[]';
  for (const cat of CATEGORIES) {
    const catName = categoryName(cat.emoji, cat.text);
    const category = guild.channels.cache.get(ids[cat.key])
      ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === catName)
      ?? await guild.channels.create({
        name: catName,
        type: ChannelType.GuildCategory,
        ...(cat.access && { permissionOverwrites: overwrites(guild, ids, cat.access) }),
      });
    ids[cat.key] = category.id;

    for (const ch of cat.channels) {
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

function panels(ids) {
  const go = (key) => `<#${ids[key]}>`;
  const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
  return {
    welcome: {
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle(`👋 ${bold('Welcome to Modern Pixel War')}`)
        .setDescription([
          'We are glad you are here! This is how you get started:',
          `**1.** Read the ${go('rules')}\n**2.** Unlock the server in ${go('verify')}\n**3.** Pick your pings in ${go('roles')}\n**4.** Say hi in ${go('general')}`,
          `Want to roleplay in a private server? Look in ${go('squads')}.\nNeed help? Open a ticket in ${go('tickets')}.`,
        ].join('\n\n'))],
      components: [],
    },
    faq: {
      embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`❓ ${bold('FAQ')}`).addFields(
        { name: 'What kind of game is this?', value: 'A gun game where capture the flag is the main mode. You can play as infantry, or in tanks and jets.' },
        { name: 'Can I roleplay?', value: `Yes, in private servers. Find people in ${go('squads')}.` },
        { name: 'How do I level up here?', value: `Chat. You get XP at most once a minute. Check your level with \`/rank\` in ${go('commands')}.` },
        { name: 'I have an idea for the game', value: `Post it in ${go('suggestions')}.` },
        { name: 'I found a bug', value: `Post it in ${go('bugs')}.` },
        { name: 'I need to report someone or a purchase went wrong', value: `Open a private ticket in ${go('tickets')}.` },
      )],
      components: [],
    },
    verify: {
      embeds: [new EmbedBuilder().setColor(0x57f287).setTitle(`🪖 ${bold('Welcome to Modern Pixel War')}`)
        .setDescription('Press **Verify** and tap the right emoji to unlock the server.\n\nBy verifying you agree to follow the rules.')],
      components: [new ActionRowBuilder().addComponents(button('verify:start', 'Verify', '✅', ButtonStyle.Success))],
    },
    rules: {
      embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle(`📜 ${bold('Server Rules')}`).setDescription(RULES.join('\n\n'))],
      components: [],
    },
    roles: {
      embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`🔔 ${bold('Get Roles')}`)
        .setDescription('Pick what you want to be pinged for. Press again to remove it.\n\n📢 **Announcements**: news and game updates\n🎉 **Events**: events in the game and server')],
      components: [new ActionRowBuilder().addComponents(PING_ROLES.map((r) => button(`ping:${r.key}`, r.text, r.emoji, ButtonStyle.Primary)))],
    },
    tickets: {
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle(`🎫 ${bold('Need Help?')}`)
        .setDescription(`Pick a topic to open a private ticket with staff.\n\n${TICKET_TYPES.map((t) => `${t.emoji} **${t.label}**: ${t.description}`).join('\n')}`)],
      components: [new ActionRowBuilder().addComponents(TICKET_TYPES.map((t) => button(`ticket:new:${t.value}`, t.label, t.emoji, ButtonStyle.Secondary)))],
    },
  };
}

async function postPanels(guild, ids) {
  for (const [key, payload] of Object.entries(panels(ids))) {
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
const LAYOUT_VERSION = 5;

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
  if (from === 4) await postPanels(guild, ids); // new welcome text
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
