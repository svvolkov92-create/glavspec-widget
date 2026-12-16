'use strict';
// 4.66 walkthrough: «Все карточки» — views with counts, the line of conditions, «Просмотр» by project with assignments inside, «Правка» saved together, «Разбор».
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
    const W = ops => js(`window.api.write(${JSON.stringify(ops)}, { action: 'test' })`);
    const set = (sel, v, ev = 'change') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`);
    const keydown = (sel, key) => js(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
    try {
      win.setSize(1500, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      // ЭОМ (demo-t6) issues two assignments: one late, one not.
      const T = data().tasks, t6 = T['demo-t6'];
      const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const ago = new Date(); ago.setDate(ago.getDate() - 9); const later = new Date(); later.setDate(later.getDate() + 30);
      const asg = (id, to, fin) => ({ type: 'set', col: 'tasks', id, data: { projectId: t6.projectId, kind: 'assign', parentId: 'demo-t6', toTaskIds: [to], sections: t6.sections, title: 'Задание', note: '', status: 'in_progress', start: t6.start, finish: fin, history: [], comments: [], dependsOn: [] } });
      await W([asg('z466a', 'demo-t7', iso(ago)), asg('z466b', 'demo-t5', iso(later))]); await wait(600);
      await act('tab', { id: 'tasks' }); await wait(700);

      await step('4.66: views with counts and the line of conditions instead of six lists', async () => {
        check('no old filter lists', !(await js(`!!document.querySelector('#f-project, #f-status, #f-owner, #f-preset, .qf-row')`)));
        const tabs = await js(`[...document.querySelectorAll('.lc-views .lc-v')].map(b => b.textContent.trim())`);
        check('the views: Все, Мои, Сорвано, Сдача на неделе, На проверке, Без исполнителя, Новое', ['Все', 'Мои', 'Сорвано', 'Сдача на неделе', 'На проверке', 'Без исполнителя', 'Новое для меня'].every(n => tabs.some(t => t.startsWith(n))) && tabs.every(t => /\d$/.test(t)), JSON.stringify(tabs));
        check('«Все» is on', /^Все/.test(await txt('.lc-v.on')));
        await shot('466-01-view');
      });

      await step('4.66: «Просмотр» — projects as headers, assignments inside their section, one line per card', async () => {
        check('project headers with totals', await js(`document.querySelectorAll('tr.lc-gh').length`) >= 2 && /карточ/.test(await txt('tr.lc-gh .lc-agg')));
        check('no «Проект» column', !(await js(`!!document.querySelector('.lc-tree th[data-col="project"]')`)));
        const sec = await js(`(() => { const r = document.querySelector('tr.row[data-id="demo-t6"]'); return r ? { tw: !!r.querySelector('[data-act="lc-sec"]'), chip: r.querySelector('.lc-asg')?.textContent || '' } : null; })()`);
        check('ЭОМ has its assignments: ▾ and «2 зад. · 1 сорв.»', sec?.tw && /2 зад/.test(sec.chip) && /1 сорв/.test(sec.chip), JSON.stringify(sec));
        const kids = () => js(`(() => { const rows = [...document.querySelectorAll('tbody tr')]; const i = rows.findIndex(r => r.dataset.id === 'demo-t6'); return rows.slice(i + 1).filter(r => r.classList.contains('lc-kid-r')).map(r => r.dataset.id); })()`);
        const k1 = await kids();
        check('a late assignment opens its section by itself', k1.includes('z466a') && k1.includes('z466b'), JSON.stringify(k1));
        await click('tr.row[data-id="demo-t6"] [data-act="lc-sec"]'); await wait(300);
        check('▸ folds them', !(await js(`!!document.querySelector('tr.row[data-id="z466a"]')`)));
        await click('tr.row[data-id="demo-t6"] [data-act="lc-sec"]'); await wait(300);
        const late = await js(`(() => { const r = document.querySelector('tr.row[data-id="z466a"]'); return { due: r?.querySelector('.due-c.bad')?.textContent || '', st: r?.querySelector('td[data-edit="status"] .chip')?.textContent || '' }; })()`);
        check('lateness stands by the date; the status is the real one', /сорван 9 дн/.test(late.due) && /В работе/.test(late.st), JSON.stringify(late));
        const h = await js(`Math.max(...[...document.querySelectorAll('.lc-tree tbody tr.row')].slice(0, 12).map(r => r.getBoundingClientRect().height))`);
        check('one line per card', h < 44, String(h));
        const pid = await js(`document.querySelector('tr.lc-gh').dataset.id`);
        await click('tr.lc-gh'); await wait(300);
        check('a header folds its project', !(await js(`[...document.querySelectorAll('tr.row')].some(r => window.AppBridge.state.tasks.get(r.dataset.id)?.projectId === ${JSON.stringify(pid)})`)));
        await click('tr.lc-gh'); await wait(300);
        await shot('466-02-tree');
      });

      await step('4.66: a view and conditions', async () => {
        await click('.lc-v[data-id="b-overdue"]'); await wait(400);
        check('«Сорвано» → a chip «статус: Срок сорван»', await js(`document.querySelector('.lc-tok[data-tok="status"]')?.dataset.v`) === 'overdue' && /^Сорвано/.test(await txt('.lc-v.on')));
        await type('#f-q', 'орлов'); await wait(500);
        check('typing offers conditions', await js(`document.querySelectorAll('#lc-sug [data-act="lc-tok"]').length`) >= 1, await txt('#lc-sug'));
        await keydown('#f-q', 'Enter'); await wait(400);
        const toks = await js(`[...document.querySelectorAll('.lc-tok')].map(x => x.dataset.tok)`);
        check('Enter takes the first offer; the text goes', toks.length === 2 && (await js(`document.querySelector('#f-q').value`)) === '', JSON.stringify(toks));
        check('a new set of conditions can be saved as a view', await visible('[data-act="preset-save"]'));
        await click('[data-act="preset-save"]'); await wait(200);
        await js(`document.querySelector('#m-text').value = 'Электрика сорвано'; document.querySelector('.modal-back form').requestSubmit()`); await wait(300);
        check('the saved view is a tab and is on', /^Электрика сорвано/.test(await txt('.lc-v.on')));
        await shot('466-03-tokens');
        await keydown('#f-q', 'Backspace'); await wait(300);
        check('Backspace in the empty field drops the last condition', await js(`document.querySelectorAll('.lc-tok').length`) === 1);
        await click('.lc-tok [data-act="lc-tok-del"]'); await wait(300);
        check('✕ drops a condition', await js(`document.querySelectorAll('.lc-tok').length`) === 0 && /^Все/.test(await txt('.lc-v.on')));
        await type('#f-q', 'сорв'); await wait(400);
        await keydown('#f-q', 'Escape'); await wait(300);
        check('Esc — only the text search, no offers', !(await js(`!!document.querySelector('#lc-sug')`)) && (await js(`document.querySelector('#f-q').value`)) === 'сорв');
        await click('[data-act="preset-reset"]'); await wait(300);
      });

      await step('4.66: «Правка» — cells change, nothing is written before «Сохранить»', async () => {
        await click('[data-act="lc-mode"][data-v="edit"]'); await wait(500);
        check('a sheet with inputs', await js(`document.querySelectorAll('.lc-edit [data-ed$="|finish"]').length`) >= 5);
        const before = data().tasks['demo-t6'];
        await set('[data-ed="demo-t6|finish"]', '2001-01-01'); await wait(100);
        await js(`document.querySelector('[data-ed="demo-t6|finish"]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`); await wait(400);
        check('finish before start — red, «Сохранить» off', await js(`!!document.querySelector('[data-ed="demo-t6|finish"]').closest('td.lc-bad')`) && await js(`document.querySelector('[data-act="lc-save"]').disabled`));
        await click('tr[data-id="demo-t6"] [data-act="lc-undo"]'); await wait(300);
        check('↺ returns the row', !(await js(`!!document.querySelector('[data-act="lc-save"]')`)));
        await set('[data-lcpick="*"]', 'on'); await js(`(() => { const c = document.querySelector('[data-lcpick="*"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(400);
        check('the head tick marks every row; the bar shows', /Отмечено: \d+/.test(await txt('.lc-bulk')));
        await click('[data-act="lc-unpick"]'); await wait(200);
        for (const id of ['demo-t6', 'demo-t7']) await js(`(() => { const c = document.querySelector('[data-lcpick="${id}"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await wait(300);
        await click('[data-act="lc-shift"][data-v="14"]'); await wait(400);
        check('+14 дн staged on both, highlighted', await js(`document.querySelectorAll('td.lc-chg').length`) >= 2 && /изменено полей: 2/.test(await txt('.lc-ebar')));
        check('still not written', data().tasks['demo-t6'].finish === before.finish);
        await set('[data-ed="demo-t7|status"]', await js(`[...document.querySelector('[data-ed="demo-t7|status"]').options].map(o => o.value).find(v => v !== window.AppBridge.state.tasks.get('demo-t7').status)`)); await wait(400);
        await shot('466-04-edit');
        const fin6 = await js(`document.querySelector('[data-ed="demo-t6|finish"]').value`);
        await click('[data-act="lc-save"]'); await wait(400);
        await js(`(() => { const s = document.querySelector('#m-reason'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('.modal form, form.modal').requestSubmit(); })()`); await wait(800);
        const after = data().tasks;
        check('saved together, the reason in each history', after['demo-t6'].finish === fin6 && after['demo-t6'].history.at(-1).type === 'finish' && after['demo-t7'].history.some(h => h.type === 'finish'), `${before.finish} → ${after['demo-t6'].finish}`);
        check('the status went too, with its history', after['demo-t7'].history.some(h => h.type === 'status' && /правка таблицей/.test(h.note)));
        check('nothing staged after saving', !(await js(`!!document.querySelector('td.lc-chg')`)));
      });

      await step('4.66: «Разбор» — baskets with their buttons', async () => {
        await click('[data-act="lc-mode"][data-v="triage"]'); await wait(500);
        const bk = await js(`[...document.querySelectorAll('.lc-bk h4')].map(h => h.textContent.replace(/\\s+/g, ' ').trim())`);
        check('baskets', bk.some(t => /Срок сорван/.test(t)), JSON.stringify(bk));
        await shot('466-05-triage');
        const rev = await js(`document.querySelector('.lc-bk-review [data-act="lc-accept"]')?.dataset.id || ''`);
        if (rev) {
          await click(`.lc-bk-review [data-act="lc-accept"][data-id="${rev}"]`); await wait(800);
          check('«Принять» accepts', data().tasks[rev].status === 'done');
        } else check('a card on review in the demo', false);
        await click('[data-act="lc-mode"][data-v="view"]'); await wait(400);
        check('the mode is remembered', await js(`JSON.parse(localStorage.getItem('glavspec.tlMode'))`) === 'view');
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
