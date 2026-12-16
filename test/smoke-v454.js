'use strict';
// 4.54 walkthrough: the card tabs on «Основное», the cost only for the project GIP, rates by date, handing the cards over when deleting a person.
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
    try {
      win.setSize(1300, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);

      await step('the card tabs stay on a long «Основное»', async () => {
        await act('open-task', { id: 'demo-t8' }); await wait(800);
        const h = await js(`document.querySelector('.dtabs').getBoundingClientRect().height`);
        check('the tab strip is whole', h > 28, String(h));
        check('the GIP sees «Часы и окупаемость» and «Оплата и документы»', await js(`!!document.querySelector('.dtab[data-id="money"]') && /окупаемость/.test(document.querySelector('.dtab[data-id="hours"]').textContent)`));
        await shot('454-01-card-tabs');
        await act('discard'); await wait(300);
      });

      await step('rates by date: «Ставки…» in the person card', async () => {
        await act('open-user', { id: 'demo-u3' }); await wait(600);
        await click('[data-act="rates-edit"]'); await wait(300);
        await click('.modal-back [data-add]'); await wait(200);
        await js(`(() => { const r = [...document.querySelectorAll('.modal-back .rates-t tr')]; const last = r.at(-1); last.querySelector('[name="from"]').value = '2026-01-01'; last.querySelector('[name="rate"]').value = '1500'; })()`);
        await click('.modal-back [data-add]'); await wait(200);
        await js(`(() => { const last = [...document.querySelectorAll('.modal-back .rates-t tr')].at(-1); last.querySelector('[name="from"]').value = '2026-01-01'; last.querySelector('[name="rate"]').value = '1800'; })()`);
        await click('.modal-back form button[type="submit"]'); await wait(300);
        check('two rates with one date are refused', await js(`/одной датой/.test(document.querySelector('#rt-err')?.textContent || '')`));
        await js(`(() => { const last = [...document.querySelectorAll('.modal-back .rates-t tr')].at(-1); last.querySelector('[name="from"]').value = '2099-01-01'; })()`);
        await shot('454-02-rates');
        await click('.modal-back form button[type="submit"]'); await wait(300);
        check('the summary shows the current rate and the next one', /1\s?500/.test(await js(`document.getElementById('u-rates').textContent`)) && /01\.01\.99/.test(await js(`document.getElementById('u-rates').textContent`)));
        await click('#dform button[type="submit"]'); await wait(700);
        const u = data().users['demo-u3'];
        check('saved: the history and today\'s rate', Array.isArray(u.rates) && u.rates.length === 2 && u.rate === 1500, JSON.stringify(u.rates) + ' ' + u.rate);
      });

      await step('the cost is not for a chief, even with the budget', async () => {
        await js(`window.api.write([{ type: 'update', col: 'users', id: 'demo-u2', data: { canSeeBudget: true } }], { action: 'test' })`); await wait(400);
        await act('project-page', { id: 'demo-p2' }); await wait(600);
        check('the GIP sees «Себестоимость»', await js(`!!document.querySelector('.pt-cost')`));
        await js(`window.api.switchUser('demo-u2')`); await wait(900);
        await act('project-page', { id: 'demo-p2' }); await wait(600);
        check('the chief does not', await js(`!document.querySelector('.pt-cost')`));
        await act('open-task', { id: 'demo-t8' }); await wait(700);
        check('his card: «Часы» without payback, the budget tab kept (he has the budget)', await js(`document.querySelector('.dtab[data-id="hours"]').textContent.trim().startsWith('Часы') && !/окупаемость/.test(document.querySelector('.dtab[data-id="hours"]').textContent) && !!document.querySelector('.dtab[data-id="money"]') && !document.getElementById('t-share')`));
        check('no rates in his view', await js(`(async () => { const d = await window.api.getData(); return Object.values(d.data.users).every(u => u.rate === undefined && u.rates === undefined); })()`));
        await act('discard'); await wait(300);
        await js(`window.api.switchUser('u-gip')`); await wait(900);
      });

      await step('deleting a person: his open cards and specialists are handed over first', async () => {
        await act('open-user', { id: 'demo-u2' }); await wait(600);
        await click('[data-act="ask-delete"]'); await wait(500);
        const n = await js(`document.querySelectorAll('.ho-t select[data-i]').length`);
        check('the window lists his open cards', n >= 2, String(n));
        await shot('454-03-handover');
        await click('.modal-back form button[type="submit"]'); await wait(300);
        check('a card without a responsible is refused', /ответственный/.test(await js(`document.getElementById('ho-err').textContent`)));
        await js(`(() => { const s = document.getElementById('ho-all'); s.value = 'u-gip'; })()`);
        await click('.modal-back [data-all]'); await wait(200);
        await js(`(() => { const s = document.getElementById('ho-chief'); if (s) s.value = [...s.options].find(o => o.value)?.value || ''; })()`);
        const force = await js(`!document.getElementById('ho-force-row').hidden`);
        if (force) await click('#ho-force');
        await click('.modal-back form button[type="submit"]'); await wait(900);
        const d = data();
        check('the person is gone', !!d.users['demo-u2'].deletedAt);
        check('his cards are the GIP\'s now', d.tasks['demo-t8'].ownerId === 'u-gip' && d.tasks['demo-t9'].ownerId === 'u-gip', d.tasks['demo-t8'].ownerId);
        check('his specialist moved to another chief or stays reachable', d.users['demo-u3'].chiefId !== 'demo-u2');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
