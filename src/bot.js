'use strict';
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder, Events, GatewayIntentBits, MessageFlags,
  ModalBuilder, PermissionFlagsBits: P, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { PING_ROLES } = require('./layout');
const { bold } = require('./style');
const { Store } = require('./store');
const { setupServer, updateLayout } = require('./setup');
const levels = require('./levels');
const tickets = require('./tickets');
const cleanup = require('./cleanup');

const say = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

const COMMANDS = [
  new SlashCommandBuilder().setName('rank').setDescription('Show your level')
    .addUserOption((o) => o.setName('user').setDescription('Someone else')),
  new SlashCommandBuilder().setName('leaderboard').setDescription('Show the top 10 chatters'),
  new SlashCommandBuilder().setName('announce').setDescription('Post an announcement (staff)')
    .setDefaultMemberPermissions(P.ManageMessages)
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the Announcements role? Default: yes')),
  new SlashCommandBuilder().setName('event').setDescription('Post an event (staff)')
    .setDefaultMemberPermissions(P.ManageMessages)
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the Events role? Default: yes')),
  new SlashCommandBuilder().setName('sneakpeek').setDescription('Post a sneak peek (staff)')
    .setDefaultMemberPermissions(P.ManageMessages)
    .addAttachmentOption((o) => o.setName('file').setDescription('Picture or clip, up to 10 MB').setRequired(true))
    .addStringOption((o) => o.setName('text').setDescription('What are we looking at?').setMaxLength(1500))
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the Sneak Peeks role? Default: yes')),
  [1, 2, 3, 4, 5, 6].reduce(
    (c, n) => c.addStringOption((o) => o.setName(`answer${n}`).setDescription(`Answer ${n}`).setMaxLength(55).setRequired(n <= 2)),
    new SlashCommandBuilder().setName('poll').setDescription('Post a poll (staff)')
      .setDefaultMemberPermissions(P.ManageMessages)
      .addStringOption((o) => o.setName('question').setDescription('What do you want to ask?').setMaxLength(300).setRequired(true)),
  ).addIntegerOption((o) => o.setName('hours').setDescription('How long people can vote. Default: 24').setMinValue(1).setMaxValue(768))
    .addBooleanOption((o) => o.setName('several').setDescription('Let people pick more than one answer')),
  new SlashCommandBuilder().setName('setup').setDescription('Create any missing roles, channels and panels (admin)')
    .setDefaultMemberPermissions(P.Administrator),
  new SlashCommandBuilder().setName('cleanup').setDescription('Delete channels and roles I did not make. Shows the list first (admin)')
    .setDefaultMemberPermissions(P.Administrator),
].map((c) => c.setContexts(0).toJSON());

// ---------- verification ----------
const EMOJIS = [['🪖', 'helmet'], ['🚁', 'helicopter'], ['💣', 'bomb'], ['🎯', 'target'], ['🚀', 'rocket'], ['🛡️', 'shield'], ['⭐', 'star'], ['🔥', 'fire']];
const pending = new Map();

async function verifyStart(interaction, store) {
  if (interaction.member.roles.cache.has(store.data.ids.verified)) return say(interaction, 'You are already verified.');
  const options = [...EMOJIS].sort(() => Math.random() - 0.5).slice(0, 5);
  const answer = Math.floor(Math.random() * options.length);
  pending.set(interaction.user.id, answer);
  setTimeout(() => pending.delete(interaction.user.id), 5 * 60_000).unref?.();
  return interaction.reply({
    flags: MessageFlags.Ephemeral,
    content: `Tap the **${options[answer][1]}** to verify.`,
    components: [new ActionRowBuilder().addComponents(options.map(([emoji], i) => new ButtonBuilder()
      .setCustomId(`verify:pick:${i}`).setEmoji(emoji).setStyle(ButtonStyle.Secondary)))],
  });
}

// 1st, 2nd, 3rd, 4th, 11th, 21st...
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// Counts people, not bots. Every bot added with permissions has its own role, which is how they are counted here.
const memberNumber = (guild) => Math.max(1, guild.memberCount - guild.roles.cache.filter((r) => r.tags?.botId).size);

const welcomeCard = (user, number) => new EmbedBuilder()
  .setColor(0x57f287)
  .setTitle(`👋 ${bold('Welcome')}, ${user.displayName}!`)
  .setDescription("It's lovely to have you with us. Enjoy your stay! 💚")
  .setThumbnail(user.displayAvatarURL({ size: 256 }))
  .setFooter({ text: `Our ${ordinal(number)} member` });

async function verifyPick(interaction, store, pick) {
  const answer = pending.get(interaction.user.id);
  pending.delete(interaction.user.id);
  if (answer === undefined || answer !== Number(pick)) {
    return interaction.update({ content: 'That was not it. Press **Verify** to try again.', components: [] });
  }
  const { ids, xp } = store.data;
  await interaction.member.roles.add(ids.verified, 'Verified');
  await levels.syncRankRole(interaction.member, levels.progress(xp[interaction.user.id] ?? 0).level, ids).catch(() => {});
  await interaction.update({ content: `✅ You're in! Say hi in <#${ids.general}> and pick your pings in <#${ids.roles}>.`, components: [] });
  const welcome = interaction.guild.channels.cache.get(ids.welcome) ?? interaction.guild.channels.cache.get(ids.general);
  await welcome?.send({
    embeds: [welcomeCard(interaction.user, memberNumber(interaction.guild))],
  }).catch((e) => console.error('Welcome message failed:', e.message));
}

// ---------- ping roles ----------
async function togglePing(interaction, store, key) {
  const role = PING_ROLES.find((r) => r.key === key);
  const id = role && store.data.ids[role.key];
  if (!id) return say(interaction, 'That role is missing. Ask an admin to run /setup.');
  const has = interaction.member.roles.cache.has(id);
  await (has ? interaction.member.roles.remove(id) : interaction.member.roles.add(id));
  return say(interaction, has ? `${role.emoji} You won't be pinged for ${role.text} anymore.` : `${role.emoji} You'll be pinged for ${role.text}.`);
}

// ---------- announcements and events ----------
const POSTS = {
  announce: { title: 'New announcement', channel: 'announcements', role: 'pingAnnouncements', emoji: '📢', color: 0x5865f2 },
  event: { title: 'New event', channel: 'events', role: 'pingEvents', emoji: '🎉', color: 0xe91e63 },
};

function postForm(interaction, kind) {
  const ping = interaction.options.getBoolean('ping') ?? true;
  const input = (id, label, style, max, required = true) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required),
  );
  return interaction.showModal(new ModalBuilder().setCustomId(`post:${kind}:${ping ? 1 : 0}`).setTitle(POSTS[kind].title).addComponents(
    input('title', 'Title', TextInputStyle.Short, 200),
    ...(kind === 'event' ? [input('when', 'When is it?', TextInputStyle.Short, 200)] : []),
    input('text', 'Text', TextInputStyle.Paragraph, 3500),
    input('image', 'Picture link (optional)', TextInputStyle.Short, 500, false),
  ));
}

async function publishPost(interaction, store, kind, ping) {
  const { ids } = store.data;
  if (!tickets.isStaff(interaction.member, ids)) return say(interaction, 'Only staff can do that.');
  const post = POSTS[kind];
  const channel = interaction.guild.channels.cache.get(ids[post.channel]);
  if (!channel) return say(interaction, 'That channel is missing. Ask an admin to run /setup.');
  const field = (id) => interaction.fields.getTextInputValue(id);
  const image = field('image').trim();
  if (image && !/^https?:\/\/\S+$/.test(image)) return say(interaction, 'The picture link must start with https://');
  const embed = new EmbedBuilder().setColor(post.color).setTitle(`${post.emoji} ${field('title')}`)
    .setDescription(field('text')).setFooter({ text: `Posted by ${interaction.user.displayName}` }).setTimestamp();
  if (kind === 'event') embed.addFields({ name: '🕒 When', value: field('when') });
  if (image) embed.setImage(image);
  const roleId = ids[post.role];
  await channel.send({
    ...(ping && { content: `<@&${roleId}>`, allowedMentions: { roles: [roleId] } }),
    embeds: [embed],
  });
  return say(interaction, `Posted in ${channel}.`);
}

async function publishSneakPeek(interaction, store) {
  const { ids } = store.data;
  if (!tickets.isStaff(interaction.member, ids)) return say(interaction, 'Only staff can do that.');
  const channel = interaction.guild.channels.cache.get(ids.sneakpeeks);
  if (!channel) return say(interaction, 'The sneak peeks channel is missing. Ask an admin to run /setup.');
  const file = interaction.options.getAttachment('file');
  if (!/^(image|video)\//.test(file.contentType ?? '')) return say(interaction, 'That file has to be a picture or a clip.');
  if (file.size > 10 * 1024 * 1024) return say(interaction, 'That file is too big. I can post up to 10 MB.');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const role = (interaction.options.getBoolean('ping') ?? true) && interaction.guild.roles.cache.has(ids.pingSneakpeeks) ? ids.pingSneakpeeks : null;
  const text = interaction.options.getString('text');
  // Uploaded again, because the link to a command's file stops working after a while.
  await channel.send({
    content: [`👀 ${bold('Sneak Peek')}${role ? ` <@&${role}>` : ''}`, text].filter(Boolean).join('\n'),
    allowedMentions: { roles: role ? [role] : [] },
    files: [{ attachment: file.url, name: file.name }],
  });
  return interaction.editReply(`Posted in ${channel}.`);
}

async function publishPoll(interaction, store) {
  const { ids } = store.data;
  if (!tickets.isStaff(interaction.member, ids)) return say(interaction, 'Only staff can do that.');
  const channel = interaction.guild.channels.cache.get(ids.polls);
  if (!channel) return say(interaction, 'The polls channel is missing. Ask an admin to run /setup.');
  const { options } = interaction;
  const answers = [1, 2, 3, 4, 5, 6].map((n) => options.getString(`answer${n}`)).filter(Boolean).map((text) => ({ text }));
  await channel.send({
    poll: {
      question: { text: options.getString('question') },
      answers,
      duration: options.getInteger('hours') ?? 24,
      allowMultiselect: options.getBoolean('several') ?? false,
    },
  });
  return say(interaction, `Poll posted in ${channel}.`);
}

// ---------- routing ----------
async function handle(interaction, store) {
  if (interaction.isChatInputCommand()) {
    switch (interaction.commandName) {
      case 'rank': return interaction.reply({ embeds: [levels.rankEmbed(interaction.options.getUser('user') ?? interaction.user, store)] });
      case 'leaderboard': return interaction.reply({ embeds: [levels.leaderboardEmbed(store)], allowedMentions: { parse: [] } });
      case 'announce':
      case 'event':
        if (!tickets.isStaff(interaction.member, store.data.ids)) return say(interaction, 'Only staff can do that.');
        return postForm(interaction, interaction.commandName);
      case 'sneakpeek': return publishSneakPeek(interaction, store);
      case 'poll': return publishPoll(interaction, store);
      case 'cleanup': return cleanup.preview(interaction, store);
      case 'setup': {
        if (!interaction.member.permissions.has(P.Administrator)) return say(interaction, 'Only admins can do that.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const done = await setupServer(interaction.guild, store);
        return interaction.editReply(done ? '✅ Everything is set up.' : 'Setup is already running.');
      }
      default: return undefined;
    }
  }
  if (!interaction.isButton() && !interaction.isModalSubmit()) return undefined;
  const [area, action, value] = interaction.customId.split(':');
  if (area === 'verify') return action === 'start' ? verifyStart(interaction, store) : verifyPick(interaction, store, value);
  if (area === 'cleanup') return cleanup.press(interaction, store, action);
  if (area === 'ping') return togglePing(interaction, store, action);
  if (area === 'post') return publishPost(interaction, store, action, value === '1');
  if (area === 'ticket') {
    if (action === 'new') return tickets.showForm(interaction, store, value);
    if (action === 'form') return tickets.create(interaction, store, value);
    if (action === 'close') return tickets.close(interaction, store);
    if (action === 'reopen') return tickets.reopen(interaction, store);
    if (action === 'delete') return tickets.remove(interaction, store);
  }
  return undefined;
}

function createBot() {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
    allowedMentions: { parse: ['users'] },
  });
  const stores = new Map();

  async function start(guild) {
    if (stores.has(guild.id)) return;
    const store = new Store(guild);
    for (let attempt = 1; ; attempt += 1) {
      try {
        await store.load();
        break;
      } catch (error) {
        console.error(`Could not read saved data (try ${attempt}):`, error.message);
        if (attempt >= 5) throw error;
        await new Promise((r) => { setTimeout(r, attempt * 3000); });
      }
    }
    stores.set(guild.id, store);
    await guild.commands.set(COMMANDS);
    if (!store.data.setupDone) {
      console.log(`Setting up ${guild.name}...`);
      await setupServer(guild, store);
    }
    await updateLayout(guild, store).catch((e) => console.error('Layout update failed:', e.message));
    console.log(`Ready in ${guild.name}`);
  }
  const startSafely = (guild) => start(guild).catch((e) => console.error(`Start failed in ${guild.name}:`, e));

  client.once(Events.ClientReady, async () => {
    console.log(`Logged in as ${client.user.tag}`);
    client.user.setActivity('Modern Pixel War');
    for (const guild of client.guilds.cache.values()) await startSafely(guild);
  });
  client.on(Events.GuildCreate, startSafely);
  client.on(Events.Error, (e) => console.error('Discord error:', e.message));
  client.on(Events.MessageCreate, (message) => {
    const store = stores.get(message.guildId);
    if (store) levels.onMessage(message, store).catch((e) => console.error('XP failed:', e.message));
  });
  client.on(Events.ChannelDelete, (channel) => {
    const store = stores.get(channel.guildId);
    if (store?.data.tickets[channel.id]) {
      delete store.data.tickets[channel.id];
      store.touch();
    }
  });
  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      const store = stores.get(interaction.guildId);
      if (!store) {
        if (interaction.isRepliable()) await say(interaction, 'I am still starting. Try again in a moment.');
        return;
      }
      await handle(interaction, store);
    } catch (error) {
      console.error('Interaction failed:', error);
      const content = 'Something went wrong. Try again, or tell staff.';
      if (!interaction.isRepliable()) return;
      await (interaction.deferred && !interaction.replied ? interaction.editReply(content)
        : interaction.replied ? interaction.followUp({ content, flags: MessageFlags.Ephemeral })
          : say(interaction, content)).catch(() => {});
    }
  });

  return { client, stores };
}

module.exports = { createBot, handle, ordinal, COMMANDS };
