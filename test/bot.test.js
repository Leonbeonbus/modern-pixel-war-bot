'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, ChannelType, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const { Store } = require('../src/store');
const { setupServer, updateLayout } = require('../src/setup');
const { handle, ordinal, COMMANDS } = require('../src/bot');
const levels = require('../src/levels');
const { ROLES, CATEGORIES } = require('../src/layout');

let next = 1000;
const id = () => String(++next);
const json = (x) => (x?.toJSON ? x.toJSON() : x);

// A small stand-in for a Discord server. stripBrackets copies Discord removing [ ] from text channel names.
function fakeGuild({ stripBrackets = false, forums = true } = {}) {
  const files = new Map();
  const client = { user: { id: 'bot' } };
  const roles = new Collection([['everyone', { id: 'everyone', name: '@everyone' }]]);
  const channels = new Collection();
  const guild = { id: 'guild', name: 'Test', client, files, memberCount: 7 };
  const owner = { user: { username: 'leon' }, roles: { cache: new Collection(), add: async (r) => owner.roles.cache.set(r, true) } };
  guild.fetchOwner = async () => owner;
  const clean = (name, type) => (stripBrackets && type === ChannelType.GuildText ? name.replace(/[[\]]/g, '') : name);

  guild.roles = {
    cache: roles, setPositions: async (l) => l.forEach((x) => assert.ok(roles.has(x.role))), everyone: roles.get('everyone'), fetch: async () => roles,
    create: async (o) => { assert.ok(o.name.length <= 100); const r = { id: id(), ...o, edit: async (e) => Object.assign(r, e) }; roles.set(r.id, r); return r; },
  };
  guild.channels = {
    cache: channels, fetch: async () => channels, setPositions: async (l) => l.forEach((x) => assert.ok(channels.has(x.channel))),
    create: async (o) => {
      if (o.type === ChannelType.GuildForum && !forums) throw new Error('Community only');
      assert.ok(o.name.length <= 100);
      for (const w of o.permissionOverwrites ?? []) assert.ok(w.id, `missing id in ${o.name}`);
      const sent = new Collection();
      const c = {
        id: id(), ...o, name: clean(o.name, o.type), sent, guild,
        edit: async (e) => { Object.assign(c, e); if (e.name) c.name = clean(e.name, o.type); return c; },
        setName: async (n) => { c.name = clean(n, o.type); return c; },
        delete: async () => { channels.delete(c.id); },
        toString: () => `<#${c.id}>`,
        permissionOverwrites: { edits: [], edit: async (...a) => { c.permissionOverwrites.edits.push(a); } },
        send: async (p) => {
          (p.embeds ?? []).forEach(json); (p.components ?? []).forEach(json);
          const m = { id: id(), author: { id: 'bot' }, payload: p, createdTimestamp: next, attachments: new Collection() };
          for (const f of p.files ?? []) { const url = `file:${m.id}`; files.set(url, String(f.attachment)); m.attachments.set(m.id, { name: f.name, url }); }
          m.edit = async (q) => { m.payload = q; return m; };
          m.delete = async () => { sent.delete(m.id); };
          sent.set(m.id, m);
          return m;
        },
        messages: { fetch: async (q) => (typeof q === 'string' ? sent.get(q) ?? Promise.reject(new Error('gone')) : sent) },
      };
      channels.set(c.id, c);
      return c;
    },
  };
  return guild;
}

const storeFor = (guild) => new Store(guild, { delay: 5, download: async (url) => guild.files.get(url) });

function member(guild, userId, roleIds = [], permissions = []) {
  const cache = new Collection(roleIds.map((r) => [r, true]));
  const each = (x, fn) => (Array.isArray(x) ? x : [x]).forEach((r) => { assert.ok(r); fn(r); });
  return { id: userId, permissions: new PermissionsBitField(permissions), roles: { cache, add: async (r) => each(r, (x) => cache.set(x, true)), remove: async (r) => each(r, (x) => cache.delete(x)) } };
}

function press(guild, m, customId, { fields, channelId } = {}) {
  const out = [];
  const record = (kind) => async (p) => { (p?.components ?? []).forEach(json); (p?.embeds ?? []).forEach(json); out.push([kind, p]); };
  const user = { id: m.id, username: m.id, displayName: m.id, toString: () => `<@${m.id}>`, displayAvatarURL: () => 'https://example.com/a.png' };
  return {
    out, guild, user, member: m, guildId: guild.id, customId, channelId, channel: guild.channels.cache.get(channelId),
    isChatInputCommand: () => false, isButton: () => !fields, isModalSubmit: () => Boolean(fields), isRepliable: () => true,
    fields: { getTextInputValue: (k) => fields[k] ?? '' },
    reply: record('reply'), update: record('update'), deferReply: record('defer'), deferUpdate: record('defer'), editReply: record('edit'),
    showModal: async (x) => { out.push(['modal', x.toJSON()]); },
  };
}

for (const stripBrackets of [false, true]) {
  test(`setup builds the server once (brackets stripped: ${stripBrackets})`, async () => {
    const guild = fakeGuild({ stripBrackets });
    const store = storeFor(guild);
    await setupServer(guild, store);
    const counts = () => [guild.roles.cache.size, guild.channels.cache.size];
    const first = counts();
    assert.deepEqual(first, [ROLES.length + 1, CATEGORIES.length + CATEGORIES.flatMap((c) => c.channels).length]);
    const commands = guild.channels.cache.get(store.data.ids.commands).name;
    assert.equal(commands, stripBrackets ? '【🤖】ʙᴏᴛ-ᴄᴏᴍᴍᴀɴᴅꜱ' : '[🤖]ʙᴏᴛ-ᴄᴏᴍᴍᴀɴᴅꜱ');

    await setupServer(guild, store);
    assert.deepEqual(counts(), first, 'running again adds nothing');
    assert.equal(guild.channels.cache.get(store.data.ids.verify).sent.size, 1, 'panel is edited, not reposted');

    store.data.ids = {};
    await setupServer(guild, store);
    assert.deepEqual(counts(), first, 'finds its own channels by name if the save is lost');
  });
}

test('data survives a restart and a failed read never wipes it', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  store.data.xp.leon = 1234;
  await store.save();
  assert.equal(guild.channels.cache.get(store.data.ids.data).sent.size, 1, 'only the newest save is kept');
  const again = await storeFor(guild).load();
  assert.equal(again.data.xp.leon, 1234);
  assert.equal(again.data.setupDone, true);
  await assert.rejects(new Store(guild, { download: async () => { throw new Error('offline'); } }).load());
});

test('verification gives the role only for the right emoji', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const m = member(guild, 'newbie');
  const names = { helmet: '🪖', helicopter: '🚁', bomb: '💣', target: '🎯', rocket: '🚀', shield: '🛡️', star: '⭐', fire: '🔥' };
  const challenge = async () => {
    const i = press(guild, m, 'verify:start');
    await handle(i, store);
    const p = i.out[0][1];
    const want = names[p.content.match(/\*\*(\w+)\*\*/)[1]];
    return p.components[0].toJSON().components.findIndex((b) => b.emoji.name === want);
  };
  const right = await challenge();
  await handle(press(guild, m, `verify:pick:${(right + 1) % 5}`), store);
  assert.ok(!m.roles.cache.has(store.data.ids.verified));
  await handle(press(guild, m, `verify:pick:${right}`), store);
  assert.ok(!m.roles.cache.has(store.data.ids.verified), 'an old challenge cannot be reused');
  guild.memberCount = 4;
  guild.roles.cache.set('botrole', { id: 'botrole', name: 'bot', tags: { botId: 'bot' } });
  await handle(press(guild, m, `verify:pick:${await challenge()}`), store);
  const card = guild.channels.cache.get(store.data.ids.welcome).sent.last().payload.embeds[0].toJSON();
  assert.match(card.title, /newbie!$/);
  assert.equal(card.footer.text, 'Our 3rd member');
  assert.ok(card.thumbnail.url);
  assert.doesNotMatch(JSON.stringify(card), /infantry|tank|jet/i);
  assert.ok(m.roles.cache.has(store.data.ids.verified));
});

test('chatting gives XP with a cooldown and swaps rank roles', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const m = member(guild, 'chatter');
  const message = { author: { id: 'chatter', bot: false, toString: () => '<@chatter>' }, member: m, guild, guildId: guild.id, channelId: 'x' };
  const say = (now) => levels.onMessage(message, store, { now, random: () => 0 });
  await say(1e6); await say(1e6 + 1000);
  assert.equal(store.data.xp.chatter, 15);
  const total = (level) => Array.from({ length: level }, (_, l) => levels.needed(l)).reduce((a, b) => a + b, 0);
  store.data.xp.chatter = total(5) - 1;
  assert.equal(await say(2e6), 5);
  assert.ok(m.roles.cache.has(store.data.ids.level5));
  store.data.xp.chatter = total(10) - 1;
  assert.equal(await say(3e6), 10);
  assert.ok(m.roles.cache.has(store.data.ids.level10) && !m.roles.cache.has(store.data.ids.level5));
  assert.equal(guild.channels.cache.get(store.data.ids.levelups).sent.size, 2);
  levels.rankEmbed({ id: 'chatter', username: 'c', displayAvatarURL: () => 'https://example.com/a.png' }, store).toJSON();
  levels.leaderboardEmbed(store).toJSON();
});

test('ping roles toggle', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const m = member(guild, 'u');
  await handle(press(guild, m, 'ping:pingEvents'), store);
  assert.ok(m.roles.cache.has(store.data.ids.pingEvents));
  await handle(press(guild, m, 'ping:pingEvents'), store);
  assert.ok(!m.roles.cache.has(store.data.ids.pingEvents));
});

test('ticket: open, one at a time, close, reopen, delete', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const user = member(guild, 'player');
  const staff = member(guild, 'mod', [store.data.ids.mod]);
  const form = press(guild, user, 'ticket:new:bug');
  await handle(form, store);
  assert.equal(form.out[0][0], 'modal');
  await handle(press(guild, user, 'ticket:form:bug', { fields: { details: 'It broke', roblox: 'player1' } }), store);
  const [channelId] = Object.keys(store.data.tickets);
  assert.ok(channelId);
  const second = press(guild, user, 'ticket:new:help');
  await handle(second, store);
  assert.match(second.out[0][1].content, /already have/);

  const stranger = press(guild, member(guild, 'stranger'), 'ticket:close', { channelId });
  await handle(stranger, store);
  assert.ok(store.data.tickets[channelId].open);
  await handle(press(guild, user, 'ticket:close', { channelId }), store);
  assert.equal(store.data.tickets[channelId].open, false);
  await handle(press(guild, user, 'ticket:delete', { channelId }), store);
  assert.ok(guild.channels.cache.has(channelId), 'players cannot delete');
  await handle(press(guild, staff, 'ticket:reopen', { channelId }), store);
  assert.ok(store.data.tickets[channelId].open);
  await handle(press(guild, staff, 'ticket:close', { channelId }), store);
  await handle(press(guild, staff, 'ticket:delete', { channelId }), store);
  assert.ok(!guild.channels.cache.has(channelId));
  assert.deepEqual(store.data.tickets, {});
});

test('only staff can post, and the right role is pinged', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const fields = { title: 'Double XP', when: 'Saturday', text: 'Be there' };
  const events = guild.channels.cache.get(store.data.ids.events);
  await handle(press(guild, member(guild, 'u'), 'post:event:1', { fields }), store);
  assert.equal(events.sent.size, 0);
  await handle(press(guild, member(guild, 'm', [], [P.ManageChannels]), 'post:event:1', { fields }), store);
  assert.deepEqual(events.sent.first().payload.allowedMentions.roles, [store.data.ids.pingEvents]);
});

test('commands are valid', () => assert.equal(COMMANDS.length, 8));

test('cleanup deletes only what was listed, never its own or locked things', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const own = [...guild.channels.cache.keys(), ...guild.roles.cache.keys()];
  const add = (cache, id, extra) => cache.set(id, { id, name: id, type: 0, deletable: true, editable: true, delete: async () => cache.delete(id), ...extra });
  const { cache: channels } = guild.channels;
  const { cache: roles } = guild.roles;
  add(channels, 'template-chat'); add(channels, 'community-rules');
  add(roles, 'template-role'); add(roles, 'booster', { managed: true }); add(roles, 'above-bot', { editable: false });
  guild.rulesChannelId = 'community-rules';
  const admin = member(guild, 'owner', [], [P.Administrator]);
  const run = (m) => { const i = press(guild, m, ''); i.isChatInputCommand = () => true; i.commandName = 'cleanup'; return i; };

  const nobody = run(member(guild, 'nobody'));
  await handle(nobody, store);
  assert.match(nobody.out[0][1].content, /Only admins/);
  await handle(press(guild, admin, 'cleanup:go'), store);
  assert.ok(channels.has('template-chat'), 'nothing happens without a list first');

  await handle(run(admin), store);
  add(channels, 'made-after-list');
  await handle(press(guild, member(guild, 'other', [], [P.Administrator]), 'cleanup:go'), store);
  assert.ok(channels.has('template-chat'), 'someone else cannot confirm');
  await handle(press(guild, admin, 'cleanup:go'), store);
  assert.ok(!channels.has('template-chat') && !roles.has('template-role'));
  for (const id of ['community-rules', 'made-after-list']) assert.ok(channels.has(id));
  for (const id of ['booster', 'above-bot']) assert.ok(roles.has(id));
  assert.ok(own.every((id) => channels.has(id) || roles.has(id)));

  store.data.ids.general = 'gone';
  const unsure = run(admin);
  await handle(unsure, store);
  assert.match(unsure.out[1][1], /Run \/setup first/);
});

test('old servers get the new channel names once, and later renames are kept', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const { ids } = store.data;
  const team = guild.channels.cache.get(ids.squads);
  const voice = guild.channels.cache.get(ids.voiceSquad1);
  team.name = '[🪖]old'; voice.name = 'old'; voice.userLimit = 4;
  delete store.data.layoutVersion;
  await updateLayout(guild, store);
  assert.equal(team.name, '[🎭]ꜰɪɴᴅ-ᴀ-ʀᴏʟᴇᴘʟᴀʏ');
  assert.equal(voice.name, '[🚩] ᴛᴇᴀᴍ 1');
  assert.equal(voice.userLimit, 0);
  store.data.layoutVersion = 2;
  voice.name = 'my voice';
  await updateLayout(guild, store);
  assert.equal(voice.name, 'my voice', 'only what changed since version 2 is renamed');
  team.name = 'my own name';
  await updateLayout(guild, store);
  assert.equal(team.name, 'my own name');
});

test('version 3 servers get the new channels, a forum and the owner role', async () => {
  for (const forums of [true, false]) {
    const guild = fakeGuild({ forums });
    const store = storeFor(guild);
    await setupServer(guild, store);
    const { ids } = store.data;
    // Put it back to how version 3 looked.
    for (const k of ['welcome', 'faq', 'updatelog', 'sneakpeeks', 'giveaways', 'polls', 'memes', 'fanart', 'offtopic', 'bugs', 'voiceRoleplay', 'voiceStaff', 'suggestions']) {
      guild.channels.cache.delete(ids[k]); delete ids[k];
    }
    guild.roles.cache.delete(ids.owner); delete ids.owner;
    const old = await guild.channels.create({ name: '[💡]ꜱᴜɢɢᴇꜱᴛɪᴏɴꜱ', type: ChannelType.GuildText });
    ids.suggestions = old.id;
    store.data.layoutVersion = 3;
    await updateLayout(guild, store);
    assert.equal(store.data.layoutVersion, 8);
    const suggestions = guild.channels.cache.get(store.data.ids.suggestions);
    assert.equal(suggestions.type, forums ? ChannelType.GuildForum : ChannelType.GuildText);
    assert.equal(guild.channels.cache.has(old.id), !forums, 'empty old channel is replaced only when the forum exists');
    assert.ok((await guild.fetchOwner()).roles.cache.has(store.data.ids.owner));
    assert.equal(guild.channels.cache.get(store.data.ids.welcome).sent.size, 1);
    assert.equal(guild.channels.cache.size, CATEGORIES.length + CATEGORIES.flatMap((c) => c.channels).length);
  }
});

test('an old channel with messages is kept when the forum is made', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  guild.channels.cache.delete(store.data.ids.suggestions);
  const old = await guild.channels.create({ name: '[💡]ꜱᴜɢɢᴇꜱᴛɪᴏɴꜱ', type: ChannelType.GuildText });
  await old.send({ content: 'an idea' });
  store.data.ids.suggestions = old.id;
  await setupServer(guild, store);
  assert.ok(guild.channels.cache.has(old.id));
  assert.notEqual(store.data.ids.suggestions, old.id);
});

test('polls: staff only', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const polls = guild.channels.cache.get(store.data.ids.polls);
  const run = (m) => {
    const i = press(guild, m, '');
    const values = { question: 'Next map?', answer1: 'City', answer2: 'Desert' };
    return Object.assign(i, { isChatInputCommand: () => true, commandName: 'poll', options: { getString: (k) => values[k] ?? null, getInteger: () => null, getBoolean: () => null } });
  };
  await handle(run(member(guild, 'u')), store);
  assert.equal(polls.sent.size, 0);
  await handle(run(member(guild, 'm', [store.data.ids.mod])), store);
  const { poll } = polls.sent.first().payload;
  assert.deepEqual([poll.answers.length, poll.duration, poll.allowMultiselect], [2, 24, false]);
});

test('ordinals', () => assert.deepEqual([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']));

test('the bot removes only its own rules and faq messages and never posts there again', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const { ids } = store.data;
  const rules = guild.channels.cache.get(ids.rules);
  const faq = guild.channels.cache.get(ids.faq);
  assert.equal(rules.sent.size + faq.sent.size, 0);
  ids.panel_rules = (await rules.send({ content: 'bot rules' })).id;
  const mine = await rules.send({ content: 'written by Leon' });
  mine.author = { id: 'leon' };
  ids.panel_faq = 'already deleted by Leon';
  store.data.layoutVersion = 6;
  await updateLayout(guild, store);
  await setupServer(guild, store);
  assert.deepEqual([...rules.sent.keys()], [mine.id]);
  assert.equal(faq.sent.size, 0);
  assert.ok(!('panel_rules' in ids) && !('panel_faq' in ids));
});

test('version 7 servers get the sneak peek role, and deleted channels stay deleted', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const { ids } = store.data;
  guild.roles.cache.delete(ids.pingSneakpeeks); delete ids.pingSneakpeeks;
  guild.channels.cache.delete(ids.memes);
  const welcome = guild.channels.cache.get(ids.welcome);
  welcome.sent.clear();
  const before = guild.channels.cache.size;
  store.data.layoutVersion = 7;
  await updateLayout(guild, store);
  assert.equal(store.data.layoutVersion, 8);
  assert.ok(guild.roles.cache.has(ids.pingSneakpeeks));
  assert.equal(guild.channels.cache.size, before);
  assert.equal(welcome.sent.size, 0, 'a deleted welcome message is not posted again');
  const panel = guild.channels.cache.get(ids.roles).sent;
  assert.equal(panel.size, 1);
  assert.equal(panel.first().payload.components[0].toJSON().components.length, 3);
});

test('sneak peeks: staff only, pictures and clips only, pings the role', async () => {
  const guild = fakeGuild();
  const store = storeFor(guild);
  await setupServer(guild, store);
  const { ids } = store.data;
  const channel = guild.channels.cache.get(ids.sneakpeeks);
  const run = (m, file) => Object.assign(press(guild, m, ''), {
    isChatInputCommand: () => true, commandName: 'sneakpeek',
    options: { getAttachment: () => file, getString: () => 'New jet @everyone', getBoolean: () => null },
  });
  const image = { url: 'https://example.com/a.png', name: 'a.png', size: 1000, contentType: 'image/png' };
  const staff = member(guild, 'm', [ids.mod]);
  await handle(run(member(guild, 'u'), image), store);
  await handle(run(staff, { ...image, contentType: 'application/zip' }), store);
  await handle(run(staff, { ...image, size: 20 * 1024 * 1024 }), store);
  assert.equal(channel.sent.size, 0);
  await handle(run(staff, image), store);
  assert.deepEqual(channel.sent.first().payload.allowedMentions, { roles: [ids.pingSneakpeeks] });
});
