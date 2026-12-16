'use strict';
// 4.63 walkthrough: «Связи проекта» — sections only, assignments inside them, chains through assignments made direct, MS Project lines.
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
    const W = ops => js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`);
    const set = (sel, v, ev = 'change') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`);
    try {
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      // ЭОМ (demo-t6) issues an assignment to ВК (demo-t7); ВК waits for the assignment card — the old way.
      const T = data().tasks, t6 = T['demo-t6'], t7 = T['demo-t7'];
      const today = new Date(), due = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const lagWant = require('../src/renderer/logic.js').Cal.workdaysBetween(t6.start, due) + 1; // НН: working days from ЭОМ's start to the due date, +1
      await W([
        { type: 'set', col: 'tasks', id: 'z463', data: { projectId: t6.projectId, kind: 'assign', parentId: 'demo-t6', toTaskIds: ['demo-t7'], sections: t6.sections, title: 'Задание ЭОМ → ВК', note: 'нагрузки', status: 'not_started', start: t6.start, finish: due, history: [], comments: [], dependsOn: [] } },
        { type: 'update', col: 'tasks', id: 'demo-t7', data: { dependsOn: ['z463'], depOpts: {} } },
      ]); await wait(600);
      await act('tab', { id: 'gantt' }); await wait(600);
      await set('#gq-project', t6.projectId, 'input'); await wait(600);

      await step('4.63: the Gantt shows the assignment as a mark on ЭОМ, not as a bar', async () => {
        check('no bar of its own', !(await js(`!!document.querySelector('[data-bar="z463"]')`)));
        await click('[data-act="show-assign"][data-v="gantt"]'); await wait(300);
        check('a mark on the section', await js(`!!document.querySelector('[data-asg="z463"]')`));
      });

      await step('4.63: «Связи проекта» — sections only; the chain through the assignment becomes a direct link', async () => {
        await click('[data-act="g-links"]'); await wait(500);
        const rows = await js(`[...document.querySelectorAll('#pl-table tr[data-row]')].map(r => r.dataset.row)`);
        check('no assignment rows', rows.length >= 2 && !rows.includes('z463'), JSON.stringify(rows));
        check('the chain is announced', /через задания — теперь это прямые связи разделов/.test(await js(`document.querySelector('#pl-note').textContent`)));
        const n6 = await js(`+document.querySelector('#pl-table tr[data-row="demo-t6"] td.num').textContent`);
        const line = await js(`document.querySelector('#pl-table input[data-pred="demo-t7"]').value`);
        check('ВК now waits for ЭОМ: «НН+N» to the assignment', line === `${n6}НН+${lagWant}`, `${line} / ${lagWant}`);
        check('the assignment counted on its section', /↗1/.test(await js(`document.querySelector('#pl-table tr[data-row="demo-t6"]').textContent`)));
        check('the assignment as a diamond on the preview', await js(`document.querySelectorAll('#pl-prev .pv-asg').length`) === 1);
        await click('#pl-table tr[data-row="demo-t6"] [data-pl="open"]'); await wait(200);
        const det = await js(`document.querySelector('#pl-table .pl-det').textContent`);
        check('the details: successors and the assignment', /Последователи/.test(det) && /ВК/.test(det) && /нагрузки/.test(det), det.slice(0, 200));
        await shot('463-01-links');
      });

      await step('4.63: typing — a wrong line is named, a loop is refused', async () => {
        const n7 = await js(`+document.querySelector('#pl-table tr[data-row="demo-t7"] td.num').textContent`);
        await set('#pl-table input[data-pred="demo-t6"]', '99'); await wait(200);
        check('a row that is not there', /Строки 99 нет/.test(await js(`document.querySelector('#pl-note').textContent`)));
        await set('#pl-table input[data-pred="demo-t6"]', String(n7)); await wait(200);
        check('a loop', /так получится круг/.test(await js(`document.querySelector('#pl-note').textContent`)));
        await set('#pl-table input[data-pred="demo-t6"]', ''); await wait(200);
      });

      await step('4.63: the window — ⤢ fills the program window, it is remembered', async () => {
        await click('.links-modal [data-pl="max"]'); await wait(200);
        const r = await js(`(() => { const b = document.querySelector('.links-modal').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), W: innerWidth, H: innerHeight }; })()`);
        check('filled', r.w >= r.W - 20 && r.h >= r.H - 20, JSON.stringify(r));
        check('remembered', await js(`localStorage.getItem('glavspec.linksMax') === 'true'`));
        await shot('463-02-max');
        await click('.links-modal [data-pl="max"]'); await wait(200);
        await js(`document.querySelector('.links-modal').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
        await js(`document.querySelector('.modal-back').dispatchEvent(new MouseEvent('click', { bubbles: true }))`); await wait(200);
        check('a click beside the window does not close it', await js(`!!document.querySelector('.links-modal')`));
      });

      await step('4.63: «Подтвердить график» saves the direct link', async () => {
        await click('[data-pl="ok"]'); await wait(900);
        const t = data().tasks['demo-t7'];
        check('ВК depends on ЭОМ, not on the assignment', (t.dependsOn || []).includes('demo-t6') && !(t.dependsOn || []).includes('z463') && t.depOpts['demo-t6'].type === 'SS' && t.depOpts['demo-t6'].lag === lagWant, JSON.stringify([t.dependsOn, t.depOpts]));
        await click('[data-act="g-links"]'); await wait(500);
        check('opened again — nothing to convert', !/через задания/.test(await js(`document.querySelector('#pl-note').textContent`)));
        await click('[data-pl="cancel"]'); await wait(200);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
