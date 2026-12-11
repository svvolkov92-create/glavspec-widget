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
    const act = (a, extra = {}) => js(`(() => { const b = document.createElement('button'); b.dataset.act = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(extra)}); document.body.append(b); b.click(); b.remove(); })()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await js(`localStorage.setItem('glavspec.sendUndo', '0')`); // 4.58: messages go at once in this walkthrough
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
          // The grip shows on hover; the move is by the pointer's way: from the last block's corner to the first one's.
          const g = last.querySelector('.ov-grip'), lr = last.getBoundingClientRect(), fr = first.getBoundingClientRect();
          const ev = (t, x, y) => (t === 'pointerdown' ? g : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
          ev('pointerdown', lr.right - 20, lr.top + 2); ev('pointermove', lr.right - 40, lr.top - 20); ev('pointermove', fr.right - 20, fr.top + 2); ev('pointerup', fr.right - 20, fr.top + 2);
          await new Promise(r => setTimeout(r, 400));
          return { key, firstNow: document.querySelector('.day-grid .ov-blk')?.dataset.ovKey };
        })()`);
        check('⠿ drags a block of the day', moved.firstNow === moved.key, JSON.stringify(moved));
        await shot('435-03-day');
        await js(`document.querySelector('.day-grid .ov-blk .panel-h h3').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`); await wait(200);
        check('the right click offers fold, width, hide, «Как было»', await js(`['blk-fold', 'blk-wide', 'ov-hide', 'blk-reset'].every(a => !!document.querySelector('#ov-menu [data-act="' + a + '"]'))`));
        await click('#ov-menu [data-act="blk-reset"]'); await wait(300);
        const back = await js(`[...document.querySelectorAll('.day-grid .ov-blk')].map(b => b.dataset.ovKey + (b.classList.contains('wide') ? '*' : '') + (b.querySelector('.panel.folded') ? '_' : '')).join(',')`);
        check('«Как было» brings the day back (order, width, folds)', /^kpis\*,(ai\*,)?(radar,)?first,mine$/.test(back), back); // the AI block shows only while the AI is there; the radar (4.60) — for the GIP and chiefs
        await tab('overview'); await wait(400);
        check('«Сводка» has the same tools (▾, ⇔)', await js(`!!document.querySelector('.ov-grid .ov-blk [data-act="blk-fold"]') && !!document.querySelector('.ov-grid .ov-blk [data-act="blk-wide"]')`));
      });
      // ---- 4.36 ----
      await step('4.36: the project\'s chats slide out, the window stays inside, «Открепить»', async () => {
        await click('#tabs [data-act="msg-full"]'); await wait(500);
        if (await js(`!!document.querySelector('.mp-left .mp-hub')`)) { await click('.mp-left [data-act="msg-proj-back"]'); await wait(400); }
        await click(`.mp-left [data-act="msg-proj"][data-id="p_${pid}"]`); await wait(150);
        check('the hub slides out over the list (a layer, with the animation class)', await js(`!!document.querySelector('.mp-left .mp-hub.in') && document.querySelector('.mp-left .mp-list')?.hasAttribute('inert')`));
        await click('.mh [data-act="msg-proj-back"]'); await wait(450);
        check('«‹» slides it back', await js(`!document.querySelector('.mp-left .mp-hub') && !document.querySelector('.mp-list[inert]')`));
        check('«Открепить» is offered in the window', await js(`!!document.querySelector('.msg-panel [data-act="msg-detach"]')`));
        win.setSize(1000, 700); await wait(600);
        const r = await js(`(() => { const r = document.querySelector('.msg-panel.full').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: document.documentElement.clientWidth, h: innerHeight }; })()`);
        check('a smaller program window: the messages window moves in, not a pixel outside', r.l >= 0 && r.r <= r.w && r.b <= r.h && r.t >= 40, JSON.stringify(r));
        win.setSize(1500, 950); await wait(500);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
      });

      await step('4.36: blocks — free places, the others make room, sizes', async () => {
        await tab('day'); await wait(400);
        await js(`document.querySelector('[data-act="ov-show-all"][data-scope="day"]')?.click()`); await wait(300);
        // 4.60: the layout is checked on the three blocks it was written for — the radar is put aside
        await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="radar"] [data-act="ov-hide"]')?.click()`); await wait(300);
        const pos = () => js(`Object.fromEntries([...document.querySelectorAll('.day-grid .ov-blk')].map(b => [b.dataset.ovKey, { x: Math.round(b.offsetLeft), y: Math.round(b.offsetTop), w: Math.round(b.offsetWidth), h: Math.round(b.offsetHeight) }]))`);
        const drag = (sel, dx, dy) => js(`(async () => {
          const h = document.querySelector(${JSON.stringify(sel)}), r = h.closest('.ov-blk').getBoundingClientRect(), x0 = r.right - 20, y0 = r.top + 2;
          const ev = (t, x, y) => (t === 'pointerdown' ? h : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
          ev('pointerdown', x0, y0); ev('pointermove', x0 + 10, y0 + 10); ev('pointermove', x0 + ${dx}, y0 + ${dy}); ev('pointerup', x0 + ${dx}, y0 + ${dy});
          await new Promise(r => setTimeout(r, 450));
        })()`);
        check('the day is laid out on the grid', await js(`document.querySelector('.day-grid').classList.contains('laid')`));
        const p0 = await pos();
        // «Мои карточки» onto the free half to the right of «Сначала это» (half width).
        await js(`document.querySelector('.day-grid .ov-blk[data-ov-key="first"] [data-act="blk-wide"]')?.closest('.ov-blk').classList.contains('wide') && document.querySelector('.day-grid .ov-blk[data-ov-key="first"] [data-act="blk-wide"]').click()`); await wait(400);
        const p1 = await pos();
        await drag('.day-grid .ov-blk[data-ov-key="mine"] .ov-grip', (p1.first.x + p1.first.w + 16) - p1.mine.x, p1.first.y - p1.mine.y);
        const p2 = await pos();
        check('a block goes onto free space beside another', p2.mine.x > p2.first.x + p2.first.w - 5 && Math.abs(p2.mine.y - p2.first.y) < 12, JSON.stringify({ p0, p1, p2 }));
        // Dropped onto «Сначала это»: that one makes room (moves down), nothing else jumps.
        await drag('.day-grid .ov-blk[data-ov-key="mine"] .ov-grip', p2.first.x - p2.mine.x, 0);
        const p3 = await pos();
        check('dropped onto another block — that one moves down to make room', p3.mine.y < p3.first.y && Math.abs(p3.mine.x - p2.first.x) < 12, JSON.stringify(p3));
        await drag('.day-grid .ov-blk[data-ov-key="mine"] .blk-rs', 120, 160);
        const p4 = await pos();
        check('the corner changes width and height; the block below makes room', p4.mine.w > p3.mine.w + 60 && p4.mine.h > p3.mine.h + 100 && p4.first.y >= p4.mine.y + p4.mine.h, JSON.stringify(p4));
        await shot('436-01-day-grid');
        await act('blk-reset', { scope: 'day' }); await wait(300);
        await tab('overview'); await wait(400);
        await click('.pg-t tr.grp [data-act="fold"]'); await wait(300);
        check('«Выполнение»: a subgroup folds by its triangle', await js(`!!document.querySelector('.pg-t tr.grp.folded') && /▸/.test(document.querySelector('.pg-t tr.grp.folded .tree-tg')?.textContent || '')`));
        await click('.pg-t tr.grp.folded [data-act="fold"]'); await wait(200);
      });

      await step('4.36: assignments — grouped by the recipients\' direction, follow the head card', async () => {
        const now = new Date().toISOString(), d = new Date(); d.setDate(d.getDate() + 10); const fin = d.toISOString().slice(0, 10);
        const base = { projectId: pid, status: 'not_started', start: now.slice(0, 10), finish: fin, history: [], comments: [], coOwnerIds: [], milestones: [], plan: [], payments: [], dependsOn: [], ownerId: 'u-gip' };
        const ops = [
          { type: 'set', col: 'tasks', id: 'x-ov', data: { ...base, sections: ['ОВ'], section: 'ОВ', title: 'ОВ' } },
          ...[['ЭОМ', 'eom'], ['ЭС', 'es'], ['ЭН', 'en']].map(([m, k]) => ({ type: 'set', col: 'tasks', id: 'x-' + k, data: { ...base, sections: [m], section: m, title: m } })),
          ...[['ЭОМ', 'eom'], ['ЭС', 'es'], ['ЭН', 'en']].map(([m, k]) => ({ type: 'set', col: 'tasks', id: 'a-' + k, data: { ...base, kind: 'assign', parentId: 'x-ov', toTaskIds: ['x-' + k], sections: ['ОВ'], section: 'ОВ', title: 'Задание ОВ → ' + m, note: 'Нагрузки для ' + m } })),
        ];
        await js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`); await wait(600);
        await tab('kanban'); await wait(300);
        await js(`(() => { const c = document.querySelector('input[data-act="show-assign"][data-v="kanban"]'); if (c && !c.checked) c.click(); })()`); await wait(400);
        const card = await js(`[...document.querySelectorAll('.kb-card')].find(c => (c.dataset.kbId || '').startsWith('ag:'))?.textContent.replace(/\\s+/g, ' ') || ''`);
        check('Kanban: «ОВ → электрикам · 3 задания» as one card', /ОВ → электрикам · 3 задания/.test(card), card.slice(0, 120) + ' | ' + await js(`[...document.querySelectorAll('.kb-card')].map(c => c.dataset.kbId).join(',') + ' chk=' + document.querySelector('input[data-act="show-assign"][data-v="kanban"]')?.checked`));
        await js(`[...document.querySelectorAll('.kb-card')].find(c => (c.dataset.kbId || '').startsWith('ag:')).click()`); await wait(300);
        check('a click lists the three assignments', await js(`document.querySelectorAll('#card-menu.asg-menu [data-act="open-task"]').length === 3`));
        await shot('436-02-asg-group');
        await click('#card-menu [data-act="asg-group-issue"]'); await wait(700);
        check('«Выдал все» issues the three', ['a-eom', 'a-es', 'a-en'].every(id => data().tasks[id].status === 'review'));
        await tab('tasks'); await wait(300);
        check('the task list shows the group as one row', await js(`[...document.querySelectorAll('tbody tr.row')].some(r => (r.dataset.id || '').startsWith('ag:'))`));
        await tab('projects'); await js(`document.querySelector('[data-act="project-page"][data-id="${pid}"], [data-act="goto-project"][data-id="${pid}"]')?.click()`); await wait(500);
        check('the project page: «Задания смежникам» has the group line', await js(`/электрикам/.test(document.querySelector('.asg-t tr.asg-grp')?.textContent || '')`));
      });
      // ---- 4.37 ----
      await step('4.37: search in the messenger — chats by name, messages in a chat', async () => {
        await tab('day'); await wait(200);
        await click('#tabs [data-act="msg-full"]'); await wait(500);
        if (await js(`!!document.querySelector('.mp-left .mp-hub')`)) { await click('.mp-left [data-act="msg-proj-back"]'); await wait(400); }
        await js(`(() => { const i = document.getElementById('mc-q'); i.focus(); i.value = 'планёрка'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300);
        const titles = await js(`[...document.querySelectorAll('.mp-list .mc-item .mc-top b')].map(b => b.textContent)`);
        check('the list keeps only chats with the words in the name (ё = е)', titles.length === 1 && /Планёрка/.test(titles[0]) && await js(`document.activeElement?.id === 'mc-q'`), titles.join('|'));
        await click('.mp-list .mc-item'); await wait(300);
        await click('.mp-right [data-act="mc-find"]'); await wait(200);
        await js(`(() => { const i = document.getElementById('mc-find'); i.value = 'ЖК'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300);
        check('matches lit, the counter shows «N из M»', await js(`document.querySelectorAll('.mc-msgs mark.mc-hit').length >= 1 && /из/.test(document.getElementById('mc-find-n').textContent) && !!document.querySelector('mark.mc-hit.cur')`), await js(`document.getElementById('mc-find-n')?.textContent`));
        await shot('437-01-search');
        await js(`document.getElementById('mc-find').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(200);
        check('Esc closes the search, the marks go', await js(`!document.getElementById('mc-find') && !document.querySelector('mark.mc-hit')`));
        await click('[data-act="mc-q-clear"]'); await wait(200);
        await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
      });
      await step('4.37: the colour schemes of 28.11 and the logo of «Тандем»', async () => {
        for (const t of ['sheet', 'tracing', 'station', 'terminal', 'coal', 'onyx']) {
          await js(`window.api.setTheme('${t}')`); await wait(250);
          const bg = await js(`getComputedStyle(document.body).getPropertyValue('--bg').trim() || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`);
          check(`«${t}» — its own colours`, await js(`document.documentElement.dataset.theme`) === t && !!bg, bg);
          if (t === 'station') await shot('437-02-station');
        }
        await js(`window.api.setTheme('tandem')`); await wait(300);
        await js(`document.querySelector('#shell')?.classList.contains('nav-left') || (() => { const b = document.createElement('button'); b.dataset.act = 'nav-pos'; b.dataset.v = 'left'; document.body.append(b); b.click(); b.remove(); })()`); await wait(400);
        const lg = await js(`(() => { const l = document.querySelector('.nav-logo').getBoundingClientRect(), n = document.querySelector('#nav').getBoundingClientRect(); return { lw: Math.round(l.width), lh: Math.round(l.height), nw: Math.round(n.width), small: getComputedStyle(document.querySelector('.brand-logo')).display }; })()`);
        check('«Тандем», menu on the left: the logo the width of the menu, at its top; the small one in the title gone', lg.lw >= lg.nw - 30 && lg.lh > 30 && lg.small === 'none', JSON.stringify(lg));
        await shot('437-03-tandem-logo');
        await js(`window.api.setTheme('system')`); await wait(200);
      });

      await step('4.38: folding a block of «Мой день» glides', async () => {
        const act = (a, extra = '') => js(`(() => { const b = document.createElement('button'); b.dataset.act = '${a}'; ${extra} document.body.append(b); b.click(); b.remove(); })()`);
        await act('set-anim', `b.dataset.v = '1';`); await wait(100);
        await tab('day'); await wait(300);
        const key = await js(`(() => { const b = [...document.querySelectorAll('.day-grid > .ov-blk')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0]; return b && b.dataset.ovKey; })()`);
        const h0 = await js(`document.querySelector('.day-grid > .ov-blk[data-ov-key="${key}"]').offsetHeight`);
        await act('blk-fold', `b.dataset.scope = 'day'; b.dataset.id = '${key}';`);
        await wait(60);
        const mid = await js(`(() => { const el = document.querySelector('.day-grid > .ov-blk[data-ov-key="${key}"]'); return { anims: el.getAnimations().length, h: el.getBoundingClientRect().height, gliding: el.classList.contains('blk-gliding'), oldContent: !el.querySelector('.panel.folded') }; })()`);
        check('folding: the block is gliding, its contents still there while it closes', mid.anims > 0 && mid.gliding && mid.oldContent && mid.h < h0 + 1, JSON.stringify({ h0, ...mid }));
        await wait(400);
        const end = await js(`(() => { const el = document.querySelector('.day-grid > .ov-blk[data-ov-key="${key}"]'); return { anims: el.getAnimations().length, h: el.offsetHeight, folded: !!el.querySelector('.panel.folded') || /▸/.test(el.querySelector('.ov-tools').textContent), gliding: el.classList.contains('blk-gliding') }; })()`);
        check('folded: down to the title, the glide over', end.anims === 0 && !end.gliding && end.folded && end.h < h0, JSON.stringify({ h0, ...end }));
        await act('blk-fold', `b.dataset.scope = 'day'; b.dataset.id = '${key}';`);
        await wait(60);
        const up = await js(`(() => { const el = document.querySelector('.day-grid > .ov-blk[data-ov-key="${key}"]'); return { anims: el.getAnimations().length, h: el.getBoundingClientRect().height }; })()`);
        check('unfolding glides too', up.anims > 0 && up.h < h0, JSON.stringify({ h0, ...up }));
        await wait(400);
        check('unfolded: the height as before', Math.abs(await js(`document.querySelector('.day-grid > .ov-blk[data-ov-key="${key}"]').offsetHeight`) - h0) <= 2);
        await act('set-anim', `b.dataset.v = '0';`);
      });

      await step('4.39: the project page — summary and participants are blocks you can resize and move', async () => {
        await tab('projects'); await js(`document.querySelector('[data-act="project-page"][data-id="${pid}"], [data-act="goto-project"][data-id="${pid}"]')?.click()`); await wait(500);
        const pos = () => js(`Object.fromEntries([...document.querySelectorAll('.pt-grid > .ov-blk')].map(el => [el.dataset.ovKey, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }]))`);
        const drag = (sel, dx, dy) => js(`(async () => {
          const h = document.querySelector(${JSON.stringify(sel)}), r = h.closest('.ov-blk').getBoundingClientRect(), x0 = h.classList.contains('blk-rs') ? r.right - 4 : r.right - 20, y0 = h.classList.contains('blk-rs') ? r.bottom - 4 : r.top + 2;
          const ev = (t, x, y) => (t === 'pointerdown' ? h : document).dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
          ev('pointerdown', x0, y0); ev('pointermove', x0 - 10, y0 + 10); ev('pointermove', x0 + ${dx}, y0 + ${dy}); ev('pointerup', x0 + ${dx}, y0 + ${dy});
          await new Promise(r => setTimeout(r, 450));
        })()`);
        check('the page head is laid out on the grid of blocks', await js(`!!document.querySelector('.pt-grid.laid > .ov-blk[data-ov-key="sum"]') && !!document.querySelector('.pt-grid.laid > .ov-blk[data-ov-key="people"]')`));
        const p0 = await pos();
        check('both full width at first, participants under the summary', p0.sum.w === p0.people.w && p0.people.y >= p0.sum.y + p0.sum.h, JSON.stringify(p0));
        await drag('.pt-grid .ov-blk[data-ov-key="sum"] .blk-rs', -Math.round(p0.sum.w / 2), 0);
        const p1 = await pos();
        check('the corner makes the summary half as wide', Math.abs(p1.sum.w - (p0.sum.w - 16) / 2) < 40, JSON.stringify(p1));
        await drag('.pt-grid .ov-blk[data-ov-key="people"] .blk-rs', -Math.round(p1.people.w / 2), 0);
        const p2 = await pos();
        await drag('.pt-grid .ov-blk[data-ov-key="people"] .ov-grip', (p2.sum.x + p2.sum.w + 16) - p2.people.x, p2.sum.y - p2.people.y);
        const p3 = await pos();
        check('participants go beside the summary', p3.people.x > p3.sum.x + p3.sum.w - 5 && Math.abs(p3.people.y - p3.sum.y) < 12, JSON.stringify({ p2, p3 }));
        await shot('439-01-project-blocks');
        const saved = await js(`JSON.parse(localStorage.getItem('glavspec.projBlocks') || '{}').layout || {}`);
        check('the layout is saved (one for every project)', saved.people && saved.sum && saved.people.x > saved.sum.x && saved.sum.w < 12, JSON.stringify(saved));
        check('resized sideways — the height still follows the content (nothing cut)', saved.sum.h == null && saved.people.h == null && await js(`!document.querySelector('.pt-grid .ov-blk.fixed-h') && [...document.querySelectorAll('.pt-grid > .ov-blk')].every(el => el.scrollHeight <= el.clientHeight + 2)`));
        await act('blk-reset', { scope: 'pt' }); await wait(300);
        const p5 = await pos();
        check('«Как было» — both full width again', p5.sum.w === p0.sum.w && p5.people.w === p0.people.w, JSON.stringify(p5));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
