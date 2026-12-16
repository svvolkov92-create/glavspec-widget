'use strict';
// 4.87 walkthrough: the Gantt shows links as arrows only; «Связи проекта» — predecessors from a list (▾),
// the right-click menu of a row and «Сведения о задаче» (double click) with a predecessors table as in MS Project.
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
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    const set = (sel, v, ev = 'change') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`);
    const tick = (sel, on) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.checked = ${on}; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const mouse = (sel, type) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4, button: ${type === 'contextmenu' ? 2 : 0} })); })()`);
    const pred = id => js(`document.querySelector('#pl-table input[data-pred="${id}"]').value`);
    try {
      win.setSize(1400, 900); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(900);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      await act('tab', { id: 'gantt' }); await wait(700);
      await set('#gq-project', 'demo-p2', 'input'); await wait(700);
      await click('[data-act="g-links"]'); await wait(500);
      const rowNum = id => js(`+document.querySelector('#pl-table tr[data-row="${id}"] td.num').textContent`);
      const n6 = await rowNum('demo-t6'), n8 = await rowNum('demo-t8');

      await step('▾ by the predecessors: a list to tick', async () => {
        check('the ▾ button is by each field', await js(`document.querySelectorAll('#pl-table .pl-predb').length === document.querySelectorAll('#pl-table .pl-pred').length && document.querySelectorAll('#pl-table .pl-predb').length > 2`));
        await click('#pl-table .pl-predb[data-id="demo-t7"]'); await wait(300);
        const vis = await js(`(() => { const p = document.querySelector('.pl-pick'); if (!p) return null; const r = p.getBoundingClientRect(); return { w: Math.round(r.width), in: r.right <= innerWidth && r.bottom <= innerHeight, rows: p.querySelectorAll('.pl-pick-i').length, self: !!p.querySelector('[data-pick="demo-t7"]') }; })()`);
        check('the list opens, in the window, without the row itself', !!vis && vis.in && vis.rows > 1 && !vis.self, JSON.stringify(vis));
        await shot('487-01-pick');
        await tick('.pl-pick [data-pick="demo-t6"]', true); await wait(300);
        check('a tick adds the link «конец → начало»', await pred('demo-t7') === String(n6), await pred('demo-t7'));
        await set('.pl-pick .pl-pick-q', String(n8), 'input'); await wait(100);
        check('the search leaves the matching row', await js(`[...document.querySelectorAll('.pl-pick .pl-pick-i')].filter(i => !i.hidden).length === 1`));
        await tick('.pl-pick [data-pick="demo-t6"]', false); await wait(300);
        check('no tick — no link', await pred('demo-t7') === '', await pred('demo-t7'));
        await tick('.pl-pick [data-pick="demo-t6"]', true); await wait(300);
        await js(`document.querySelector('.pl-pick .pl-pick-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        check('Esc closes the list, not the window', await js(`!document.querySelector('.pl-pick') && !!document.querySelector('#pl-table')`));
      });

      await step('a circle is refused in the list', async () => {
        await click('#pl-table .pl-predb[data-id="demo-t6"]'); await wait(300);
        await tick('.pl-pick [data-pick="demo-t7"]', true); await wait(300);
        check('not ticked, said why', await js(`!document.querySelector('.pl-pick [data-pick="demo-t7"]').checked && /круг/.test(document.querySelector('.pl-pick-err').textContent)`));
        check('the field stays empty', await pred('demo-t6') === '');
        await js(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await wait(200);
        check('a click outside closes the list', await js(`!document.querySelector('.pl-pick')`));
      });

      await step('a double click on a row: «Сведения о задаче»', async () => {
        await mouse('#pl-table tr[data-row="demo-t9"] td.num', 'dblclick'); await wait(400);
        check('the window opens on the «Предшественники» tab', await js(`!!document.querySelector('.ti-modal') && !document.querySelector('.ti-modal [data-tp="pred"]').hidden`));
        check('the empty row to add one', await js(`document.querySelectorAll('#ti-rows tr[data-i]').length === 1 && !document.querySelector('#ti-rows .ti-name').value`));
        await set('#ti-rows tr[data-i="0"] .ti-name', 'demo-t8'); await wait(200);
        check('the Ид. follows the name, a new empty row', await js(`document.querySelector('#ti-rows tr[data-i="0"] .ti-id').value`) === String(n8) && await js(`document.querySelectorAll('#ti-rows tr[data-i]').length === 2`));
        await set('#ti-rows tr[data-i="0"] .ti-type', 'SS'); await set('#ti-rows tr[data-i="0"] .ti-lag', '2'); await wait(100);
        await set('#ti-rows tr[data-i="1"] .ti-id', String(n8)); await wait(200);
        check('the same row twice is refused', /уже есть/.test(await js(`document.querySelector('#ti-err').textContent`)) && await js(`document.querySelectorAll('#ti-rows tr[data-i]').length === 2`));
        const fit = await js(`(() => { const g = document.querySelector('.ti-grid').getBoundingClientRect(), x = document.querySelector('#ti-rows [data-ti="del"]')?.getBoundingClientRect(), t = document.querySelector('.ti-grid table').getBoundingClientRect(); return { del: x ? [Math.round(x.left), Math.round(x.right), Math.round(x.width)] : null, grid: [Math.round(g.left), Math.round(g.right)], table: Math.round(t.width), tds: [...document.querySelectorAll('#ti-rows tr[data-i="0"] > td')].map(td => Math.round(td.getBoundingClientRect().width)) }; })()`);
        check('the table fits, ✕ is seen', !!fit.del && fit.del[2] > 0 && fit.del[1] <= fit.grid[1], JSON.stringify(fit));
        await shot('487-02-info');
        await js(`document.querySelector('.ti-modal button[type="submit"]').click()`); await wait(400);
        check('«ОК» writes the field MS Project style', await pred('demo-t9') === `${n8}НН+2`, await pred('demo-t9'));
        check('the window closed, «Связи проекта» stays', await js(`!document.querySelector('.ti-modal') && !!document.querySelector('#pl-table')`));
      });

      await step('the right click on a row: a menu', async () => {
        await mouse('#pl-table tr[data-row="demo-t9"] td.num', 'contextmenu'); await wait(300);
        const items = await js(`[...document.querySelectorAll('.pl-ctx [data-pp]')].map(b => b.dataset.pp)`);
        check('«Сведения…», «Выбрать предшественников…», «Подробности строки»', JSON.stringify(items) === '["info","pick","open"]', JSON.stringify(items));
        await shot('487-03-menu');
        await click('.pl-ctx [data-pp="info"]'); await wait(400);
        check('the window shows the link with its type and shift', await js(`document.querySelector('#ti-rows tr[data-i="0"] .ti-type').value === 'SS' && document.querySelector('#ti-rows tr[data-i="0"] .ti-lag').value === '2'`));
        await click('#ti-rows tr[data-i="0"] [data-ti="del"]'); await wait(100);
        await click('.ti-modal [data-m="cancel"]'); await wait(300);
        check('«Отмена» changes nothing', await pred('demo-t9') === `${n8}НН+2`);
        await mouse('#pl-table tr[data-row="demo-t7"] td.num', 'contextmenu'); await wait(300);
        await click('.pl-ctx [data-pp="pick"]'); await wait(300);
        check('«Выбрать предшественников…» opens the list with the tick', await js(`document.querySelector('.pl-pick [data-pick="demo-t6"]')?.checked === true`));
        await click('.pl-pick [data-pp="done"]'); await wait(200);
      });

      await step('«Подтвердить график» saves the links', async () => {
        await click('[data-pl="ok"]'); await wait(900);
        const t9 = (await data()).tasks['demo-t9'], t7 = data().tasks['demo-t7'];
        check('НН +2 р.д. from «Сведения о задаче»', JSON.stringify(t9.depOpts?.['demo-t8']) === JSON.stringify({ type: 'SS', lag: 2, unit: 'w', soft: false }) && (t9.dependsOn || []).includes('demo-t8'), JSON.stringify(t9.depOpts));
        check('ОН from the list', (t7.dependsOn || []).includes('demo-t6') && t7.depOpts?.['demo-t6']?.type === 'FS', JSON.stringify(t7.depOpts));
      });

      await step('the Gantt: arrows only, the kind in the tip', async () => {
        await act('tab', { id: 'gantt' }); await wait(700);
        check('no labels on the lines', await js(`!document.querySelector('#gantt .tl-lchip, #gantt .tl-lchips')`));
        const tips = await js(`[...document.querySelectorAll('#gantt .tl-links path.hit title')].map(t => t.textContent)`);
        check('the arrows are there, the tip says «НН +2 р.д.»', tips.length >= 2 && tips.some(t => t.includes('(НН +2 р.д.)')), JSON.stringify(tips));
        check('every link has its arrowhead', await js(`[...document.querySelectorAll('#gantt .tl-links > path:not(.hit)')].every(p => /url\\(#arr/.test(p.getAttribute('marker-end') || ''))`));
        await shot('487-04-gantt');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
