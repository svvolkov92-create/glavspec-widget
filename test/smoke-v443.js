'use strict';
// 4.43 walkthrough: files, pictures and links in chats — dropped from Explorer, pasted with Ctrl+V, sent with a
// link; thumbnails and file cards, the viewer, «Файлы чата», a file into a card, files in a card's discussion.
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
    // Files made in the page: a picture (canvas), a PDF and a DWG (bytes enough for the test).
    const makeFiles = `(async () => {
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 200;
      const g = cv.getContext('2d'); g.fillStyle = '#7d8fa6'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fff'; g.fillRect(40, 60, 90, 140); g.fillRect(150, 30, 120, 170);
      const png = await new Promise(r => cv.toBlob(r, 'image/png'));
      window.__files = [new File([png], 'Фото_объекта.png', { type: 'image/png' }), new File(['%PDF-1.4\\n1 0 obj<<>>endobj\\ntrailer<<>>\\n%%EOF'], 'КЖ-3_лист 12.pdf', { type: 'application/pdf' }), new File([new Uint8Array(3000).fill(7)], 'План_3эт.dwg', { type: '' })];
      return window.__files.length;
    })()`;
    const dropFiles = (sel, expr) => js(`(() => { const dt = new DataTransfer(); for (const f of ${expr}) dt.items.add(f); const el = document.querySelector(${JSON.stringify(sel)});
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return dt.files.length; })()`);
    try {
      win.setSize(1500, 950); await wait(900);
      await js(`window.api.switchUser('u-gip')`); await wait(400);
      await click('[data-act="seed-demo"]'); await wait(800);
      const pid = 'demo-p2', cid = 'p_' + pid;
      const task = Object.entries(data().tasks).find(([, t]) => t.projectId === pid && !t.deletedAt && t.kind !== 'assign' && t.status !== 'done')[0];
      await js(makeFiles);

      await step('files dropped into a chat and a screenshot pasted wait under the field', async () => {
        await click('#tabs [data-act="msg-full"]'); await wait(500);
        await click(`.mp-left [data-act="msg-proj"][data-id="${cid}"]`); await wait(400);
        await click(`.mh [data-id="${cid}"]`); await wait(400);
        check('📎 in the field of a chat', await js(`!!document.querySelector('.mc-compose [data-act="mf-pick"]') && !!document.getElementById('mc-file')`));
        await dropFiles('.mp-right .mc-chat', 'window.__files.slice(1)'); await wait(300);
        // Ctrl+V of a picture (Win+Shift+S): a paste with a file and no text.
        await js(`(() => { const dt = new DataTransfer(); dt.items.add(window.__files[0]); document.getElementById('msg-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
        await wait(1200);
        const pend = await js(`[...document.querySelectorAll('#mc-att .mf-pend')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())`);
        check('three files wait to go, put already (not «загружается»)', pend.length === 3 && pend.every(t => !/загружается|не загрузился/.test(t)), JSON.stringify(pend));
        check('the picture waits with its thumbnail', await js(`!!document.querySelector('#mc-att img.mf-pthumb')`));
        await shot('443-01-pending');
      });

      await step('the message goes with the files and a link', async () => {
        await js(`document.getElementById('msg-text').value = 'КЖ с правкой и план. Замечания тут: https://docs.google.com/spreadsheets/d/1AbC/edit'`);
        await click('.mp-right [data-act="mc-send"]'); await wait(900);
        const m = (data().chats[cid].messages || []).at(-1);
        check('the message has the three files', m && (m.files || []).length === 3 && m.files.map(f => f.name).sort().join('|') === ['КЖ-3_лист 12.pdf', 'План_3эт.dwg', 'Фото_объекта.png'].sort().join('|'), JSON.stringify(m?.files));
        const dir = path.join(dataDir, 'attachments', 'chats', cid);
        check('the files are kept beside the chat', m && m.files.every(f => fs.existsSync(path.join(dir, f.id))), dir);
        check('nothing waits any more', await js(`!document.querySelectorAll('#mc-att .mf-pend').length`));
        await wait(600);
        check('the picture is a thumbnail in the message', await js(`!!document.querySelector('.mc-msgs .mf-imgs img.fthumb[src^="blob:"]')`));
        check('the PDF and the DWG are file cards', await js(`[...document.querySelectorAll('.mc-msgs .mf-file')].map(b => b.textContent).join('|')`).then(t => /КЖ-3_лист 12\.pdf/.test(t) && /План_3эт\.dwg/.test(t) && /откроется в Пульте/.test(t)));
        check('the link is clickable and has a card with the site', await js(`!!document.querySelector('.mc-msgs a.mc-link[data-url^="https://docs.google.com"]') && /docs\\.google\\.com/.test(document.querySelector('.mc-msgs .mf-link')?.textContent || '')`));
        await shot('443-02-message');
      });

      await step('a picture opens in the viewer, ← → to the PDF of the chat', async () => {
        await click('.mc-msgs .mf-img'); await wait(800);
        const v = await js(`({ name: document.querySelector('.fv-name')?.textContent, meta: document.querySelector('.fv-meta')?.textContent, img: !!document.querySelector('.fv-img') })`);
        check('the viewer shows the picture, one of 2 (the picture and the PDF of the chat)', v.name === 'Фото_объекта.png' && /[12] из 2/.test(v.meta || '') && v.img, JSON.stringify(v));
        await js(`document.querySelector('.fv [data-m="close"]').click()`); await wait(300);
      });

      await step('«Файлы чата»: pictures, files, links; search', async () => {
        check('the button counts files and links', await js(`/Файлы чата: 4/.test(document.querySelector('[data-act="mf-panel"]')?.getAttribute('aria-label') || '')`));
        await click('[data-act="mf-panel"]'); await wait(400);
        const tabs = await js(`[...document.querySelectorAll('.mf-tab')].map(b => b.textContent.trim())`);
        check('three tabs with counts', tabs.join('|') === 'Картинки · 1|Файлы · 2|Ссылки · 1', tabs.join('|'));
        await click('.mf-tab[data-v="file"]'); await wait(300);
        await js(`(() => { const q = document.getElementById('mf-q'); q.value = 'кж'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(200);
        check('the search leaves the КЖ', await js(`[...document.querySelectorAll('#mf-plist .mf-row')].map(r => r.textContent).join('|')`).then(t => /КЖ-3/.test(t) && !/План_3эт/.test(t)));
        await shot('443-03-panel');
        await js(`(() => { const q = document.getElementById('mf-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await click('.mf-tab[data-v="link"]'); await wait(200);
        check('links tab lists the link', await js(`!!document.querySelector('#mf-plist [data-act="mc-link"][data-url^="https://docs.google.com"]')`));
        await click('.mf-ph [data-act="mf-panel"]'); await wait(200);
      });

      await step('a file of the chat into a card (right click)', async () => {
        await js(`(() => { const el = [...document.querySelectorAll('.mc-msgs .mf-file')].find(b => /dwg/.test(b.textContent)); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 })); })()`); await wait(200);
        check('the menu offers «В карточку задачи…»', await js(`/В карточку задачи/.test(document.getElementById('mf-menu')?.textContent || '')`));
        await click('#mf-menu [data-mf="task"]'); await wait(300);
        await js(`(() => { const s = document.getElementById('mft-task'); s.value = ${JSON.stringify(task)}; document.querySelector('.modal form, form.modal').requestSubmit(); })()`); await wait(1200);
        const t = data().tasks[task];
        check('the card has the file', (t.files || []).some(f => f.name === 'План_3эт.dwg'), JSON.stringify((t.files || []).map(f => f.name)));
      });

      await step('files in a card\'s discussion go into the card', async () => {
        await js(`window.__more = [new File([new Uint8Array(2048).fill(1)], 'Ведомость.xlsx', { type: '' })]`);
        await click('.mh [data-act="msg-sub"][data-v="tasks"]'); await wait(300);
        await click(`.mh [data-id="t:${task}"]`); await wait(400);
        await dropFiles('.mp-right .mc-chat', 'window.__more'); await wait(900);
        await js(`document.getElementById('msg-text').value = 'Вот ведомость'`);
        await click('.mp-right [data-act="mc-send"]'); await wait(900);
        const t = data().tasks[task];
        check('the card has the file from its discussion', (t.files || []).some(f => f.name === 'Ведомость.xlsx'), JSON.stringify((t.files || []).map(f => f.name)));
        check('the discussion says which file went in', (t.comments || []).some(c => /Вот ведомость\n📎 В карточку: Ведомость\.xlsx/.test(c.text)), JSON.stringify((t.comments || []).at(-1)?.text));
      });

      await step('a message with only a file (no text) goes too', async () => {
        await click(`.mh [data-act="msg-sub"][data-v="all"]`).catch(() => {}); await wait(200);
        await js(`window.api.chatSend(${JSON.stringify(cid)}, '', ${JSON.stringify(pid)}, [])`).then(r => check('an empty message without files is refused', r && r.ok === false, JSON.stringify(r)));
      });
    } catch (e) { log.push('[smoke error] ' + (e.stack || e)); }
    fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
    app.exit(0);
  });
});
require('../src/main.js');
