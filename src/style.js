'use strict';
// Turns normal text into the "cool font" versions used in names.

const SMALL = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ',
  n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

/** bot commands -> ʙᴏᴛ ᴄᴏᴍᴍᴀɴᴅꜱ */
const small = (text) => [...text.toLowerCase()].map((c) => SMALL[c] ?? c).join('');

/** Verified -> 𝗩𝗲𝗿𝗶𝗳𝗶𝗲𝗱 */
const bold = (text) => [...text].map((c) => {
  const n = c.codePointAt(0);
  if (n >= 65 && n <= 90) return String.fromCodePoint(0x1d5d4 + n - 65);
  if (n >= 97 && n <= 122) return String.fromCodePoint(0x1d5ee + n - 97);
  if (n >= 48 && n <= 57) return String.fromCodePoint(0x1d7ec + n - 48);
  return c;
}).join('');

/** [🤖] ʙᴏᴛ-ᴄᴏᴍᴍᴀɴᴅꜱ. Discord removes plain [ ] from some text channel names, so 【】 is the backup. */
const channelName = (emoji, text, brackets = '[]') =>
  `${brackets[0]}${emoji}${brackets[1]}${small(text).replace(/\s+/g, '-')}`;

const voiceName = (emoji, text) => `[${emoji}] ${small(text)}`;
const roleName = (emoji, text) => `[${emoji}] ${bold(text)}`;
const categoryName = (emoji, text) => `━━ [${emoji}] ${bold(text.toUpperCase())} ━━`;

module.exports = { small, bold, channelName, voiceName, roleName, categoryName };
