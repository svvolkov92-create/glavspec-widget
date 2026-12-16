'use strict';
// 4.64 walkthrough: the messages window — rail, «Сведения», a reply with a quote, a card beside its discussion, «Входящие», search across chats.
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
    const enter = sel => js(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    const txt = sel => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
    try {
      win.setSize(1500, 950); await wait(700);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(1200);
      await js(`document.querySelector('.tour [data-act="tour-close"], .tour .x')?.click()`); await wait(200);
      const pchat = Object.keys(data().chats).find(id => data().chats[id].kind === 'project' && data().chats[id].projectId === 'demo-p2');
      await act('msg-full'); await wait(500);

      await step('4.64: the big window — the rail instead of the tabs', async () => {
        check('a rail of sections', await js(`document.querySelectorAll('.msg-panel.full .mp-rail .mr-it').length`) >= 6);
        check('the list tabs are hidden', await js(`getComputedStyle(document.querySelector('.msg-panel.full .mp-list > .mc-tabs')).display === 'none'`));
        check('«Входящие» has a number', /\d/.test(await txt('.mp-rail [data-v="inbox"] .mc-n')));
      });

      await step('4.64 (1): «Сведения» beside a project chat', async () => {
        await act('msg-chat', { id: pchat }); await wait(500);
        const side = await txt('.mc-side');
        check('participants, files, cards, the project', /Участники/.test(side) && /Файлы и ссылки/.test(side) && /Карточки в разговоре/.test(side) && /Проект/.test(side), side.slice(0, 200));
        await click('.mc-head [data-act="msg-info"]'); await wait(300);
        check('«Сведения» hides and is remembered', !(await js(`!!document.querySelector('.mc-side')`)) && await js(`localStorage.getItem('glavspec.msgSide') === 'false'`));
        await click('.mc-head [data-act="msg-info"]'); await wait(300);
        check('…and comes back', await js(`!!document.querySelector('.mc-side')`));
      });

      await step('4.64 (1): ↩ — a reply quotes the message', async () => {
        await js(`[...document.querySelectorAll('#mc-msgs .chat-msg.in')].at(-1).querySelector('[data-act="mc-reply"]').click()`); await wait(300);
        check('the quote bar over the field', /Ответ/.test(await txt('.mc-replybar')) && /схема ввода/.test(await txt('.mc-replybar')));
        await type('#msg-text', 'Схема будет к 18.12');
        await enter('#msg-text'); await wait(800);
        const last = (data().chats[pchat].messages || []).at(-1);
        check('sent at once, the quote first', /^> .+: .*схема ввода/.test(last.text) && /Схема будет к 18\.12$/.test(last.text), JSON.stringify(last.text));
        check('the quote does not mention again', !(last.mentions || []).length, JSON.stringify(last.mentions));
        check('drawn as a quote', /схема ввода/.test(await js(`[...document.querySelectorAll('#mc-msgs .chat-msg.out')].at(-1).querySelector('.mc-quote')?.textContent || ''`)));
        check('the list shows the answer, not the quote', !/^Вы: >/.test(await js(`[...document.querySelectorAll('.mc-item')].find(b => b.dataset.id === '${pchat}' || b.dataset.id === 'p_demo-p2')?.querySelector('.mc-prev')?.textContent || 'Вы: ok'`)));
        await shot('464-01-chat');
      });

      await step('4.64 (6): a card discussion has the card beside it, its events among the messages', async () => {
        const t = data().tasks['demo-t7'], now = Date.now(), iso = ms => new Date(ms).toISOString();
        await W([{ type: 'update', col: 'tasks', id: 'demo-t7', data: { comments: [...(t.comments || []), { id: 'c464', ts: iso(now - 3600e3), userId: 'demo-u2', user: 'Пример: Белова Н.А.', text: 'Готовлю схему' }],
          history: [...(t.history || []), { ts: iso(now - 1800e3), date: iso(now).slice(0, 10), type: 'finish', from: t.finish, to: t.finish, reason: 'input', note: 'ждём ТУ' }] } }]); await wait(600);
        await act('msg-chat', { id: 't:demo-t7' }); await wait(500);
        check('the card beside: status, dates, readiness', /Готовность/.test(await txt('.mc-side')) && /Открыть карточку/.test(await txt('.mc-side')));
        check('its event among the messages', await js(`document.querySelectorAll('#mc-msgs .mc-sys').length`) >= 1);
        await shot('464-02-card');
        await click('[data-act="mc-events"]'); await wait(300);
        check('«только сообщения» hides the events', await js(`document.querySelectorAll('#mc-msgs .mc-sys').length`) === 0);
        await click('[data-act="mc-events"]'); await wait(200);
      });

      await step('4.64 (2): «Входящие» — answered, read, put off right there', async () => {
        await click('.mp-rail [data-v="inbox"]'); await wait(400);
        const keys = await js(`[...document.querySelectorAll('.ib-item')].map(x => x.dataset.key)`);
        check('what waits for me: mentions and a personal message', keys.length >= 2 && keys.some(k => k.startsWith('d_')) && keys.some(k => k === 'g_demoplan'), JSON.stringify(keys));
        await shot('464-03-inbox');
        const dk = keys.find(k => k.startsWith('d_'));
        await click(`.ib-item[data-key="${dk}"] [data-act="ib-reply"]`); await wait(300);
        await type('#ib-text', 'Да, конечно'); await enter('#ib-text'); await wait(900);
        check('the answer went to the chat', /Да, конечно/.test((data().chats[dk].messages || []).at(-1)?.text || ''));
        check('…and the item left', !(await js(`!!document.querySelector('.ib-item[data-key="${dk}"]')`)));
        await click('.ib-item[data-key="g_demoplan"] [data-act="ib-snooze"]'); await wait(300);
        check('«Напомнить завтра» puts it off', !(await js(`!!document.querySelector('.ib-item[data-key="g_demoplan"]')`)) && /g_demoplan/.test(await js(`Object.keys(localStorage).filter(k => k.includes('msgSnooze')).map(k => localStorage.getItem(k)).join()`)));
        const left = await js(`[...document.querySelectorAll('.ib-item')].map(x => x.dataset.key)`);
        if (left.length) { await click(`.ib-item [data-act="ib-read"]`); await wait(400); check('«Прочитано» clears it', (await js(`document.querySelectorAll('.ib-item').length`)) === left.length - 1); }
      });

      await step('4.64 (9): search across every conversation', async () => {
        await click('.mp-rail [data-v="search"]'); await wait(300);
        await type('#ms-q', 'кран'); await wait(300);
        check('found in the project chat', /кран-балки/i.test(await txt('.ms-res')));
        check('the field keeps the focus while typing', await js(`document.activeElement?.id === 'ms-q'`));
        await shot('464-04-search');
        await click('.ms-res [data-act="ms-open"]'); await wait(600);
        check('opens the conversation on the match', await js(`!!document.querySelector('#mc-msgs mark.mc-hit.cur')`) && /кран/i.test(await txt('#mc-msgs mark.mc-hit.cur')));
        await act('msg-rail', { v: 'search' }); await wait(200);
        await type('#ms-q', 'нетакогослова'); await wait(200);
        check('nothing found — said so', /Ничего не нашлось/.test(await txt('.ms-res')));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
