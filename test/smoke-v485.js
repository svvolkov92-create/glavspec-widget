'use strict';
// 4.85 walkthrough: people cards — «Аккуратная» (any theme) and its «Тандем» look; nothing overlaps, a row is even.
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');

const outDir = process.argv.at(-1);
const log = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const dataDir = path.join(app.getPath('appData'), 'GlavspecWidget');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ notifyHour: 23 }));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message, line, source) => { if (level >= 2) log.push(`[console ${level}] ${message} (${source}:${line})`); });
  win.webContents.once('did-finish-load', async () => {
    if (win.webContents.getURL().startsWith('data:')) return;
    const js = code => win.webContents.executeJavaScript(code);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    // no word of a number cell leaves its cell; every card of a row ends at the same line
    const tidy = () => js(`(() => {
      const bad = [];
      for (const s of document.querySelectorAll('.pplcard .stats5 .stat')) { const c = s.getBoundingClientRect(); for (const x of s.children) { const r = x.getBoundingClientRect(); if (r.left < c.left - 1 || r.right > c.right + 1 || r.bottom > c.bottom + 1) bad.push(x.textContent); } }
      const rows = {}; for (const c of document.querySelectorAll('.pplcards .pplcard')) { const r = c.getBoundingClientRect(); (rows[Math.round(r.top)] ||= []).push(Math.round(r.bottom)); }
      const uneven = Object.values(rows).filter(b => Math.max(...b) - Math.min(...b) > 1).length;
      return { bad, uneven, n: document.querySelectorAll('.pplcard').length };
    })()`);
    try {
      win.setSize(1300, 860); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await js(`document.querySelector('[data-act="seed-demo"]').click()`); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      await act('tab', { id: 'people' }); await wait(400);
      await act('people-mode', { v: 'cards' }); await wait(500);

      await step('«Аккуратная»: numbers over words, nothing overlaps', async () => {
        const t = await tidy();
        check('words stay in their cells, the rows are even', t.n >= 3 && !t.bad.length && !t.uneven, JSON.stringify(t));
        check('a zero is grey', await js(`!!document.querySelector('.pplcard .stat.zero')`));
        check('«Изменить» is an icon', await js(`[...document.querySelectorAll('.pplcard .pc-edit')].every(b => !b.textContent.trim() && !!b.querySelector('svg'))`));
        check('the position line is one line', await js(`[...document.querySelectorAll('.pplcard .pc-sub')].every(x => x.getBoundingClientRect().height < 22)`));
        check('the value is above the word', await js(`(() => { const s = document.querySelector('.pplcard .stats5 .stat'); return s.querySelector('.v').getBoundingClientRect().top < s.querySelector('.k').getBoundingClientRect().top; })()`));
        await shot('v485-01-people');
      });

      await step('«Тандем»: its own look', async () => {
        await act('set-theme', { v: 'tandem' }); await wait(700);
        check('square orange avatar, orange line', await js(`(() => { const a = getComputedStyle(document.querySelector('.pplcard .ava')), s = getComputedStyle(document.querySelector('.pplcard .stats5')); return a.borderRadius === '0px' && a.backgroundColor === 'rgb(242, 106, 31)' && s.borderTopColor === 'rgb(242, 106, 31)'; })()`));
        const t = await tidy();
        check('nothing overlaps there either', !t.bad.length && !t.uneven, JSON.stringify(t));
        await shot('v485-02-people-tandem');
        win.setSize(900, 860); await wait(600);
        const t2 = await tidy();
        check('a narrow window — still tidy', !t2.bad.length && !t2.uneven, JSON.stringify(t2));
        await shot('v485-03-narrow');
        win.setSize(1300, 860); await act('set-theme', { v: 'light' }); await wait(400);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
