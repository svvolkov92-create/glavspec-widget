'use strict';
// 4.35 walkthrough: a project's chats in one hub («Все», «Чаты задач», «Чаты проекта»), a topic chat inside a project,
// the cards' discussions nested in the project's line; «Мой день» blocks fold, widen, hide and move like the overview's.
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
    const click = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); })()`);
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const tab = id => js(`document.querySelector('[data-act="tab"][data-id="${id}"]').click()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2';
      const task = Object.entries(data().tasks).find(([, t]) => t.projectId === pid && !t.deletedAt)[0];
      await js(`window.api.addComment(${JSON.stringify(task)}, 'Нужны нагрузки по вентиляции')`); await wait(500);

      await step('a project\'s chats in one hub', async () => {
        await click('#tabs [data-act="msg-full"]'); await wait(500);
        check('the card\'s discussion is not a separate line in «Все», the project\'s line is', await js(`!document.querySelector('.mp-left [data-id="t:${task}"]') && !!document.querySelector('.mp-left [data-act="msg-proj"][data-id="p_${pid}"]')`));
        await click(`.mp-left [data-act="msg-proj"][data-id="p_${pid}"]`); await wait(400);
        check('the project opens as a hub: its main chat, «Чаты задач», «Чаты проекта»', await js(`!!document.querySelector('.mh .mh-head') && document.querySelectorAll('.mh [data-act="msg-sub"]').length === 3 && !!document.querySelector('.mh [data-id="p_${pid}"]') && !!document.querySelector('.mh [data-id="t:${task}"]')`));
        await click('.mh [data-act="msg-sub"][data-v="tasks"]'); await wait(300);
        check('«Чаты задач» lists the project\'s cards, the quiet ones too', await js(`document.querySelectorAll('.mh .mc-item[data-id^="t:"]').length > 1`));
        await click(`.mh [data-id="t:${task}"]`); await wait(300);
        check('a card\'s chat opens on the right, the hub stays on the left', await js(`/обсуждение карточки/.test(document.querySelector('.mp-right .mc-head')?.textContent || '') && !!document.querySelector('.mp-left .mh')`));
        await shot('435-01-hub');
      });

      await step('a topic chat inside the project', async () => {
        await click('.mh [data-act="msg-sub"][data-v="topics"]'); await wait(300);
        await click('.mh [data-act="msg-topic-new"]'); await wait(300);
        await js(`document.getElementById('mt-title').value = 'Экспертиза'`);
        await click('.mh [data-act="msg-topic-create"]'); await wait(700);
        const topic = Object.entries(data().chats).find(([, c]) => c.kind === 'topic' && c.projectId === pid);
        check('the topic chat is saved in the project', !!topic && topic[1].title === 'Экспертиза');
        check('it opens on the right and stands in the hub', await js(`/Экспертиза/.test(document.querySelector('.mp-right .mc-head')?.textContent || '') && !!document.querySelector('.mh [data-id="${topic?.[0]}"]')`));
        await js(`document.getElementById('msg-text').value = 'Замечания по ОВ — сюда'`);
        await click('.mp-right [data-act="mc-send"]'); await wait(600);
        check('a message goes into the topic chat', (data().chats[topic[0]].messages || []).some(m => m.text === 'Замечания по ОВ — сюда'));
        await click('.mh [data-act="msg-proj-back"]'); await wait(300);
        check('the topic is not a line of its own in the list of chats', await js(`!document.querySelector('.mp-left [data-id="${topic[0]}"]') && !!document.querySelector('.mp-left [data-id="p_${pid}"]')`));
        await shot('435-02-topic');
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(400);
        check('Esc hides the messages window', await js(`!document.querySelector('.msg-panel')`));
      });

      await step('«Мой день»: blocks fold, widen, hide and move', async () => {
        await tab('day'); await wait(500);
        const keys = await js(`[...document.querySelectorAll('.day-grid .ov-blk')].map(b => b.dataset.ovKey)`);
        check('the day is made of blocks', keys.includes('kpis') && keys.includes('first') && keys.includes('mine'), keys.join(','));
        await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="mine"] [data-act="blk-fold"]').click()`); await wait(300);
        check('▾ folds a block to its title', await js(`!!document.querySelector('.day-grid .ov-blk[data-ov-key="mine"] .panel.folded') && !document.querySelector('.day-grid .ov-blk[data-ov-key="mine"] .day-list')`));
        await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="first"] [data-act="blk-wide"]').click()`); await wait(300);
        check('⇔ puts a block over the whole row', await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="first"]').classList.contains('wide')`));
        await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="kpis"] [data-act="ov-hide"]').click()`); await wait(300);
        check('✕ hides a block, the line below brings it back', await js(`!document.querySelector('.day-grid .ov-blk[data-ov-key="kpis"]') && /Счётчики/.test(document.querySelector('.ov-hidden')?.textContent || '')`));
        const moved = await js(`(async () => {
          const blks = [...document.querySelectorAll('.day-grid .ov-blk')], first = blks[0], last = blks.at(-1), key = last.dataset.ovKey;
          const g = last.querySelector('.ov-grip'), gr = g.getBoundingClientRect(), fr = first.getBoundingClientRect();
          const ev = (t, x, y) => (t === 'pointerdown' ? g : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
          ev('pointerdown', gr.x + 4, gr.y + 4); ev('pointermove', gr.x + 30, gr.y + 30); ev('pointermove', fr.x + 40, fr.y + 6); ev('pointerup', fr.x + 40, fr.y + 6);
          await new Promise(r => setTimeout(r, 400));
          return { key, firstNow: document.querySelector('.day-grid .ov-blk')?.dataset.ovKey };
        })()`);
        check('⠿ drags a block of the day', moved.firstNow === moved.key, JSON.stringify(moved));
        await shot('435-03-day');
        await js(`document.querySelector('.day-grid .ov-blk .panel-h h3').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`); await wait(200);
        check('the right click offers fold, width, hide, «Как было»', await js(`['blk-fold', 'blk-wide', 'ov-hide', 'blk-reset'].every(a => !!document.querySelector('#ov-menu [data-act="' + a + '"]'))`));
        await click('#ov-menu [data-act="blk-reset"]'); await wait(300);
        const back = await js(`[...document.querySelectorAll('.day-grid .ov-blk')].map(b => b.dataset.ovKey + (b.classList.contains('wide') ? '*' : '') + (b.querySelector('.panel.folded') ? '_' : '')).join(',')`);
        check('«Как было» brings the day back (order, width, folds)', /^kpis\*,(ai\*,)?first,mine$/.test(back), back); // the AI block shows only while the AI is there
        await tab('overview'); await wait(400);
        check('«Сводка» has the same tools (▾, ⇔)', await js(`!!document.querySelector('.ov-grid .ov-blk [data-act="blk-fold"]') && !!document.querySelector('.ov-grid .ov-blk [data-act="blk-wide"]')`));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
