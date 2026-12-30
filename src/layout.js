'use strict';
// Everything the bot creates in the server. Edit names, emojis and levels here.

const { PermissionFlagsBits: P } = require('discord.js');

// Highest role first.
const STAFF_ROLES = [
  { key: 'admin', emoji: '🔱', text: 'Admin', color: 0xe74c3c, hoist: true, permissions: [P.ManageChannels, P.ManageRoles, P.ManageMessages, P.KickMembers, P.BanMembers, P.ModerateMembers, P.MentionEveryone] },
  { key: 'mod', emoji: '🛡️', text: 'Moderator', color: 0x3498db, hoist: true, permissions: [P.ManageMessages, P.KickMembers, P.ModerateMembers] },
];

// Only for show: the server owner can already do everything.
const OWNER_ROLE = { key: 'owner', emoji: '👑', text: 'Owner', color: 0xffc83d, hoist: true, permissions: [] };

const LEVEL_ROLES = [
  { level: 100, emoji: '🌟', text: 'General', color: 0xffd700 },
  { level: 75, emoji: '🦅', text: 'Colonel', color: 0xe67e22 },
  { level: 50, emoji: '⚔️', text: 'Major', color: 0xe91e63 },
  { level: 35, emoji: '🎯', text: 'Captain', color: 0x9b59b6 },
  { level: 20, emoji: '💥', text: 'Sergeant', color: 0x1abc9c },
  { level: 10, emoji: '🔫', text: 'Corporal', color: 0x2ecc71 },
  { level: 5, emoji: '🪖', text: 'Private', color: 0x7f8c4d },
].map((r) => ({ ...r, key: `level${r.level}`, hoist: true, permissions: [] }));

const PING_ROLES = [
  { key: 'pingAnnouncements', emoji: '📢', text: 'Announcements', color: 0x95a5a6, permissions: [] },
  { key: 'pingEvents', emoji: '🎉', text: 'Events', color: 0x95a5a6, permissions: [] },
];

const VERIFIED_ROLE = { key: 'verified', emoji: '✅', text: 'Verified', color: 0x57f287, permissions: [] };

const ROLES = [OWNER_ROLE, ...STAFF_ROLES, ...LEVEL_ROLES, VERIFIED_ROLE, ...PING_ROLES];

// access: gate = only people who are not verified yet, open = everyone can read, read = verified can read,
//         chat = verified can talk, staff = staff only, private = bot and server owner only
// forum: true makes a forum. Discord may only allow that with Community on, so it falls back to a normal channel.
const SUGGESTION_TAGS = [
  { name: 'Weapons', emoji: '🔫' }, { name: 'Vehicles', emoji: '✈️' }, { name: 'Maps', emoji: '🗺️' },
  { name: 'Game modes', emoji: '🚩' }, { name: 'Discord', emoji: '💬' },
  { name: 'Planned', emoji: '📌', moderated: true }, { name: 'Added', emoji: '✅', moderated: true }, { name: 'Declined', emoji: '❌', moderated: true },
];
const BUG_TAGS = [
  { name: 'PC', emoji: '🖥️' }, { name: 'Mobile', emoji: '📱' }, { name: 'Console', emoji: '🎮' },
  { name: 'Fixed', emoji: '✅', moderated: true }, { name: 'Looking into it', emoji: '🔍', moderated: true },
];

const CATEGORIES = [
  {
    key: 'catStart', emoji: '🚪', text: 'Start here',
    channels: [
      { key: 'welcome', emoji: '👋', text: 'welcome', access: 'open', topic: 'Welcome to Modern Pixel War' },
      { key: 'verify', emoji: '✅', text: 'verify', access: 'gate', topic: 'Press the button to get into the server' },
      { key: 'rules', emoji: '📜', text: 'rules', access: 'open', topic: 'Read these before you chat' },
      { key: 'roles', emoji: '🔔', text: 'get roles', access: 'read', topic: 'Pick which pings you want' },
      { key: 'faq', emoji: '❓', text: 'faq', access: 'read', topic: 'Quick answers' },
    ],
  },
  {
    key: 'catInfo', emoji: '📢', text: 'Info',
    channels: [
      { key: 'announcements', emoji: '📢', text: 'announcements', access: 'read', topic: 'News about Modern Pixel War' },
      { key: 'updatelog', emoji: '🛠️', text: 'update log', access: 'read', topic: 'What changed in each game update' },
      { key: 'sneakpeeks', emoji: '👀', text: 'sneak peeks', access: 'read', topic: 'A look at what is coming' },
      { key: 'events', emoji: '🎉', text: 'events', access: 'read', topic: 'Events in the game and in the server' },
      { key: 'giveaways', emoji: '🎁', text: 'giveaways', access: 'read', topic: 'Win things here' },
      { key: 'polls', emoji: '📊', text: 'polls', access: 'read', topic: 'Vote on what happens next. Staff post with /poll' },
    ],
  },
  {
    key: 'catCommunity', emoji: '💬', text: 'Community',
    channels: [
      { key: 'general', emoji: '💬', text: 'general', access: 'chat', topic: 'Talk about anything. Chatting gives you XP' },
      { key: 'gamechat', emoji: '🎮', text: 'game chat', access: 'chat', topic: 'Capture the flag, infantry, tanks, jets and everything else in Modern Pixel War' },
      { key: 'squads', emoji: '🎭', text: 'find a roleplay', access: 'chat', topic: 'Find people to roleplay with in private servers' },
      { key: 'media', emoji: '📸', text: 'clips and pics', access: 'chat', topic: 'Post your best moments' },
      { key: 'memes', emoji: '😂', text: 'memes', access: 'chat', topic: 'Post your memes' },
      { key: 'fanart', emoji: '🎨', text: 'fan art', access: 'chat', topic: 'Show your drawings, builds and edits' },
      { key: 'offtopic', emoji: '🌍', text: 'off topic', access: 'chat', topic: 'Anything that is not about the game' },
      { key: 'suggestions', emoji: '💡', text: 'suggestions', access: 'chat', forum: true, tags: SUGGESTION_TAGS, topic: 'One idea per post. Search first to see if someone already suggested it, and vote with 👍.' },
      { key: 'bugs', emoji: '🐛', text: 'bug reports', access: 'chat', forum: true, tags: BUG_TAGS, topic: 'Tell us what happened, how to make it happen again, and what you play on. Add a picture or clip if you can.' },
    ],
  },
  {
    key: 'catBot', emoji: '🤖', text: 'Bot',
    channels: [
      { key: 'commands', emoji: '🤖', text: 'bot commands', access: 'chat', topic: 'Use /rank and /leaderboard here' },
      { key: 'levelups', emoji: '⭐', text: 'level ups', access: 'read', topic: 'New levels and ranks' },
    ],
  },
  {
    key: 'catSupport', emoji: '🎫', text: 'Support',
    channels: [
      { key: 'tickets', emoji: '🎫', text: 'create a ticket', access: 'read', topic: 'Need help? Open a private ticket' },
    ],
  },
  {
    key: 'catVoice', emoji: '🔊', text: 'Voice',
    channels: [
      { key: 'voiceLounge', emoji: '🔊', text: 'lounge', access: 'chat', voice: true },
      { key: 'voiceSquad1', emoji: '🚩', text: 'team 1', access: 'chat', voice: true },
      { key: 'voiceSquad2', emoji: '🚩', text: 'team 2', access: 'chat', voice: true },
      { key: 'voiceRoleplay', emoji: '🎭', text: 'roleplay', access: 'chat', voice: true },
    ],
  },
  {
    key: 'catStaff', emoji: '🛡️', text: 'Staff',
    channels: [
      { key: 'staffchat', emoji: '🛡️', text: 'staff chat', access: 'staff', topic: 'Staff only. Use /announce and /event to post' },
      { key: 'ticketlogs', emoji: '📁', text: 'ticket logs', access: 'staff', topic: 'Opened, closed and deleted tickets' },
      { key: 'voiceStaff', emoji: '🛡️', text: 'staff voice', access: 'staff', voice: true },
      { key: 'data', emoji: '💾', text: 'bot data', access: 'private', topic: 'mpw-bot-data - do not delete, levels are saved here' },
    ],
  },
  { key: 'catTickets', emoji: '📨', text: 'Open tickets', access: 'staff', channels: [] },
];

const RULES = [
  '**1.** Be respectful. No bullying, hate or threats.',
  '**2.** No spam, ads or random server invites.',
  '**3.** Keep it safe for all ages. Nothing sexual or gory.',
  '**4.** No cheats, exploits, scams or account trading.',
  '**5.** Never share personal info: yours or anyone else\'s.',
  '**6.** Follow the Discord and Roblox rules, and listen to staff.',
];

const TICKET_TYPES = [
  { value: 'help', emoji: '❓', label: 'Help', description: 'Questions about the game or server' },
  { value: 'bug', emoji: '🐛', label: 'Bug report', description: 'Something in the game is broken' },
  { value: 'report', emoji: '🚨', label: 'Report a player', description: 'Cheating, scamming or bad behaviour' },
  { value: 'purchase', emoji: '💎', label: 'Purchase problem', description: 'You bought something and did not get it' },
];

module.exports = { ROLES, OWNER_ROLE, STAFF_ROLES, LEVEL_ROLES, PING_ROLES, VERIFIED_ROLE, CATEGORIES, RULES, TICKET_TYPES };
