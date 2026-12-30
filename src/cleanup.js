'use strict';
// /cleanup: deletes channels and roles this bot did not make. Shows the exact list first and
// only deletes what was on that list, after the same admin presses the button.

const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits: P } = require('discord.js');
const { ROLES, CATEGORIES } = require('./layout');

const EXPIRES = 10 * 60_000;
const previews = new Map();

const ownKeys = () => ({
  roles: ROLES.map((r) => r.key),
  channels: CATEGORIES.flatMap((c) => [c.key, ...c.channels.map((ch) => ch.key)]),
});

function plan(guild, store) {
  const { ids, tickets } = store.data;
  const keys = ownKeys();
  const complete = keys.roles.every((k) => guild.roles.cache.has(ids[k])) && keys.channels.every((k) => guild.channels.cache.has(ids[k]));
  if (!complete) return null;

  const keepRoles = new Set(keys.roles.map((k) => ids[k]));
  const keepChannels = new Set([...keys.channels.map((k) => ids[k]), ...Object.keys(tickets)]);
  // Discord does not allow deleting these while Community is on.
  const locked = new Set([guild.rulesChannelId, guild.publicUpdatesChannelId, guild.safetyAlertsChannelId].filter(Boolean));

  const channels = [...guild.channels.cache.values()].filter((c) => !c.isThread?.() && !keepChannels.has(c.id));
  // Managed roles belong to other bots, integrations and server boosts.
  const roles = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed && !keepRoles.has(r.id));
  return {
    channels: channels.filter((c) => !locked.has(c.id) && c.deletable),
    roles: roles.filter((r) => r.editable),
    stuckChannels: channels.filter((c) => locked.has(c.id) || !c.deletable),
    stuckRoles: roles.filter((r) => !r.editable),
  };
}

const kind = (c) => (c.type === ChannelType.GuildCategory ? 'category' : c.type === ChannelType.GuildVoice ? 'voice' : 'channel');

async function preview(interaction, store) {
  if (!interaction.member.permissions.has(P.Administrator)) return interaction.reply({ content: 'Only admins can do that.', flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await interaction.guild.channels.fetch();
  await interaction.guild.roles.fetch();
  const p = plan(interaction.guild, store);
  if (!p) return interaction.editReply('Some of my own channels or roles are missing. Run /setup first, so I know what to keep.');
  const stuck = [
    p.stuckRoles.length && `I can't delete ${p.stuckRoles.length} role(s) above mine. Drag my role to the top in Server Settings > Roles, then run /cleanup again.`,
    p.stuckChannels.length && `I can't delete ${p.stuckChannels.length} channel(s), because Discord needs them for Community or I don't have access.`,
  ].filter(Boolean).join('\n');
  const total = p.channels.length + p.roles.length;
  if (!total) return interaction.editReply(`Nothing to delete.\n${stuck}`.trim());

  const list = [
    `CHANNELS TO DELETE (${p.channels.length})`, ...p.channels.map((c) => `- ${c.name} (${kind(c)})`),
    '', `ROLES TO DELETE (${p.roles.length})`, ...p.roles.map((r) => `- ${r.name}`),
    '', `CANNOT DELETE (${p.stuckChannels.length + p.stuckRoles.length})`, ...[...p.stuckChannels, ...p.stuckRoles].map((x) => `- ${x.name}`),
  ].join('\n');
  previews.set(interaction.user.id, { guildId: interaction.guildId, at: Date.now(), channels: p.channels.map((c) => c.id), roles: p.roles.map((r) => r.id) });
  return interaction.editReply({
    content: `⚠️ This deletes **${p.channels.length} channels** with all their messages and **${p.roles.length} roles**. It can't be undone. Check the list first.\n${stuck}`,
    files: [new AttachmentBuilder(Buffer.from(list), { name: 'to-delete.txt' })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('cleanup:go').setLabel(`Delete these ${total}`).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('cleanup:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    )],
  });
}

async function press(interaction, store, action) {
  const saved = previews.get(interaction.user.id);
  previews.delete(interaction.user.id);
  if (action !== 'go') return interaction.update({ content: 'Cancelled. Nothing was deleted.', components: [], files: [], attachments: [] });
  if (!interaction.member.permissions.has(P.Administrator)) return interaction.update({ content: 'Only admins can do that.', components: [] });
  if (!saved || saved.guildId !== interaction.guildId || Date.now() - saved.at > EXPIRES) {
    return interaction.update({ content: 'That list is too old. Run /cleanup again.', components: [] });
  }
  await interaction.update({ content: 'Deleting... I will post the result in staff chat.', components: [] });
  const p = plan(interaction.guild, store);
  if (!p) return interaction.editReply('Some of my own channels or roles are missing. Nothing was deleted.');
  const reason = `Cleanup by ${interaction.user.username}`;
  let done = 0;
  const failed = [];
  for (const item of [...p.channels.filter((c) => saved.channels.includes(c.id)), ...p.roles.filter((r) => saved.roles.includes(r.id))]) {
    try {
      await item.delete(reason);
      done += 1;
    } catch (error) {
      failed.push(item.name);
      console.error(`Cleanup could not delete ${item.name}:`, error.message);
    }
  }
  console.log(`Cleanup finished: ${done} deleted, ${failed.length} failed`);
  const staff = interaction.guild.channels.cache.get(store.data.ids.staffchat);
  return staff?.send({
    content: `🧹 ${interaction.user} cleaned up the server: ${done} channels and roles deleted.${failed.length ? ` Could not delete: ${failed.join(', ')}`.slice(0, 1500) : ''}`,
    allowedMentions: { parse: [] },
  });
}

module.exports = { preview, press, plan };
