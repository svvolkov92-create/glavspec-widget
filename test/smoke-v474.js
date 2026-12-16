'use strict';
// 4.74 walkthrough: the buttons of «Мои карточки» in one column, the person's window in columns and scrolling when taller than the screen.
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
    const click = sel => js(`(() => { let el = document.querySelector(${JSON.stringify(sel)}); const m = !el && ${JSON.stringify(sel)}.match(/\\[data-act="tab"\\]\\[data-id="(\\w+)"\\]$/); if (m) { el = document.createElement('button'); el.dataset.act = 'tab'; el.dataset.id = m[1]; document.body.append(el); } if (!el) throw new Error('no ${sel.replace(/'/g, '')}'); el.click(); if (m) el.remove(); })()`); // 4.83: a section off the role's menu opens as from Ctrl+K
    const shot = async name => fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    const data = () => require('./read-base.js')(dataDir);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const type = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    const visible = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !!el.offsetParent; })()`);
    try {
      win.setSize(1300, 700); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      // Twelve cards on the GIP with different marks and lengths of text.
      const base = await js(`(() => { const t = [...window.AppBridge.state.tasks.values()].find(x => x.projectId === 'demo-p1' && x.kind !== 'assign'); const { id, ...rest } = t; return rest; })()`);
      const marks = [['ПЗ'], ['КМ'], ['КЖ'], ['ЭОМ'], ['ЭС'], ['ВК'], ['НВ'], ['ВПВ'], ['НК'], ['АР', 'АС'], ['ОВ'], ['СС']];
      const ops = marks.map((m, i) => ({ type: 'set', col: 'tasks', id: 'g474-' + i, data: { ...base, sections: m, title: i % 3 ? '' : 'длинное название раздела для проверки', status: 'not_started', ownerId: 'u-gip', coOwnerIds: [], execUserId: '', contractorId: '', comments: [], history: [] } }));
      await js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`); await wait(900);

      await step('4.74: «Мои карточки» — the buttons in one column', async () => {
        await act('tab', { id: 'day' }); await wait(600);
        const xs = await js(`[...document.querySelectorAll('.day-row')].filter(r => r.querySelector('[data-act="cm-quick"]')).map(r => Math.round(r.querySelector('[data-act="cm-quick"]').getBoundingClientRect().left))`);
        check('«Начать» at one x in every row', xs.length >= 10 && new Set(xs).size === 1, xs.join(','));
        const tags = await js(`[...document.querySelectorAll('.day-row')].filter(r => r.querySelector('[data-act="cm-quick"]')).map(r => Math.round(r.querySelector('.day-t')?.getBoundingClientRect().left || 0)).filter(Boolean)`);
        check('the titles start at one x too', new Set(tags).size <= 2, [...new Set(tags)].join(','));
        await shot('v474-01-day');
      });

      await step('the person window scrolls when taller than the screen', async () => {
        win.setSize(1300, 480); await wait(500);
        await act('person-open', { id: 'u-gip' }); await wait(600);
        const m = await js(`(() => { const b = document.querySelector('.modal-back'), f = b.querySelector('.modal-f'); return { sh: b.scrollHeight, ch: b.clientHeight }; })()`);
        check('the window is taller than the screen', m.sh > m.ch + 20, JSON.stringify(m));
        await js(`(() => { const b = document.querySelector('.modal-back'); b.scrollTop = b.scrollHeight; })()`); await wait(200);
        const f = await js(`(() => { const r = document.querySelector('.modal-back .modal-f').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight }; })()`);
        check('scrolled down — the buttons at its bottom are on the screen', f.bottom <= f.h && f.top >= 0, JSON.stringify(f));
        await js(`(() => { const b = document.querySelector('.modal-back'); b.scrollTop = 0; })()`); await wait(100);
        check('scrolled up — its head is on the screen', await js(`document.querySelector('.modal-back .pm-head').getBoundingClientRect().top >= 0`));
        const cols = await js(`[...document.querySelectorAll('.person-modal .op-row:not(.op-asg) .due')].map(x => Math.round(x.getBoundingClientRect().left))`);
        check('due dates in one column', cols.length >= 5 && new Set(cols).size === 1, cols.join(','));
        await shot('v474-02-person');
        await js(`document.querySelector('.modal-back [data-m="close"]').click()`); await wait(200);
        win.setSize(1300, 700); await wait(400);
      });

      await step('a low window: the side panel scrolls, nothing overlaps', async () => {
        win.setSize(1300, 560); await wait(500);
        const o = await js(`(() => { const a = document.querySelector('#nav-extra').getBoundingClientRect(), b = document.querySelector('.nav .adds').getBoundingClientRect(), n = document.querySelector('#nav'); return { extraBottom: Math.round(a.bottom), addsTop: Math.round(b.top), scroll: n.scrollHeight > n.clientHeight }; })()`);
        check('projects and chats end above the buttons', o.extraBottom <= o.addsTop + 1 && o.scroll, JSON.stringify(o));
        await shot('v474-03-low');
        win.setSize(1300, 700); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
