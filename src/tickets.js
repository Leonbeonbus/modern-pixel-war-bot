'use strict';
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, ModalBuilder,
  OverwriteType, PermissionFlagsBits: P, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { STAFF_ROLES, TICKET_TYPES } = require('./layout');
const { bold, channelName } = require('./style');
const { overwrites, TALK } = require('./setup');

const typeOf = (value) => TICKET_TYPES.find((t) => t.value === value) ?? TICKET_TYPES[0];
const isStaff = (member, ids) => member.permissions.has(P.ManageChannels) || STAFF_ROLES.some((r) => member.roles.cache.has(ids[r.key]));
const say = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);

const opening = new Set();

const openTicketOf = (interaction, store) => Object.values(store.data.tickets)
  .find((t) => t.userId === interaction.user.id && t.open && interaction.guild.channels.cache.has(t.channelId));

async function showForm(interaction, store, value) {
  const existing = openTicketOf(interaction, store);
  if (existing) return say(interaction, `You already have an open ticket: <#${existing.channelId}>`);
  const type = typeOf(value);
  const input = (id, label, style, max, required) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required),
  );
  return interaction.showModal(new ModalBuilder().setCustomId(`ticket:form:${type.value}`).setTitle(type.label).addComponents(
    input('roblox', 'Your Roblox username', TextInputStyle.Short, 40, false),
    input('details', 'What happened?', TextInputStyle.Paragraph, 1500, true),
  ));
}

async function create(interaction, store, value) {
  if (opening.has(interaction.user.id)) return say(interaction, 'Your ticket is already being made.');
  opening.add(interaction.user.id);
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const existing = openTicketOf(interaction, store);
    if (existing) return await interaction.editReply(`You already have an open ticket: <#${existing.channelId}>`);
    const { guild, user } = interaction;
    const { ids } = store.data;
    const type = typeOf(value);
    const number = String(store.data.ticketCount + 1).padStart(4, '0');
    const channel = await guild.channels.create({
      name: channelName(type.emoji, `ticket ${number}`, ids.brackets),
      type: ChannelType.GuildText,
      parent: ids.catTickets,
      topic: `Ticket ${number} from ${user.username}`,
      permissionOverwrites: [...overwrites(guild, ids, 'staff'), { id: user.id, type: OverwriteType.Member, allow: TALK, deny: [] }],
    });
    store.data.ticketCount += 1;
    store.data.tickets[channel.id] = { channelId: channel.id, userId: user.id, number, type: type.value, open: true };

    const roblox = interaction.fields.getTextInputValue('roblox');
    await channel.send({
      content: `${user} ${STAFF_ROLES.map((r) => `<@&${ids[r.key]}>`).join(' ')}`,
      allowedMentions: { users: [user.id], roles: STAFF_ROLES.map((r) => ids[r.key]) },
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle(`${type.emoji} ${bold(`Ticket ${number}`)}: ${type.label}`)
        .setDescription(interaction.fields.getTextInputValue('details'))
        .addFields({ name: 'Roblox username', value: roblox || 'Not given' })
        .setFooter({ text: 'Staff will reply here. Send screenshots or clips if you have any.' })],
      components: [new ActionRowBuilder().addComponents(button('ticket:close', 'Close ticket', '🔒', ButtonStyle.Danger))],
    });
    await log(guild, store, `📬 Ticket ${number} (${type.label}) opened by ${user}: ${channel}`);
    await store.save().catch((e) => console.error('Could not save ticket:', e.message));
    return await interaction.editReply(`Your ticket is ready: ${channel}`);
  } finally {
    opening.delete(interaction.user.id);
  }
}

async function log(guild, store, content) {
  const channel = guild.channels.cache.get(store.data.ids.ticketlogs);
  await channel?.send({ content, allowedMentions: { parse: [] } }).catch((e) => console.error('Ticket log failed:', e.message));
}

async function close(interaction, store) {
  const ticket = store.data.tickets[interaction.channelId];
  if (!ticket) return say(interaction, 'This is not a ticket.');
  if (interaction.user.id !== ticket.userId && !isStaff(interaction.member, store.data.ids)) return say(interaction, 'Only staff or the person who opened it can close this.');
  if (!ticket.open) return say(interaction, 'This ticket is already closed.');
  ticket.open = false;
  await interaction.deferUpdate();
  // Fails if the person has left the server, which is fine.
  await interaction.channel.permissionOverwrites.edit(ticket.userId, { ViewChannel: false }, { type: OverwriteType.Member }).catch(() => {});
  await interaction.channel.send({
    embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription(`🔒 Closed by ${interaction.user}. Only staff can see this now.`)],
    components: [new ActionRowBuilder().addComponents(
      button('ticket:reopen', 'Reopen', '🔓', ButtonStyle.Success),
      button('ticket:delete', 'Delete', '🗑️', ButtonStyle.Danger),
    )],
  });
  await log(interaction.guild, store, `🔒 Ticket ${ticket.number} from <@${ticket.userId}> closed by ${interaction.user}`);
  store.touch();
}

async function reopen(interaction, store) {
  const ticket = store.data.tickets[interaction.channelId];
  if (!ticket || !isStaff(interaction.member, store.data.ids)) return say(interaction, 'Only staff can do that.');
  if (ticket.open) return say(interaction, 'This ticket is already open.');
  ticket.open = true;
  await interaction.update({ components: [] });
  await interaction.channel.permissionOverwrites.edit(ticket.userId, { ViewChannel: true }, { type: OverwriteType.Member }).catch(() => {});
  await interaction.channel.send({ content: `🔓 <@${ticket.userId}> your ticket is open again.`, allowedMentions: { users: [ticket.userId] } });
  await log(interaction.guild, store, `🔓 Ticket ${ticket.number} reopened by ${interaction.user}`);
  store.touch();
}

async function remove(interaction, store) {
  const ticket = store.data.tickets[interaction.channelId];
  if (!ticket || !isStaff(interaction.member, store.data.ids)) return say(interaction, 'Only staff can do that.');
  if (ticket.open) return say(interaction, 'Close the ticket first.');
  await interaction.reply('🗑️ Deleting this ticket...');
  await interaction.channel.delete('Ticket deleted by staff');
  delete store.data.tickets[ticket.channelId];
  await log(interaction.guild, store, `🗑️ Ticket ${ticket.number} from <@${ticket.userId}> deleted by ${interaction.user}`);
  store.touch();
}

module.exports = { showForm, create, close, reopen, remove, isStaff };
