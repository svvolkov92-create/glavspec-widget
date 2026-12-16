'use strict';
// 4.59 walkthrough: typed links — «Связи проекта» with the live preview, «Подтвердить график», the link window, the card.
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
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const modalYes = () => js(`(() => { const b = [...document.querySelectorAll('.modal-back button')].find(x => /Связать|Да|Убрать/.test(x.textContent)); b?.click(); return !!b; })()`);
      const set = (sel, v, ev = 'change') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`);
      const sum = () => js(`document.querySelector('#pl-sum')?.textContent || ''`);
      const t7a = data().tasks['demo-t7'], t9a = data().tasks['demo-t9'];

      await step('the Gantt has «Связи…» next to the project', async () => {
        await act('tab', { id: 'gantt' }); await wait(700);
        await set('#gq-project', 'demo-p2', 'input'); await wait(700);
        const vis = await js(`(() => { const b = document.querySelector('[data-act="g-links"]'); if (!b) return null; const r = b.getBoundingClientRect(), bar = b.closest('.gantt-bar').getBoundingClientRect(); return { ok: r.width > 0 && r.right <= bar.right + 1, r: Math.round(r.right), bar: Math.round(bar.right), w: Math.round(r.width) }; })()`);
        check('the button is there and visible', !!vis && vis.ok, JSON.stringify(vis));
      });

      await step('«Связи проекта»: adding links shows the new schedule at once', async () => {
        await click('[data-act="g-links"]'); await wait(500);
        check('the window opens on the chosen project', await js(`document.querySelector('#pl-proj').value === 'demo-p2'`));
        check('no links yet — the predecessor fields are empty', await js(`[...document.querySelectorAll('#pl-table .pl-pred')].every(i => !i.value)`));
        // 4.63: predecessors are typed as in MS Project — the row number, the type, the shift
        const rowNum = id => js(`+document.querySelector('#pl-table tr[data-row="${id}"] td.num').textContent`);
        const n6 = await rowNum('demo-t6'), n8 = await rowNum('demo-t8');
        await set('#pl-table input[data-pred="demo-t7"]', `${n6}+2`); await wait(300);
        await set('#pl-table input[data-pred="demo-t9"]', `${n8}НН+5`); await wait(300);
        check('two links', /2 связи/.test(await sum()), await sum());
        check('the field reads back in MS Project style', await js(`document.querySelector('#pl-table input[data-pred="demo-t9"]').value`) === `${n8}НН+5`);
        check('summary: one section will move', /сдвинется 1 раздел/.test(await sum()), await sum());
        check('the preview shows where it was (dashed) and the links', await js(`document.querySelectorAll('#pl-prev .pv-old').length === 1 && document.querySelectorAll('#pl-prev .pv-l').length === 2`));
        await shot('459-01-preview');
        await click('[data-pm="off"]'); await wait(200);
        check('«Не трогать»: nothing moves, the broken link is counted', /даты не меняются/.test(await sum()) && /нарушено: 1/.test(await sum()), await sum());
        await click('[data-pm="push"]'); await wait(200);
        // the shift changed in the row's details (▸ by the name)
        await click('#pl-table tr[data-row="demo-t7"] [data-pl="open"]'); await wait(200);
        await set('#pl-table .pl-sub tr[data-to="demo-t7"] [data-f="lag"]', '4'); await wait(300);
        check('the details changed the line too', await js(`document.querySelector('#pl-table input[data-pred="demo-t7"]').value`) === `${n6}ОН+4`);
        await click('[data-pl="ok"]'); await wait(900);
        const t7 = (await data()).tasks['demo-t7'];
        check('«Подтвердить график»: the link saved with its kind', JSON.stringify(t7.depOpts) === JSON.stringify({ 'demo-t6': { type: 'FS', lag: 4, unit: 'w', soft: false } }) && (t7.dependsOn || []).includes('demo-t6'), JSON.stringify(t7.depOpts));
        check('… and the card moved later, its reason in the history', t7.start > t7a.start && (t7.history || []).some(h => /по связям проекта/.test(h.note || '')), `${t7a.start} → ${t7.start}`);
        check('ОВ (НН +5) is fine and did not move', data().tasks['demo-t9'].start === t9a.start);
      });

      await step('the chart: only arrows (4.87), the kind in the tip, a click opens the link', async () => {
        await wait(300);
        check('no labels on the lines', await js(`!document.querySelector('#gantt .tl-lchip')`));
        const tips = await js(`[...document.querySelectorAll('#gantt .tl-links path.hit title')].map(c => c.textContent)`);
        check('tips «ОН +4 р.д.» and «НН +5 р.д.»', tips.some(x => x.includes('ОН +4 р.д.')) && tips.some(x => x.includes('НН +5 р.д.')), JSON.stringify(tips));
        await shot('459-02-gantt');
        await js(`[...document.querySelectorAll('#gantt .tl-links path.hit')].find(c => c.dataset.to === 'demo-t7' && c.dataset.from === 'demo-t6').dispatchEvent(new MouseEvent('click', { bubbles: true }))`); await wait(400);
        check('the link window opens', await js(`!!document.querySelector('.link-modal')`));
        check('it says it in words', /не раньше чем через 4 рабочих дня после сдачи/.test(await js(`document.querySelector('#lk-say').textContent`)));
        await js(`document.querySelector('.link-modal [data-lt="SS"]').click()`); await wait(200);
        await js(`document.querySelector('.link-modal [name="lk-soft"][value="1"]').click()`); await wait(200);
        await shot('459-03-link');
        await js(`document.querySelector('.link-modal [data-lk="ok"]').click()`); await wait(800);
        const o = (await data()).tasks['demo-t7'].depOpts['demo-t6'];
        check('«Готово» saves the new type and «only warn»', o.type === 'SS' && o.soft === true && o.lag === 4, JSON.stringify(o));
      });

      await step('the card: the link kind is shown and set in the draft', async () => {
        await act('open-task', { id: 'demo-t7' }); await wait(800);
        const chip = await js(`document.querySelector('#dep-box [data-act="dep-opt"]')?.textContent || ''`);
        check('a chip by the dependency', /НН \+4 р\.д\. · мягкая/.test(chip), chip);
        await click('#dep-box [data-act="dep-opt"]'); await wait(300);
        await js(`document.querySelector('.link-modal [data-lt="FF"]').click()`); await wait(100);
        await js(`document.querySelector('.link-modal [data-lk="ok"]').click()`); await wait(300);
        check('the draft changed, the card is not saved yet', /ОО/.test(await js(`document.querySelector('#dep-box [data-act="dep-opt"]').textContent`)) && (await data()).tasks['demo-t7'].depOpts['demo-t6'].type === 'SS');
        await act('save-close'); await wait(800);
        check('saved with the card', (await data()).tasks['demo-t7'].depOpts['demo-t6'].type === 'FF');
        await js(`document.querySelector('[data-act="discard"], [data-act="close-drawer"]')?.click()`); await wait(400);
      });

      await step('the project remembers how its schedule follows links', async () => {
        await act('tab', { id: 'gantt' }); await wait(500);
        await click('[data-act="g-links"]'); await wait(400);
        await click('[data-pm="off"]'); await click('#pl-keep'); await wait(200);
        await click('[data-pl="ok"]'); await wait(800);
        check('linkPlan saved on the project', JSON.stringify((await data()).projects['demo-p2'].linkPlan) === JSON.stringify({ mode: 'off', keepStarted: false }), JSON.stringify((await data()).projects['demo-p2'].linkPlan));
      });

      await step('a right click still takes the link away, with its kind', async () => {
        await wait(300);
        const ok = await js(`(() => { const p = document.querySelector('#gantt .tl-links path.hit[data-to="demo-t7"]'); if (!p) return false; p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return true; })()`);
        check('the line is there', ok);
        check('asked first', await modalYes()); await wait(800);
        const t7 = (await data()).tasks['demo-t7'];
        check('the link and its kind are gone', !(t7.dependsOn || []).includes('demo-t6') && !(t7.depOpts || {})['demo-t6'], JSON.stringify(t7.depOpts));
      });
      await step('4.59.1: «Чертёжный лист» with the menu on the left — «Отчёты и данные» readable', async () => {
        await js(`window.api.setTheme('sheet')`); await wait(400);
        await act('nav-pos', { v: 'left' }); await wait(500);
        const c = await js(`(() => { const b = getComputedStyle(document.querySelector('#btn-file')), n = getComputedStyle(document.querySelector('.nav-left .nav')); return { bg: b.backgroundColor, fg: b.color, nav: n.backgroundColor }; })()`);
        // the button lies on the dark menu: its own background must not be light under the light text
        const lum = s => { const m = s.match(/[\d.]+/g).map(Number); return m.length > 3 && m[3] === 0 ? null : (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
        const bg = lum(c.bg) ?? lum(c.nav), fg = lum(c.fg);
        check('light text on a dark background', bg < 0.3 && fg > 0.8, JSON.stringify(c));
        await act('nav-pos', { v: 'top' }); await js(`window.api.setTheme('light')`); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
