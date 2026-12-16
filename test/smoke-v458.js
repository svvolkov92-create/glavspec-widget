'use strict';
// 4.58 walkthrough: the 36 proposals of the second batch — calendar, load, look, pinned card, «+ карточка», links and waves in the Gantt, @, reminders, ★, similar, what changed, recurring, quick filters, commands, column widths, shift reasons, undo send; the header, toolbar, chips, colours, contrast, trends, print, skeleton, empty lists, toasts.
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
      const S = (sel, o) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return ${o || '{ x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }'}; })()`);
      const ptr = (type, x, y, target = null, extra = {}) => js(`(() => { const el = ${target ? `document.querySelector(${JSON.stringify(target)})` : `document.elementFromPoint(${x}, ${y})`} || document; el.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: 0, ...${JSON.stringify(extra)} })); })()`);
      const modalSubmit = () => js(`(() => { const f = document.querySelector('.modal-back form'); const r = f.querySelector('#m-reason'); if (r) { r.value = 'customer'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); } f.requestSubmit(); })()`);
      const modalYes = () => js(`(() => { const b = [...document.querySelectorAll('.modal-back button')].find(x => /Связать|Да|Убрать/.test(x.textContent)); b?.click(); return !!b; })()`);

      await step('21: the menu in one line under the title', async () => {
        await act('nav-pos-menu', { v: 'top' }); await wait(300); // 4.71: the panel is on the left by default
        const r = await js(`(() => { const n = document.getElementById('nav').getBoundingClientRect(), t = document.querySelector('#tabs').getBoundingClientRect(), c = document.getElementById('btn-create').getBoundingClientRect(); return { h: n.height, same: Math.abs((t.top + t.bottom) / 2 - (c.top + c.bottom) / 2) < 12 }; })()`);
        check('tabs and «Создать» on one row', r.h < 60 && r.same, JSON.stringify(r));
        await act('nav-pos-menu', { v: 'left' }); await wait(300);
      });

      await step('1: the calendar of hand-overs', async () => {
        await act('tab', { id: 'gantt' }); await wait(600);
        await act('g-mode', { v: 'cal' }); await wait(700);
        check('42 days, today marked, hand-overs as chips', await js(`document.querySelectorAll('.cal-grid .cal-d').length === 42 && !!document.querySelector('.cal-d.today') && document.querySelectorAll('.cal-it[data-act="open-task"]').length > 0`));
        await shot('458-01-calendar');
        await act('g-mode', { v: 'work' }); await wait(600);
      });

      await step('22, 34: the Gantt — three menus, months over weeks', async () => {
        check('three menus: Показать, группировка, Базовый план', await js(`document.querySelectorAll('.gantt-bar details.g-menu').length`) === 3);
        check('the crit. path switch is inside «Показать»', await js(`!!document.querySelector('details.g-menu[data-gm="show"] [data-act="g-crit"]')`));
        check('months on top of the scale', await js(`document.querySelectorAll('#gantt .tl-head .tl-month').length`) >= 2);
        check('«Печать…» is there', await js(`!!document.querySelector('[data-act="g-print"]')`));
        await act('g-print'); await wait(300);
        check('print asks A3 or A4', await js(`!!document.querySelector('.modal-back [data-sz="A3"]') && !!document.querySelector('.modal-back [data-sz="A4"]')`));
        await js(`document.querySelector('.modal-back [data-m="close"]').click()`); await wait(200);
      });

      await step('6: a link drawn from the dot at the end of a bar', async () => {
        await act('g-group', { group: 'project' }); await wait(600);
        const ids = await js(`[...document.querySelectorAll('#gantt .tl-bar[data-bar]')].map(b => b.dataset.bar)`);
        const d = data().tasks, a = ids.find(id => !(d[id].dependsOn || []).length && ids.some(x => x !== id)), b = ids.find(id => id !== a && !(d[id].dependsOn || []).includes(a) && !(d[a].dependsOn || []).includes(id));
        const h = await S(`.tl-link-h[data-link="${a}"]`), bb = await S(`.tl-bar[data-bar="${b}"]`);
        check('the dot is drawn', !!h && !!bb, `${a} → ${b}`);
        await ptr('pointerdown', h.x, h.y, `.tl-link-h[data-link="${a}"]`); await ptr('pointermove', bb.x, bb.y); await ptr('pointerup', bb.x, bb.y); await wait(300);
        check('asked before linking', await modalYes()); await wait(700);
        check('saved: the second waits for the first', (data().tasks[b].dependsOn || []).includes(a));
        await shot('458-02-link');
      });

      await step('7: the wave — two bars picked, moved together', async () => {
        const ids = await js(`[...document.querySelectorAll('#gantt .tl-bar[data-bar]')].map(b => b.dataset.bar).slice(0, 2)`);
        const before = ids.map(id => data().tasks[id].finish);
        await js(`window.AppBridge.state.bulk = new Set(${JSON.stringify(ids)})`);
        await act('g-today'); await wait(500);
        const b0 = await S(`.tl-bar[data-bar="${ids[0]}"]`), track = await S('#gantt .tl-row:not(.tl-head) .tl-track');
        const dayPx = (track.r - track.l) / (await js(`window.AppBridge.state.gantt.days`));
        await ptr('pointerdown', b0.x, b0.y, `.tl-bar[data-bar="${ids[0]}"]`); await ptr('pointermove', b0.x + dayPx * 3.2, b0.y); await ptr('pointermove', b0.x + dayPx * 3.4, b0.y); await ptr('pointerup', b0.x + dayPx * 3.4, b0.y); await wait(400);
        await modalSubmit(); await wait(800);
        const after = ids.map(id => data().tasks[id].finish);
        check('both finishes moved by the same days', after.every((f, i) => f > before[i]) && (new Date(after[0]) - new Date(before[0])) === (new Date(after[1]) - new Date(before[1])), JSON.stringify({ before, after }));
        await js(`window.AppBridge.state.bulk = null`); await act('g-group', { group: 'contractor' }); await wait(400);
      });

      await step('3: a short look when the mouse rests on a bar', async () => {
        const b = await S('#gantt .tl-bar[data-bar]');
        await js(`document.querySelector('#gantt .tl-bar[data-bar]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: ${b.x}, clientY: ${b.y} }))`); await wait(800);
        check('the look shows who and when', await js(`!!document.querySelector('#peek .pk-r') && /→/.test(document.querySelector('#peek').textContent)`));
        await shot('458-03-peek');
        await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await wait(100);
      });

      await step('2: load by weeks', async () => {
        await act('tab', { id: 'people' }); await wait(500); await act('people-mode', { v: 'load' }); await wait(600);
        check('people × 8 weeks', await js(`document.querySelectorAll('.load-t thead th').length`) === 9 && await js(`document.querySelectorAll('.load-t tbody tr').length`) > 0);
        await act('people-mode', { v: 'cards' }); await wait(300);
      });

      await step('15, 17, 27: quick filters, column width, «Итого»', async () => {
        await act('tab', { id: 'tasks' }); await wait(700);
        await click('.lc-v[data-id="b-overdue"]'); await wait(400);
        check('«Сорвано» filters', await js(`document.querySelector('.lc-tok[data-tok="status"]')?.dataset.v`) === 'overdue');
        await click('[data-act="preset-reset"]'); await wait(300);
        check('«Итого» under the money', await js(`!!document.querySelector('tfoot tr.tot') && /Итого/.test(document.querySelector('tfoot tr.tot').textContent)`));
        const h = await S('th[data-col="marks"] .col-rs');
        await ptr('pointerdown', h.x, h.y, 'th[data-col="marks"] .col-rs'); await ptr('pointermove', h.x + 80, h.y); await ptr('pointerup', h.x + 80, h.y); await wait(200);
        check('the width is remembered', (JSON.parse(await js(`localStorage.getItem('glavspec.cols')`)).w || {}).marks > 0);
        await js(`(() => { const q = document.querySelector('#f-q'); q.value = 'zzzz-нет-такого'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(500);
        check('an empty list offers the next step', await js(`!!document.querySelector('.empty-mini .em-ic')`));
        await act('preset-reset'); await wait(300);
        await shot('458-04-tasks');
      });

      await step('16: commands in Ctrl+K', async () => {
        await act('open-search'); await wait(300);
        await type('#pal-q', 'гант склад'); await wait(300);
        check('a command is offered', await js(`[...document.querySelectorAll('.pal-item .pal-kind')].some(x => x.textContent === 'команда') && /Гант проекта/.test(document.getElementById('pal-list').textContent)`));
        await js(`document.getElementById('pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(700);
        check('Enter does it', await js(`window.AppBridge.state.tab === 'gantt' && window.AppBridge.state.ganttFilter?.project === 'demo-p2'`));
      });

      await step('11, 10, 12: ★, reminders, «Создать похожую»', async () => {
        await act('fav', { kind: 'p', id: 'demo-p2' }); await wait(200);
        await act('tab', { id: 'day' }); await wait(600);
        check('★ the project at the top of «Мой день»', await js(`!!document.querySelector('.fav-day [data-act="project-page"][data-id="demo-p2"]')`));
        const rid = await js(`document.querySelector('.day-list [data-act="open-task"]')?.dataset.id`);
        await act('cm-snooze', { id: rid }); await wait(300);
        await js(`document.querySelector('.modal-back [data-sn]').click()`); await wait(400);
        check('reminder: the card leaves «Мой день» until then', !!JSON.parse(await js(`localStorage.getItem('glavspec.snooze')`))[rid] && !(await js(`!!document.querySelector('.day-list [data-act="open-task"][data-id="${rid}"]')`)), rid);
        await act('cm-similar', { id: 'demo-t8' }); await wait(700);
        const r = await js(`({ isNew: !window.AppBridge.state.drawer.id, marks: document.querySelector('[name="marksExtra"]')?.value, start: document.getElementById('t-start').value })`);
        check('a new card with the same sections, starting after this one', r.isNew && /ВК/.test(r.marks) && r.start > data().tasks['demo-t8'].finish, JSON.stringify(r));
        await act('discard'); await wait(300);
      });

      await step('13: what changed since the last look', async () => {
        await act('open-task', { id: 'demo-t8' }); await wait(500); await act('discard'); await wait(200);
        await js(`window.api.switchUser('demo-u2')`); await wait(500);
        const t = data().tasks['demo-t8'];
        await js(`window.api.write([{ type: 'update', col: 'tasks', id: 'demo-t8', data: { readiness: 40 } }], { action: 'test' })`); await wait(500);
        await js(`window.api.switchUser('u-gip')`); await wait(600);
        await act('open-task', { id: 'demo-t8' }); await wait(1200);
        check('the field is lit with «было … · кто»', await js(`!!document.querySelector('#chg-note') && !!document.querySelector('#dform .changed .chg-chip')`), String(t.readiness));
        await shot('458-05-changed');
        await act('discard'); await wait(300);
      });

      await step('4: the card pinned on the right', async () => {
        await act('tab', { id: 'tasks' }); await wait(500);
        await act('open-task', { id: 'demo-t8' }); await wait(600);
        await act('drawer-pin'); await wait(300);
        check('no dimming, the list keeps room', await js(`document.body.classList.contains('drawer-pinned') && getComputedStyle(document.querySelector('#drawer-root .scrim')).display === 'none' && parseFloat(getComputedStyle(document.getElementById('app')).marginRight) > 200`));
        const other = await js(`[...document.querySelectorAll('#app tr.row[data-id]')].map(r => r.dataset.id).find(id => id !== 'demo-t8')`);
        await act('open-task', { id: other }); await wait(600);
        check('another row opens in the same place', await js(`window.AppBridge.state.drawer?.id`) === other);
        await shot('458-06-pinned');
        await act('drawer-pin'); await wait(200); await act('discard'); await wait(300);
      });

      await step('9, 14: @ in the discussion, recurring cards', async () => {
        await js(`window.api.addComment('demo-t8', '@Белова посмотрите отметки')`); await wait(500);
        check('the mention is saved and notifies', (data().tasks['demo-t8'].comments.at(-1).mentions || []).includes('demo-u2'));
        const rv = Object.entries(data().tasks).find(([, t]) => t.status === 'review')[0];
        await js(`window.api.write([{ type: 'update', col: 'tasks', id: ${JSON.stringify(rv)}, data: { repeat: 'month' } }], { action: 'test' })`); await wait(400);
        await act('cm-quick', { id: rv, q: 'accept' }); await wait(1500);
        const next = Object.values(data().tasks).find(t => t.repeatFrom === rv);
        check('accepted — the next one is made a month later', !!next && next.status === 'not_started' && next.finish > data().tasks[rv].finish, next ? next.finish : 'none');
      });

      await step('5, 30, 33: Kanban — «+ карточка», the calm «нет исполнителя», the card', async () => {
        await act('tab', { id: 'kanban' }); await wait(700);
        const n0 = Object.keys(data().tasks).length;
        await type('.kb-add-in[data-st="not_started"]', 'ЭОМ #0611 уличное освещение');
        await js(`document.querySelector('.kb-add-in[data-st="not_started"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(900);
        check('a card made right in the column', Object.keys(data().tasks).length === n0 + 1);
        check('no tape by default', await js(`(() => { const c = document.querySelector('.kb-card.noexec'); return !c || getComputedStyle(c, '::before').display === 'none'; })()`));
        check('who and when at the bottom', await js(`!!document.querySelector('.kb-card .kb-foot .kb-date')`));
        await shot('458-07-kanban');
      });

      await step('18, 35: the overview — trends and the reasons of shifts', async () => {
        await act('tab', { id: 'overview' }); await wait(800);
        check('three mini-charts', await js(`document.querySelectorAll('.trends .trend .spark').length`) === 3);
        await act('an-view', { v: 'days' }); await wait(300); // 4.62: the reasons live in «Куда уходят дни»
        const go = await js(`!!document.querySelector('[data-act="shift-list"]')`);
        if (go) { await click('[data-act="shift-list"]'); await wait(300); check('a click lists the shifts', await js(`document.querySelectorAll('.modal-back tbody tr.row').length`) > 0); await js(`document.querySelector('.modal-back [data-m="close"]').click()`); await wait(200); }
        await shot('458-08-overview');
      });

      await step('4.64: a message goes at once — no delay, no «Отменить»', async () => {
        await act('msg-project', { id: 'demo-p2' }); await wait(800);
        const n0 = (Object.values(data().chats).find(c => c.kind === 'project' && c.projectId === 'demo-p2')?.messages || []).length;
        await type('#msg-text', 'сразу');
        await js(`document.getElementById('msg-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(700);
        const n1 = (Object.values(data().chats).find(c => c.kind === 'project' && c.projectId === 'demo-p2')?.messages || []).length;
        check('sent at once', n1 === n0 + 1 && !(await js(`!!document.querySelector('.send-undo')`)), `${n0} → ${n1}`);
      });

      await step('39: notifications at the bottom centre, stacked', async () => {
        for (let i = 0; i < 60 && await js(`document.querySelectorAll('#toasts .toast').length > 0 || !document.getElementById('toast').hidden`); i++) await wait(250); // the earlier steps' notices go first
        await js(`window.AppBridge.toast('Первое'); window.AppBridge.toast('Второе')`); await wait(200);
        const r = await js(`(() => { const t = document.getElementById('toast').getBoundingClientRect(); return { c: Math.abs((t.left + t.right) / 2 - innerWidth / 2), old: document.querySelectorAll('#toasts .toast').length }; })()`);
        check('centred, the previous one above it', r.c < 40 && r.old === 1, JSON.stringify(r));
      });

      await step('31: contrast of text in every theme', async () => {
        const MEASURE = `(() => {
          const parse = c => { let m = c.match(/rgba?\\(([^)]+)\\)/); if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; } m = c.match(/color\\(srgb ([^)]+)\\)/); if (m) { const p = m[1].split(/[ \\/]+/).filter(Boolean).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; } return { r: 0, g: 0, b: 0, a: 1 }; };
          const bgOf = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let out = { r: 255, g: 255, b: 255 }; for (const l of layers.reverse()) out = { r: l.r * l.a + out.r * (1 - l.a), g: l.g * l.a + out.g * (1 - l.a), b: l.b * l.a + out.b * (1 - l.a) }; return out; };
          const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
          const low = [];
          for (const s of ['body', '.hint', '.chip.tone-bad', '.chip.tone-warn', '.chip.tone-work', '.chip.tone-review', '.chip.tone-ok', '.chip.tone-idle', '.btn', '.btn.primary', '.btn.on', '.tab', '.code', '.due.warn', '.neg', '.lc-v', '.lc-v i', '.due-c.bad', '.due-c.warn', '.lc-ic', '.lc-agg', 'th', 'td', '.linkbtn']) {
            const el = [...document.querySelectorAll(s)].find(e => e.offsetParent && e.textContent.trim()); if (!el) continue;
            let fg = parse(getComputedStyle(el).color); const bg = bgOf(el); if (fg.a < 1) fg = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
            const fs = parseFloat(getComputedStyle(el).fontSize), bold = Number(getComputedStyle(el).fontWeight) >= 600, need = fs >= 18 || (fs >= 14 && bold) ? 3 : 4.5;
            const x = lum(fg), y = lum(bg), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); if (r < need) low.push(s + ' ' + r.toFixed(2)); }
          return low; })()`;
        await act('tab', { id: 'tasks' }); await wait(500);
        const bad = [];
        for (const th of ['light', 'dark', 'graphite', 'tandem', 'sheet', 'tracing', 'station', 'terminal', 'coal', 'onyx']) { await js(`window.api.setTheme(${JSON.stringify(th)})`); await wait(400); const low = await js(MEASURE); if (low.length) bad.push(`${th}: ${low.join(', ')}`); }
        check('text ≥ 4.5 : 1 (large ≥ 3 : 1) in all 10 themes', !bad.length, bad.join(' | '));
        await js(`window.api.setTheme('light')`); await wait(300);
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
