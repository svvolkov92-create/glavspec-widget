// Checks the Tauri window (build/tauri-ui) in Chromium with an in-memory stand-in for the Rust file commands.
// Usage: node src-tauri/ui/prepare-ui.js && node src-tauri/ui/check-ui.js   (needs the playwright package)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.resolve('build/tauri-ui');
const srv = http.createServer((q, res) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream' }); res.end(d); }); }).listen(8766);
const disk = { data: null, settings: { fullBounds: { x: 200, y: 100, width: 1200, height: 800 } }, journal: [], version: 0, seen: 0, saves: 0 };
const sysCalls = [];
const fsMem = {}; // path → Buffer (stand-in for the disk behind the Rust file commands)
const dialogs = []; let nextPath = null, confirmAnswer = true;
// A real cabinet server for the cabinet part (the window reaches it through the http_request stand-in).
const { createServer } = require(require('path').resolve('server/cabinet-server.js'));
const cabDir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'tauri-cab-'));
let cab = null, localCab = null;
const log = []; const check = (n, ok, x = '') => log.push(`${ok ? 'OK  ' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`);
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  // 4.4: the window believes it runs on Windows 11 (Mica, Snap Layouts are offered there only).
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0' });
  // Tauri events between windows: every page of the context gets every event; window opening is queued for the test.
  const opened = [], closed = [];
  let lostCalls = 0;
  await ctx.exposeBinding('__bus', (_s, name, payload) => {
    if (name === '__open') { opened.push(payload); return; }
    if (name === '__close') { closed.push(payload); return; }
    if (name === 'sat:call' && lostCalls > 0) { lostCalls--; return; } // 4.26.1: a request the main window never heard
    for (const pg of ctx.pages()) pg.evaluate(([n, x]) => window.__emit?.(n, x), [name, payload]).catch(() => {});
  });
  await ctx.exposeBinding('__rust', async (_s, cmd, args) => {
    switch (cmd) {
      case 'store_load': disk.seen = disk.version; return { data: disk.data, warning: null, dir: 'C:\\\\AppData\\\\GlavspecWidget' };
      // 4.34: the changed records only (as the SQLite base of files.rs); a restore — the whole data set.
      case 'store_write': {
        if (disk.seen !== disk.version) throw 'conflict';
        disk.data ||= { version: 1 };
        for (const [col, id, doc] of args.changes.puts || []) (disk.data[col] ||= {})[id] = JSON.parse(doc);
        for (const [col, id] of args.changes.dels || []) if (disk.data[col]) delete disk.data[col][id];
        disk.version++; disk.seen = disk.version; disk.saves++; return null;
      }
      case 'store_replace': if (disk.seen !== disk.version) throw 'conflict'; disk.data = JSON.parse(JSON.stringify(args.data)); disk.version++; disk.seen = disk.version; disk.saves++; return null;
      case 'settings_load': return disk.settings;
      case 'settings_save': disk.settings = JSON.parse(JSON.stringify(args.values)); return null;
      case 'journal_append': disk.journal.push(...args.lines); return null;
      case 'journal_read': return [...disk.journal].reverse().filter(e => !args.since || e.ts >= args.since);
      case 'desktop_supported': return true;
      case 'autostart_get': return false;
      case 'autostart_set': sysCalls.push('autostart:' + args.on); return args.on;
      case 'tray_set': disk.tray = args; return null;
      case 'notify': sysCalls.push('notify:' + args.body); return true;
      case 'window_to_bottom': sysCalls.push('bottom'); return true;
      case 'open_data_folder': sysCalls.push('folder'); return null;
      case 'app_quit': sysCalls.push('quit'); return null;
      // 4.42: the core keeps a checked installer (update.rs) and starts it; here — kept in memory.
      case 'update_stage': if (args.sig && args.sig !== 'GOOD') throw 'Подпись обновления не сходится — файл не наш, ставить нельзя.'; if (!args.sig && !args.manual) throw 'У обновления нет подписи.'; fsMem.__staged = { version: args.version, sig: args.sig, bytes: Buffer.from(args.base64, 'base64'), tries: 0 }; sysCalls.push('stage:' + args.version); return null;
      case 'update_pending': return fsMem.__staged ? { version: fsMem.__staged.version, tries: fsMem.__staged.tries, failed: fsMem.__staged.tries >= 2, signed: !!fsMem.__staged.sig } : null;
      case 'update_apply': if (!fsMem.__staged) throw 'Обновление не подготовлено.'; fsMem.__staged.tries++; sysCalls.push('update:' + fsMem.__staged.version); fsMem.__update = fsMem.__staged.bytes; return null;
      case 'known_dirs': return { documents: 'C:\\Users\\gip\\Documents', userData: 'C:\\Users\\gip\\AppData\\Roaming\\GlavspecWidget' };
      case 'dialog_save': case 'dialog_open': dialogs.push({ cmd, ...args }); return nextPath;
      case 'dialog_confirm': dialogs.push({ cmd, ...args }); return confirmAnswer;
      case 'fs_write': fsMem[args.path] = args.text != null ? Buffer.from(args.text, 'utf8') : Buffer.from(args.base64, 'base64'); return null;
      case 'fs_read': if (!fsMem[args.path]) throw 'нет файла ' + args.path; return fsMem[args.path].toString('base64');
      case 'fs_exists': return !!fsMem[args.path] || Object.keys(fsMem).some(k => k.startsWith(args.path + '\\'));
      case 'fs_mkdir': return null;
      case 'fs_list': return Object.keys(fsMem).filter(k => k.startsWith(args.path + '\\')).map(k => k.slice(args.path.length + 1));
      case 'fs_remove': delete fsMem[args.path]; return null;
      case 'open_path': sysCalls.push('open:' + args.path); return '';
      case 'open_url': sysCalls.push('url:' + args.url); return null;
      case 'print_html': sysCalls.push('print'); fsMem.__printed = Buffer.from(args.html); return null;
      case 'http_request': {
        const r = await fetch(args.url, { method: args.method, headers: args.headers, body: args.body ?? undefined });
        return { status: r.status, body: await r.text() };
      }
      case 'secret_protect': return Buffer.from('X' + args.text).toString('base64');
      case 'secret_unprotect': return Buffer.from(args.data, 'base64').toString().slice(1);
      case 'cabinet_local_start': {
        if (!localCab) { localCab = createServer({ dataDir: cabDir, port: 0, host: '127.0.0.1', configFile: cabDir + '/none.json' }); await new Promise(r => localCab.server.listen(0, '127.0.0.1', r)); }
        return { port: localCab.server.address().port, lan: [], teamKey: localCab.teamKey() };
      }
      case 'cabinet_local_stop': return null;
      case 'snap_layouts': sysCalls.push('snap'); return true;
      case 'app_icon': sysCalls.push(`icon:${args.variant ?? 'self'}`); return args.variant ?? 1;
      case 'notify_actions': sysCalls.push(`toast:${args.open}:${args.buttons.map(b => b.label).join('/')}:${args.body}`); return true;
      default: throw 'unknown command ' + cmd;
    }
  });
  await ctx.addInitScript(require('./stub-window.js'));
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const js = (f, a) => p.evaluate(f, a);
  await p.goto('http://127.0.0.1:8766/'); await wait(1200);
  check('first start: GIP and chief created and saved', disk.data && Object.keys(disk.data.users).length === 2 && disk.settings.userId === 'u-chief', JSON.stringify(disk.settings.userId));
  await js(() => window.api.switchUser('u-gip')); await wait(300);
  check('user switch saved', disk.settings.userId === 'u-gip');
  await p.click('[data-act="seed-demo"]'); await wait(1200);
  // 56: with data, the first start shows the introduction for the role (GIP: from «Мой день»).
  {
    const t1 = await js(() => ({ on: !!document.querySelector('.tour'), title: document.querySelector('.tour b')?.textContent, n: document.querySelector('.tour-n')?.textContent, ring: document.querySelector('.tour-on')?.dataset.id }));
    check('4.3: introduction by role on the first start', t1.on && t1.title === 'Мой день' && /из 5/.test(t1.n) && t1.ring === 'day', JSON.stringify(t1));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-tour.png' }).catch(() => {});
    await js(() => document.querySelector('[data-tour="next"]').click()); await wait(200);
    check('4.3: «Далее» moves to the review queue', await js(() => document.querySelector('.tour b')?.textContent) === 'Очередь проверки');
    await js(() => document.querySelector('[data-tour="skip"]').click()); await wait(200);
    check('4.3: «Пропустить» ends it and it does not come back', await js(() => !document.querySelector('.tour') && !document.querySelector('.tour-on') && !!JSON.parse(localStorage.getItem('glavspec.tourDone') || '{}')['u-gip']));
  }
  check('samples written to disk', Object.keys(disk.data.tasks).length >= 5 && Object.keys(disk.data.projects).length >= 2, `${Object.keys(disk.data.tasks).length} tasks`);
  check('journal written', disk.journal.length >= 5 && disk.journal[0].action === 'Примеры добавлены', disk.journal.length + ' ' + disk.journal[0]?.action);
  const tid = Object.keys(disk.data.tasks)[0];
  const r1 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { readiness: 55 } }], { action: 'Готовность' }), tid);
  check('checked write ok and saved', r1.ok && disk.data.tasks[tid].readiness === 55 && !!disk.data.tasks[tid].updatedAt, JSON.stringify(r1));
  const rc = await js(id => window.api.addComment(id, 'Проверка комментария'), tid);
  check('comment saved', rc.ok && disk.data.tasks[tid].comments.some(c => c.text === 'Проверка комментария'));
  await js(() => window.api.setTheme('tandem')); await js(() => window.api.setZoom(1.1)); await js(() => window.api.setOpacity(0.7)); await wait(200);
  check('window settings saved', disk.settings.theme === 'tandem' && disk.settings.zoom === 1.1 && disk.settings.opacity === 0.7, JSON.stringify(disk.settings));
  // A specialist may not change someone else's card: the rule comes from the shared core.
  const spec = Object.entries(disk.data.users).find(([, u]) => u.role === 'specialist')?.[0];
  if (spec) {
    await js(id => window.api.switchUser(id), spec); await wait(300);
    const other = Object.entries(disk.data.tasks).find(([, t]) => t.ownerId !== spec)?.[0];
    const r2 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { budget: 1 } }], {}), other);
    check('rights checked (specialist, other card)', !r2.ok, JSON.stringify(r2));
    await js(() => window.api.switchUser('u-gip')); await wait(300);
  }
  const j = await js(() => window.api.getJournal(''));
  check('journal read back', Array.isArray(j) && j.length >= 6, String(j?.length));
  // Another program wrote the file: the write is refused with a clear message, fresh data is shown.
  disk.data.tasks[tid].readiness = 10; disk.version++;
  const r3 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { readiness: 90 } }], {}), tid);
  await wait(300);
  check('conflict reported', !r3.ok && /изменились/.test(r3.message), JSON.stringify(r3));
  check('fresh data shown after conflict', await js(id => window.AppBridge.state.tasks.get(id)?.readiness, tid) === 10);
  const r4 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { readiness: 90 } }], {}), tid);
  check('next write ok', r4.ok && disk.data.tasks[tid].readiness === 90);
  // Reload: everything comes back from disk.
  await p.reload(); await wait(1200);
  check('after restart: same user, data, theme', await js(() => window.AppBridge.state.me?.id) === 'u-gip' && await js(() => document.documentElement.dataset.theme) === 'tandem' && await js(id => window.AppBridge.state.tasks.get(id)?.readiness, tid) === 90);
  // Messenger: shared rules from src/core/chats.js.
  check('sample chats written', Object.keys(disk.data.chats || {}).length === 3, Object.keys(disk.data.chats || {}).join());
  await p.click('[data-act="msg-open"]'); await wait(300);
  const chatId = await js(() => [...document.querySelectorAll('[data-act="msg-chat"]')].map(b => b.dataset.id).find(id => !/^[tc]:/.test(id)));
  await p.click(`[data-act="msg-chat"][data-id="${chatId}"]`); await wait(300);
  await p.fill('#msg-text', 'Проверка @все'); await p.press('#msg-text', 'Enter'); await wait(600);
  const sent = disk.data.chats[chatId].messages.at(-1);
  check('chat message saved with mentions, field empty', sent.text === 'Проверка @все' && sent.mentions.length >= 1 && (await js(() => document.querySelector('#msg-text').value)) === '', JSON.stringify(sent));
  await p.click(`[data-act="mc-edit"][data-id="${sent.id}"]`); await wait(200);
  await p.fill('#mc-edit', 'Проверка'); await p.press('#mc-edit', 'Enter'); await wait(600);
  const ed = disk.data.chats[chatId].messages.at(-1);
  check('chat message corrected', ed.text === 'Проверка' && !!ed.editedAt && ed.mentions.length === 0, JSON.stringify(ed));
  const g = await js(async () => window.api.chatCreate({ title: 'Проба Tauri', members: [] }));
  check('group chat needs members', !g.ok, JSON.stringify(g));
  const g2 = await js(async () => window.api.chatCreate({ title: 'Проба Tauri', members: ['demo-u1'] }));
  check('group chat created', g2.ok && disk.data.chats[g2.id]?.title === 'Проба Tauri', JSON.stringify(g2));
  await p.click('[data-act="msg-close"]').catch(() => {}); await wait(200);
  // «Запросить у заказчика» (ИРД): an ordinary checked write of the project.
  await js(() => { const pid = [...window.AppBridge.state.projects.keys()][0]; document.body.insertAdjacentHTML('beforeend', `<button id="aq-open" data-act="ask-customer" data-id="${pid}"></button>`); });
  await p.click('#aq-open'); await wait(300);
  await p.fill('#aq-title', 'ТУ на водоснабжение'); await js(() => document.querySelector('.modal form, form.modal').requestSubmit()); await wait(700);
  const pid = await js(() => [...window.AppBridge.state.projects.keys()][0]);
  const pr = disk.data.projects[pid];
  check('ИРД request saved (request + ИРД row)', (pr.requests || []).some(r => /ТУ на водоснабжение/.test(r.title)) && (pr.ird || []).some(r => /ТУ на водоснабжение/.test(r.title)), JSON.stringify({ req: pr.requests, ird: pr.ird }).slice(0, 300));
  const r5 = await js(() => window.api.fbExport());
  check('not moved yet → clear message', !r5.ok && /версии 4.0 этого нет/.test(r5.message));
  // Files through the shared module (src/core/files.js) and the report code of the Electron version.
  {
  const docs = 'C:\\Users\\gip\\Documents';
  nextPath = docs + '\\Отчёт.xlsx';
  const rx = await js(() => window.api.exportReport('xlsx', { type: 'all' }));
  const x = fsMem[nextPath];
  check('report: Excel written (a real .xlsx)', rx.ok && x && x[0] === 0x50 && x[1] === 0x4b && x.length > 3000 && dialogs.at(-1).filters[0].extensions[0] === 'xlsx', JSON.stringify(rx));
  const { readXlsx } = require(require('path').resolve('src/import/read.js'));
  const sheets = readXlsx(x);
  check('report: Excel readable, cards inside', sheets.some(sh => sh.rows.length > 5), sheets.map(sh => sh.name + ':' + sh.rows.length).join());
  nextPath = docs + '\\Отчёт';
  const rd = await js(() => window.api.exportReport('docx', { type: 'all' }));
  check('report: Word written, extension added', rd.ok && fsMem[docs + '\\Отчёт.docx']?.[0] === 0x50, JSON.stringify(rd));
  await js(() => window.api.openLastReport()); await wait(100);
  check('«Открыть» opens the saved file', sysCalls.includes('open:' + docs + '\\Отчёт.docx'));
  const cpid = await js(() => [...window.AppBridge.state.projects.keys()][0]);
  nextPath = docs + '\\Статус.html';
  const rc = await js(id => window.api.customerPage(id, { format: 'html' }), cpid);
  const page = fsMem[nextPath]?.toString('utf8') || '';
  check('customer page: HTML with logo and font inside', rc.ok && /<svg/.test(page) && /@font-face/.test(page) && page.length > 50000, JSON.stringify(rc) + ' ' + page.length);
  const n0 = dialogs.length;
  const rp = await js(id => window.api.customerPage(id, { format: 'pdf' }), cpid);
  check('customer page: PDF → the browser print dialog, no save dialog', rp.ok && rp.viaBrowser && sysCalls.includes('print') && dialogs.length === n0, JSON.stringify(rp));
  nextPath = docs + '\\копия.json';
  const rb = await js(() => window.api.backupSave());
  const backup = JSON.parse(fsMem[nextPath].toString('utf8'));
  check('backup saved', rb.ok && backup.format === 'glavspec-backup' && Object.keys(backup.data.tasks).length > 5);
  const before = Object.keys(disk.data.tasks).length;
  await js(() => window.api.write([{ type: 'set', col: 'tasks', id: 'tmp-x', data: { projectId: [...window.AppBridge.state.projects.keys()][0], sections: ['ЭОМ'], title: 'после копии' } }], {})); await wait(300);
  const rr = await js(() => window.api.backupRestore()); await wait(400);
  check('restore: asks, keeps the current data, replaces, saves', rr.ok && dialogs.some(d => d.cmd === 'dialog_confirm' && /Заменить текущие данные/.test(d.message)) && !disk.data.tasks['tmp-x'] && Object.keys(disk.data.tasks).length === before
    && Object.keys(fsMem).some(k => /before-restore-/.test(k)), JSON.stringify(rr));
  check('restore shown in the window', !(await js(() => window.AppBridge.state.tasks.has('tmp-x'))));
  fsMem[docs + '\\Таблица.csv'] = Buffer.from('\ufeffОбъект;Разделы;Подрядчик\r\nЖК «Восток»;ЭОМ;ООО Свет\r\n', 'utf8');
  nextPath = docs + '\\Таблица.csv';
  const ri = await js(() => window.api.importPick());
  check('import: table read', ri.ok && ri.sheets[0].rows[1][0] === 'ЖК «Восток»', JSON.stringify(ri).slice(0, 200));
  nextPath = 'D:\\Копии';
  fsMem['D:\\Копии\\.keep'] = Buffer.from('');
  const ra = await js(() => window.api.autoBackupSet(false));
  check('automatic copy: folder chosen, first copy written', ra.ok && Object.keys(fsMem).some(k => /^D:\\Копии\\Пульт — автокопия \d{4}-\d\d-\d\d\.json$/.test(k)) && disk.settings.autoBackupDir === 'D:\\Копии', JSON.stringify(ra));
  nextPath = null;
  const rn = await js(() => window.api.exportReport('xlsx', { type: 'all' }));
  check('cancel in the dialog → nothing written', rn.canceled === true);
  }

  // The customer cabinet: built-in server, publish with a file for approval, the customer's verdict back.
  {
    const docs = 'C:\\Users\\gip\\Documents';
    const st = await js(() => window.api.cabinetLocalStart());
    check('cabinet: built-in server started, key kept encrypted', st.ok && /^dpapi:/.test(disk.settings.cabinetKey || '') && disk.settings.cabinetLocal === true, JSON.stringify(st));
    const port = st.port, base = `http://127.0.0.1:${port}`;
    await js(p => window.api.cabinetConfigure({ url: `http://127.0.0.1:${p}` }), port);
    const pid2 = await js(() => [...window.AppBridge.state.projects.keys()][0]);
    fsMem[docs + '\\План.pdf'] = Buffer.from('%PDF-план');
    nextPath = docs + '\\План.pdf';
    const att = await js(id => window.api.attachAdd(id), pid2);
    check('file attached from disk into the data folder', att.ok && Object.keys(fsMem).some(k => k.endsWith('\\attachments\\' + pid2 + '\\' + att.file.id)), JSON.stringify(att));
    await js(([id, f]) => { const p = window.AppBridge.state.projects.get(id); return window.api.write([{ type: 'update', col: 'projects', id, data: { requests: [...(p.requests || []), { id: 'rq-tauri', title: 'Согласовать план', due: '', why: '', done: false, irdId: '', files: [f] }] } }], {}); }, [pid2, att.file]); await wait(300);
    const pub = await js(id => window.api.cabinetPublish(id), pid2);
    check('published with the file uploaded', pub.ok && fs.existsSync(require('path').join(cabDir, 'files', pid2, att.file.id)), JSON.stringify(pub));
    const cust = await js(id => window.api.cabinetCustomerCreate({ name: 'Иван', login: 'ivan', projectIds: [id] }), pid2);
    let cookie = '';
    const web = async (method, p, form) => { const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return { status: r.status, text: await r.text() }; };
    await web('POST', '/login', { login: 'ivan', password: cust.password });
    const page = await web('GET', '/p/' + pid2);
    const dl = await web('GET', `/p/${pid2}/f/${att.file.id}`);
    check('customer downloads the file', dl.status === 200 && dl.text === '%PDF-план');
    await web('POST', '/c/answer', { csrf: page.text.match(/name="csrf" value="([^"]+)"/)[1], project: pid2, request: 'rq-tauri', decision: 'approve' });
    const sy = await js(() => window.api.cabinetSync()); await wait(300);
    const v = await js(() => window.api.cabinetGet());
    check('verdict back in the window', sy.ok && v.messages.some(m => m.decision === 'approve' && m.requestTitle === 'Согласовать план'), JSON.stringify(sy));
    check('cabinet state kept in cabinet.json', Object.keys(fsMem).some(k => k.endsWith('\\cabinet.json')));
  }

  // Separate windows (4.0): bookmarks for open projects, a project and a chat in their own windows.
  {
    const pids = Object.keys(disk.data.projects).filter(id => !disk.data.projects[id].deletedAt);
    await js(() => window.api.switchUser('u-gip')); await wait(300);
    for (const id of pids.slice(0, 2)) { await js(i => { const b = document.createElement('button'); b.dataset.act = 'project-page'; b.dataset.id = i; document.body.append(b); b.click(); b.remove(); }, id); await wait(150); }
    const tabs = await js(() => [...document.querySelectorAll('.doc-tabs .dtab[data-doc]')].map(t => t.dataset.docId));
    check('bookmarks: opened projects stay as tabs', tabs.length === 2 && tabs[0] === pids[0] && tabs[1] === pids[1], JSON.stringify(tabs));
    await p.click(`.dtab[data-doc-id="${pids[0]}"] .dt-open`); await wait(150);
    check('bookmarks: a tab switches the project', await js(() => window.AppBridge.state.openProjectId) === pids[0] && await js(() => !!document.querySelector('.dtab.on[data-doc-id] .dt-open')));
    await p.click(`.dtab[data-doc-id="${pids[1]}"] [data-act="dtab-close"]`); await wait(150);
    check('bookmarks: × closes a tab', (await js(() => document.querySelectorAll('.doc-tabs .dtab[data-doc]').length)) === 1);
    await p.click('.pt-top [data-act="win-detach"]'); await wait(300);
    const o = opened.at(-1);
    check('⧉ opens the project in its own window', o && /^sat-project-/.test(o.label) && o.opts.url === `index.html?w=${encodeURIComponent('project:' + pids[0])}` && o.opts.transparent && o.opts.decorations === false && o.opts.dragDropEnabled === false, JSON.stringify(o));
    check('…and it leaves the main window', await js(() => window.AppBridge.state.openProjectId) === null && (await js(() => document.querySelectorAll('.doc-tabs .dtab[data-doc]').length)) === 0);
    // The separate window: same interface over the main window's data.
    const sp = await ctx.newPage();
    const serr = []; sp.on('pageerror', e => serr.push(e.message)); sp.on('console', m => { if (m.type() === 'error') serr.push(m.text()); });
    await sp.goto('http://127.0.0.1:8766/' + o.opts.url); await wait(1200);
    const sjs = (f, a) => sp.evaluate(f, a);
    const pname = disk.data.projects[pids[0]].name;
    check('project window shows only its project', await sjs(() => document.body.classList.contains('solo-project')) && (await sjs(() => document.querySelector('.pt-top h2')?.textContent)) === pname
      && await sjs(() => getComputedStyle(document.getElementById('nav')).display === 'none') && !(await sjs(() => document.querySelector('.msg-fab'))), (await sjs(() => document.querySelector('#app')?.innerText.slice(0, 60))).replace(/\s+/g, ' '));
    check('project window: title, «в главное окно», no ⧉', (await sjs(() => document.getElementById('app-title').textContent)) === pname && await sjs(() => !!document.querySelector('[data-act="win-dock"]') && !document.querySelector('[data-act="win-detach"]')));
    const t1 = Object.keys(disk.data.tasks).find(id => disk.data.tasks[id].projectId === pids[0] && !disk.data.tasks[id].deletedAt);
    const before = disk.saves;
    const sw = await sjs(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { readiness: 42 } }], { action: 'Готовность' }), t1);
    await wait(400);
    check('a change in the project window is saved by the main one', sw.ok && disk.data.tasks[t1].readiness === 42 && disk.saves > before, JSON.stringify(sw));
    check('…and both windows show it', await js(id => window.AppBridge.state.tasks.get(id)?.readiness, t1) === 42 && await sjs(id => window.AppBridge.state.tasks.get(id)?.readiness, t1) === 42);
    await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { readiness: 43 } }], {}), t1); await wait(400);
    check('a change in the main window reaches the project window', await sjs(id => window.AppBridge.state.tasks.get(id)?.readiness, t1) === 43);
    await js(() => window.api.setTheme('graphite')); await wait(400);
    check('theme follows into the separate window', (await sjs(() => document.documentElement.dataset.theme)) === 'graphite');
    await js(() => window.api.setTheme('tandem')); await wait(300);
    const deny = await sjs(() => window.api.windowOpen);
    check('a separate window does not open others', deny === undefined);
    await sp.click('[data-act="win-dock"]'); await wait(400);
    check('«в главное окно»: the window closes', closed.length === 1);
    check('…as a tab, shown', await js(() => window.AppBridge.state.openProjectId) === pids[0] && (await js(() => document.querySelectorAll('.doc-tabs .dtab[data-doc]').length)) === 1);
    check('no errors in the project window', serr.length === 0, serr.join(' | '));
    await sp.screenshot({ path: require('os').tmpdir() + '/tauri-ui-project-window.png' }).catch(() => {});
    await sp.close();
    // 4.63: «Связи проекта» in its own window — the editor is the page; what is typed there the main window saves.
    await js(id => { window.AppBridge.state.ganttFilter = { project: id, mark: '' }; const b = document.createElement('button'); b.dataset.act = 'g-links'; document.body.append(b); b.click(); b.remove(); }, pids[0]); await wait(300);
    check('4.63: «Связи проекта» is resizable and has ⤢ and ⧉', await js(() => getComputedStyle(document.querySelector('.links-modal')).resize === 'both' && !!document.querySelector('.links-modal [data-pl="max"]') && !!document.querySelector('.links-modal [data-pl="detach"]')));
    await p.click('.links-modal [data-pl="detach"]'); await wait(300);
    const lo = opened.at(-1);
    check('4.63: ⧉ opens «Связи проекта» in its own window', lo && /^sat-links-/.test(lo.label) && lo.opts.url === `index.html?w=${encodeURIComponent('links:' + pids[0])}`, JSON.stringify(lo && { label: lo.label, url: lo.opts.url }));
    check('4.63: …and the window inside the main one closes', !(await js(() => !!document.querySelector('.links-modal'))));
    const lp = await ctx.newPage();
    const lerr = []; lp.on('pageerror', e => lerr.push(e.message)); lp.on('console', m => { if (m.type() === 'error') lerr.push(m.text()); });
    await lp.goto('http://127.0.0.1:8766/' + lo.opts.url); await wait(1200);
    const ljs = (f, a) => lp.evaluate(f, a);
    check('4.63: the links window shows the editor as its page', await ljs(() => document.body.classList.contains('solo-links') && !!document.querySelector('.links-page #pl-table .pl-pred') && !document.querySelector('.modal-back')));
    const rows = await ljs(() => [...document.querySelectorAll('#pl-table tr[data-row]')].map(r => r.dataset.row));
    check('4.63: sections only, no assignment rows', rows.length > 1 && rows.every(id => disk.data.tasks[id] && disk.data.tasks[id].kind !== 'assign'), JSON.stringify(rows));
    await lp.evaluate(id => { const i = document.querySelector(`#pl-table input[data-pred="${id}"]`); i.value = '1'; i.dispatchEvent(new Event('change', { bubbles: true })); }, rows[1]); await wait(300);
    await lp.click('[data-pl="ok"]'); await wait(700);
    check('4.63: a predecessor typed in the links window is saved by the main one', (disk.data.tasks[rows[1]].dependsOn || []).includes(rows[0]), JSON.stringify(disk.data.tasks[rows[1]].dependsOn));
    check('4.63: …the window stays open and reads it back', await ljs(id => document.querySelector(`#pl-table input[data-pred="${id}"]`)?.value, rows[1]) === '1');
    await lp.setViewportSize({ width: 1240, height: 820 }); await wait(200);
    await lp.screenshot({ path: require('os').tmpdir() + '/tauri-ui-links-window.png' }).catch(() => {});
    const closed0 = closed.length;
    await lp.click('[data-pl="dock"]'); await wait(500);
    check('4.63: «В главное окно» closes it and opens the links in the main window', closed.length === closed0 + 1 && await js(() => !!document.querySelector('.links-modal')));
    await js(() => document.querySelector('.links-modal [data-pl="cancel"]')?.click()); await wait(200);
    check('4.63: no errors in the links window', lerr.length === 0, lerr.join(' | '));
    await lp.close();
    // A chat in its own window.
    const chatId = Object.keys(disk.data.chats).find(id => { const c = disk.data.chats[id]; return c.kind === 'project' ? pids.includes(c.projectId) && !disk.data.projects[c.projectId].archived : (c.members || []).includes('u-gip'); });
    const cp = await ctx.newPage();
    const cerr = []; cp.on('pageerror', e => cerr.push(e.message)); cp.on('console', m => { if (m.type() === 'error') cerr.push(m.text()); });
    await cp.goto('http://127.0.0.1:8766/index.html?w=' + encodeURIComponent('chat:' + chatId)); await wait(1200);
    const cjs = (f, a) => cp.evaluate(f, a);
    check('chat window shows only its chat', await cjs(() => !!document.querySelector('.msg-panel.solo #msg-text') && !document.querySelector('.mp-head') && getComputedStyle(document.querySelector('.body')).visibility === 'hidden'));
    await cp.fill('#msg-text', 'Из отдельного окна'); await cp.click('[data-act="mc-send"]'); await wait(500);
    check('message sent from the chat window', disk.data.chats[chatId].messages.at(-1)?.text === 'Из отдельного окна' && (await cjs(() => document.getElementById('msg-text').value)) === '');
    check('…shown in the main window', await js(id => window.AppBridge.state.chats.get(id)?.messages.at(-1)?.text, chatId) === 'Из отдельного окна');
    const n = opened.length;
    check('no errors in the chat window', cerr.length === 0, cerr.join(' | '));
    await cp.setViewportSize({ width: 480, height: 680 }); await wait(200);
    await cp.screenshot({ path: require('os').tmpdir() + '/tauri-ui-chat-window.png' });
    await cp.close();
    // From the messenger: ⧉ in a chat's head.
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'msg-open'; document.body.append(b); b.click(); b.remove(); }, chatId); await wait(200);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, chatId); await wait(200);
    await p.click('.mc-head [data-act="win-detach"]'); await wait(300);
    check('⧉ in a chat opens it in its own window', opened.length === n + 1 && opened.at(-1).opts.url.includes(encodeURIComponent('chat:' + chatId)) && /^sat-chat-/.test(opened.at(-1).label), JSON.stringify(opened.at(-1)));
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'msg-close'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
  }
  // 4.1.1: the «Сегодня» panel from a tray click (34/35), files dropped on a card (39).
  {
    const n0 = opened.length;
    await js(() => window.__TAURI__.event.emit('tray:click', { x: 1800, y: 1050 })); await wait(400);
    const o = opened.at(-1);
    check('4.1.1: a tray click opens the «Сегодня» panel (on top, no taskbar button)', opened.length === n0 + 1 && /^sat-tray-/.test(o.label) && o.opts.url === 'index.html?w=' + encodeURIComponent('tray:today') && o.opts.alwaysOnTop === true && o.opts.skipTaskbar === true && o.opts.decorations === false, JSON.stringify(o?.opts));
    const tp = await ctx.newPage();
    const terr = []; tp.on('pageerror', e => terr.push(e.message)); tp.on('console', m => { if (m.type() === 'error') terr.push(m.text()); });
    await tp.setViewportSize({ width: 380, height: 520 });
    await tp.goto('http://127.0.0.1:8766/' + o.opts.url); await wait(1200);
    check('4.1.1: the panel shows «Сегодня» and «Открыть Пульт»', await tp.evaluate(() => !!document.querySelector('.tp .tp-h') && !!document.querySelector('[data-act="tp-main"][data-v="open"]')), await tp.evaluate(() => document.body.innerText.slice(0, 200)));
    check('4.1.1: no errors in the panel', terr.length === 0, terr.join(' | '));
    await tp.screenshot({ path: require('os').tmpdir() + '/tauri-ui-tray-panel.png' }).catch(() => {});
    await tp.close();
    // 4.26.1: the panel's first requests are lost (the main window was busy) — it still loads, not «Загружаем данные…» forever.
    lostCalls = 2;
    const tp2 = await ctx.newPage(); await tp2.setViewportSize({ width: 380, height: 520 });
    await tp2.goto('http://127.0.0.1:8766/' + o.opts.url); await wait(1500);
    check('4.26.1: the tray panel loads even when its first requests are lost', await tp2.evaluate(() => !!document.querySelector('.tp .tp-h') && !/Загружаем данные/.test(document.body.innerText)), await tp2.evaluate(() => document.body.innerText.slice(0, 120)));
    lostCalls = 0; await tp2.close();
    check('4.1.1: taskbar number is set without errors', typeof (await js(() => typeof window.api.setBadge)) === 'string' && (await js(() => window.api.setBadge(3).then(r => typeof r))) === 'boolean');
    // A file from Explorer dropped on a Kanban card.
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'kanban'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
    const kid = await js(() => document.querySelector('[data-kb-id]')?.dataset.kbId);
    await js(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([37, 80, 68, 70, 45, 49])], 'ТУ на водоснабжение.pdf', { type: 'application/pdf' }));
      const card = document.querySelector('[data-kb-id]');
      card.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      card.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    await wait(800);
    const tf = disk.data.tasks[kid]?.files || [];
    check('4.1.1: a dropped file is kept with the card and in the data folder', tf.length === 1 && tf[0].name === 'ТУ на водоснабжение.pdf' && tf[0].size === 6 && Object.keys(fsMem).some(k => k.endsWith('\\' + tf[0].id)), JSON.stringify(tf));
    // 4.28: a picture gets a thumbnail; pictures and PDF open in the window's viewer, ← → between them.
    await js(id => {
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      const dt = new DataTransfer(); dt.items.add(new File([png], 'Фото щита.png', { type: 'image/png' }));
      const card = document.querySelector(`[data-kb-id="${id}"]`);
      card.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      card.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, kid);
    await wait(800);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'open-task'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, kid); await wait(700);
    const thumb = await js(() => document.querySelector('#tf-box img.fthumb')?.src || '');
    check('4.28: a picture in the card has a thumbnail', thumb.startsWith('blob:'), thumb);
    const opens0 = sysCalls.filter(x => x.startsWith('open:')).length;
    await js(() => [...document.querySelectorAll('#tf-box [data-act="tf-open"].linkbtn')].find(b => /\.pdf$/.test(b.textContent)).click()); await wait(700);
    const fv = await js(() => ({ on: !!document.querySelector('.modal.fv'), name: document.querySelector('.fv-name')?.textContent, meta: document.querySelector('.fv-meta')?.textContent, pdf: document.querySelector('.fv-pdf')?.src || '', msg: document.querySelector('.fv-wait')?.textContent || '' }));
    check('4.28: a PDF opens in the viewer, not in another program', fv.on && fv.name === 'ТУ на водоснабжение.pdf' && /1 из 2/.test(fv.meta) && (fv.pdf.startsWith('blob:') || /не показывается/.test(fv.msg)) && sysCalls.filter(x => x.startsWith('open:')).length === opens0, JSON.stringify(fv));
    await p.keyboard.press('ArrowRight'); await wait(500);
    check('4.28: → shows the picture', await js(() => document.querySelector('.fv-name')?.textContent === 'Фото щита.png' && (document.querySelector('.fv-img')?.src || '').startsWith('blob:')));
    await js(() => document.querySelector('[data-fv="ext"]').click()); await wait(400);
    check('4.28: «Открыть в программе» from the viewer', sysCalls.filter(x => x.startsWith('open:')).length === opens0 + 1, sysCalls.slice(-2).join(' | '));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-viewer.png' }).catch(() => {});
    await p.keyboard.press('Escape'); await wait(200);
    check('4.28: Esc closes the viewer', await js(() => !document.querySelector('.modal.fv')));
    // 4.28: files of «Сбор ИРД» are found too (before, only requests and cards were looked up — «Файл не найден»).
    const irdR = await js(async id => { const t = window.AppBridge.state.tasks.get(id), f = t.files.at(-1);
      await window.api.write([{ type: 'update', col: 'projects', id: t.projectId, data: { irdFiles: [{ ...f, folder: 'other' }] } }], {});
      const r = await window.api.attachRead(t.projectId, f.id); return { ok: r.ok, name: r.name, msg: r.message }; }, kid);
    check('4.28: a source-data file is found for the preview', irdR.ok && irdR.name === 'Фото щита.png', JSON.stringify(irdR));
    await p.keyboard.press('Escape'); await wait(200);
  }
  // 4.1.1 (60): source data — a file dropped on a folder of the project page, ГПЗУ validity from the date of issue.
  {
    const pid = Object.keys(disk.data.projects).find(id => !disk.data.projects[id].archived && !disk.data.projects[id].deletedAt);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'goto-project'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, pid); await wait(500);
    await js(() => [...document.querySelectorAll('[data-act="ird-folder"]')].find(b => b.dataset.v === 'gpzu')?.click()); await wait(300);
    await js(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([37, 80, 68, 70])], 'ГПЗУ RU27303000-0042.pdf', { type: 'application/pdf' }));
      document.querySelector('.ird').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }); await wait(800);
    const f = (disk.data.projects[pid].irdFiles || [])[0];
    check('4.1.1: a file dropped on «ГПЗУ» is kept in that folder', f && f.folder === 'gpzu' && f.name.startsWith('ГПЗУ'), JSON.stringify(f));
    if (f) {
      await js(fid => { const i = document.querySelector('[data-ird="issued"][data-fid="' + fid + '"]'); i.value = '2026-02-10'; i.dispatchEvent(new Event('change', { bubbles: true })); }, f.id); await wait(600);
      const g = disk.data.projects[pid].irdFiles[0];
      check('4.1.1: ГПЗУ valid 3 years from the date of issue', g.issued === '2026-02-10' && g.until === '2029-02-09', JSON.stringify(g));
    }
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-ird.png', fullPage: false }).catch(() => {});
  }
  // 4.3: no silent click in dialogs (45), undo instead of «are you sure?» (46), card drafts (47).
  {
    const actClick = (act, extra = {}) => js(([a, x]) => { const b = document.createElement('button'); b.dataset.act = a; Object.assign(b.dataset, x); document.body.append(b); b.click(); b.remove(); }, [act, extra]);
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'tasks'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
    const tid = await js(() => document.querySelector('#app [data-act="open-task"][data-id]')?.dataset.id);
    // 47: an edit kept after «Выйти без сохранения» is offered when the card is opened again.
    await actClick('open-task', { id: tid }); await wait(400);
    await js(() => { const i = document.querySelector('#dform [name="finish"]'); i.value = '2027-03-15'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(700);
    check('4.3: a card edit is kept as a draft', await js(id => !!JSON.parse(localStorage.getItem('glavspec.taskDrafts') || '{}')[id], tid));
    await js(() => document.querySelector('#dform [data-act="discard"]').click()); await wait(300);
    await actClick('open-task', { id: tid }); await wait(400);
    check('4.3: reopened card offers «Восстановить несохранённое?»', await js(() => { const b = document.querySelector('[data-act="draft-restore"]'); return !!b && b.offsetParent !== null && /Плановый финиш/.test(document.querySelector('.draft-offer').textContent); }), await js(() => document.querySelector('#confirm-slot')?.textContent.slice(0, 160)));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-draft.png' }).catch(() => {});
    await js(() => document.querySelector('[data-act="draft-restore"]').click()); await wait(300);
    check('4.3: «Восстановить» puts the edit back', await js(() => document.querySelector('#dform [name="finish"]').value) === '2027-03-15' && await js(() => !document.querySelector('#shift-box').hidden));
    await js(() => document.querySelector('#dform [data-act="discard"]').click()); await wait(300);
    await actClick('open-task', { id: tid }); await wait(400);
    await js(() => document.querySelector('[data-act="draft-drop"]').click()); await wait(200);
    check('4.3: «Удалить черновик» forgets it', await js(id => !JSON.parse(localStorage.getItem('glavspec.taskDrafts') || '{}')[id], tid) && await js(() => !document.querySelector('[data-act="draft-restore"]')));
    // 46: «В корзину» acts at once and offers «Отменить» for 10 s; «Отменить» brings the card back.
    await js(() => document.querySelector('#dform [data-act="ask-delete"]').click()); await wait(600);
    check('4.3: card goes to the trash without a confirmation', !!disk.data.tasks[tid].deletedAt && await js(() => !document.querySelector('#dform')));
    const tst = await js(() => { const t = document.querySelector('#toast'); return { shown: !t.hidden, text: t.textContent, bar: !!t.querySelector('.toast-left'), dur: t.querySelector('.toast-left')?.style.animationDuration }; });
    check('4.3: undo plate with a 10 s bar', tst.shown && /Отменить/.test(tst.text) && tst.bar && tst.dur === '10000ms', JSON.stringify(tst));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-undo.png' }).catch(() => {});
    await js(() => document.querySelector('#toast button').click()); await wait(600);
    check('4.3: «Отменить» restores the card', !disk.data.tasks[tid].deletedAt, JSON.stringify(disk.data.tasks[tid].deletedAt));
    // 52: Ctrl+K with an empty query lists what was opened recently, the card just opened first.
    await js(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }))); await wait(200);
    const pal = await js(() => ({ h: document.querySelector('.pal-h')?.textContent, first: document.querySelector('.pal-item .pal-kind')?.textContent, n: document.querySelectorAll('.pal-item').length }));
    check('4.3: Ctrl+K shows «Недавние», the last opened card first', pal.h === 'Недавние' && pal.first === 'карточка' && pal.n >= 1, JSON.stringify(pal));
    await js(() => document.querySelector('#pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    // 54: an empty list after filtering offers «Сбросить фильтры».
    await js(() => { const q = document.querySelector('#f-q'); q.value = 'zzzz-нет-такого'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(500);
    check('4.3: empty filtered list offers «Сбросить фильтры»', await js(() => !!document.querySelector('.empty-row [data-act="preset-reset"]')));
    await js(() => document.querySelector('.empty-row [data-act="preset-reset"]').click()); await wait(300);
    check('4.3: «Сбросить фильтры» brings the cards back', await js(() => document.querySelectorAll('#app tr.row[data-act="open-task"]').length > 0));
    // 50: a new card for a ПД section takes the dates of «Стадия П» and suggests an executor.
    {
      const pid = Object.keys(disk.data.projects).find(id => { const x = disk.data.projects[id]; return !x.deletedAt && !x.archived; });
      if (pid) {
        // The stage lies in the future (a stage already begun starts the card today): dates from today, not fixed ones.
        const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
        const pStart = day(30), pFinish = day(120);
        await js(([id, s, f]) => window.api.write([{ type: 'update', col: 'projects', id, data: { composition: window.Composition.fromBase('nonprod'), phases: [{ key: 'p', start: s, finish: f, done: '' }] } }], { action: 'Сроки' }), [pid, pStart, pFinish]); await wait(400);
        await actClick('new-task', { project: pid }); await wait(400);
        const ok = await js(() => { const d = document.querySelector('#t-doc'); const o = d && [...d.options].find(x => x.value.startsWith('pd:') && !x.disabled); if (!o) return false; d.value = o.value; d.dispatchEvent(new Event('change', { bubbles: true })); return true; }); await wait(300);
        const sm = await js(() => ({ start: document.querySelector('#t-start').value, finish: document.querySelector('#t-finish').value, hint: document.querySelector('#smart-hint')?.textContent || '', exec: !!document.querySelector('[data-act="smart-exec"]') }));
        check('4.3: new ПД card takes «Стадия П» dates', ok && sm.start === pStart && sm.finish === pFinish && /Стадия П/.test(sm.hint), JSON.stringify(sm));
        if (sm.exec) { await js(() => document.querySelector('[data-act="smart-exec"]').click()); await wait(200); }
        check('4.3: suggested executor is set with one click', !sm.exec || await js(() => !!document.querySelector('#dform input[name="execRef"]').value), JSON.stringify(sm));
        await js(() => document.querySelector('#dform [data-act="discard"]').click()); await wait(200);
        // A stage already over: the dates stay as they were, the card can be saved.
        await js(id => window.api.write([{ type: 'update', col: 'projects', id, data: { phases: [{ key: 'p', start: '2025-01-10', finish: '2025-03-01', done: '' }] } }], { action: 'Сроки' }), pid); await wait(400);
        await actClick('new-task', { project: pid }); await wait(400);
        await js(() => { const d = document.querySelector('#t-doc'); const o = [...d.options].find(x => x.value.startsWith('pd:') && !x.disabled); d.value = o.value; d.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(300);
        const past = await js(() => ({ start: document.querySelector('#t-start').value, finish: document.querySelector('#t-finish').value }));
        check('4.3: a stage already over does not give a finish before the start', !past.finish || past.finish >= past.start, JSON.stringify(past));
        await js(() => document.querySelector('#dform [data-act="discard"]').click()); await wait(200);
      } else check('4.3: demo project with composition for smart defaults', false);
    }
    // 55: while a focus runs, notifications are held and handed back at its end.
    {
      const before = sysCalls.filter(c => c.startsWith('notify:')).length;
      await js(() => window.api.setQuiet(true));
      await js(() => window.PultQuiet.send('проба'));
      const held = sysCalls.filter(c => c.startsWith('notify:')).length === before;
      const back = await js(() => window.api.setQuiet(false));
      check('4.3: «Не беспокоить» holds notifications and returns them', held && back.length === 1 && back[0] === 'проба', JSON.stringify(back));
      await js(() => window.PultQuiet.send('после'));
      check('4.3: after the focus notifications go out again', sysCalls.includes('notify:после'));
    }
    // 45: an empty required field in a dialog is explained, highlighted and focused.
    await js(() => { window.__askP = null; });
    await actClick('preset-save'); await wait(300);
    const has = await js(() => !!document.querySelector('.modal #m-text'));
    if (has) {
      await js(() => document.querySelector('.modal button[type="submit"]').click()); await wait(200);
      const m = await js(() => ({ err: document.querySelector('.modal #m-err')?.textContent, hidden: document.querySelector('.modal #m-err')?.hidden, bad: document.querySelector('.modal #m-text').classList.contains('field-bad'), focus: document.activeElement?.id }));
      check('4.3: empty dialog field — message, highlight, cursor', m.err && !m.hidden && m.bad && m.focus === 'm-text', JSON.stringify(m));
      await js(() => document.querySelector('.modal [data-m="cancel"]').click());
    } else check('4.3: save-preset dialog opens', false);
  }
  // 4.4: Windows — Mica (32), Snap Layouts (33), a side of the screen (37), notification buttons (36), Ctrl+Alt+N (41), Alt hints (40).
  {
    const actClick = (act, extra = {}) => js(([a, x]) => { const b = document.createElement('button'); b.dataset.act = a; Object.assign(b.dataset, x); document.body.append(b); b.click(); b.remove(); }, [act, extra]);
    // 4.58.1: «Фон окна» is in «Настройки» → «Внешний вид» (the «Окно» menu is short now)
    const openLook = () => js(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'view'; document.body.append(b); b.click(); b.remove(); });
    await openLook(); await wait(300);
    const vm = await js(() => [...document.querySelectorAll('.settings-modal [data-act="set-backdrop"]')].map(b => b.textContent));
    check('4.4: «Фон окна» offers Mica and acrylic on Windows 11', vm.join() === 'Своя прозрачность,Mica,Акрил', vm.join());
    await js(() => document.querySelector('.settings-modal [data-act="set-backdrop"][data-v="mica"]').click()); await wait(400);
    await js(() => document.querySelector('.settings-modal [data-m="close"]')?.click()); await wait(200);
    const m1 = await js(() => ({ attr: document.documentElement.dataset.backdrop, slider: document.querySelector('#alpha').disabled, calls: window.__win.calls.filter(c => c.startsWith('fx:')) }));
    check('4.4: Mica is applied, the translucency slider steps aside', m1.attr === 'mica' && m1.slider && m1.calls.at(-1) === 'fx:mica' && disk.settings.backdrop === 'mica', JSON.stringify(m1));
    // 4.12: Kanban under Mica — a card without an executor has only a black-and-yellow frame, its inside is a plain card.
    const tabWas = await js(() => window.AppBridge.state.tab);
    await js(() => { document.querySelector('#view-menu')?.setAttribute('hidden', ''); const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'kanban'; document.body.append(b); b.click(); b.remove(); }); await wait(600);
    const ne = await js(() => { const c = document.querySelector('.kb-card.noexec'); if (!c) return null; const st = getComputedStyle(c), be = getComputedStyle(c, '::before'); return { bg: st.backgroundImage, ring: be.backgroundImage.includes('repeating-linear-gradient'), mask: (be.maskComposite || be.webkitMaskComposite || '') }; });
    check('4.12: Kanban under Mica — no stripes inside a card without an executor, only the frame', !!ne && ne.bg === 'none' && ne.ring, JSON.stringify(ne));
    await js(() => document.querySelector('.kb-card.noexec')?.scrollIntoView({ block: 'center' })); await wait(200);
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-kanban-mica.png' }).catch(() => {});
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, tabWas); await wait(500);
    await openLook(); await wait(300);
    await js(() => document.querySelector('.settings-modal [data-act="set-backdrop"][data-v="none"]').click()); await wait(400);
    await js(() => document.querySelector('.settings-modal [data-m="close"]')?.click()); await wait(200);
    check('4.4: back to the own translucency', await js(() => document.documentElement.dataset.backdrop === 'none' && window.__win.calls.at(-1) === 'fx:none' && !document.querySelector('#alpha').disabled));
    // 33: resting on «развернуть»
    await p.hover('#btn-max'); await wait(900);
    check('4.4: hovering «развернуть» asks Windows for the Snap Layouts', sysCalls.includes('snap'));
    await p.mouse.move(400, 400);
    // 4.18: no side of the screen any more; a setting left from before is cleared at the start.
    check('4.18: no «Край экрана» in the window menu, no setDock', !(await js(() => !!document.querySelector('[data-act="set-dock"], [data-act="set-dock-auto"]'))) && !(await js(() => window.api.setDock !== window.api.noSuchCall42)));
    // 4.10 (69): the icon picker
    await js(() => window.api.setAppIcon(6)); await wait(200);
    check('4.10: icon №6 — the window and tray get it, the choice is kept', sysCalls.includes('icon:6') && disk.settings.appIcon === 6, sysCalls.filter(c => c.startsWith('icon')).join());
    check('4.10: an unknown icon is refused', (await js(() => window.api.setAppIcon(2))) === false);
    await js(() => window.api.setAppIcon(1)); await wait(200);
    // 4.12: the menu — items can be hidden; «Сообщения» in the menu opens the messenger over the whole window; «О программе».
    await js(() => { document.querySelector('.modal-back')?.remove(); const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'tabs'; document.body.append(b); b.click(); b.remove(); }); await wait(400);
    check('4.12: «Меню» in the settings lists «Сообщения», ticked', await js(() => { const i = document.querySelector('.settings-modal [data-act="tab-hide"][data-id="msgs"]'); return !!i && i.checked; }));
    check('4.18: «Настройки» by categories — «Меню» chosen, other sections hidden', await js(() => !!document.querySelector('#set-nav .set-cat.on[data-v="look"]') /* 4.83: «Вид и меню» */ && document.querySelector('.set-sec[data-sec-id="health"]').hidden && !document.querySelector('.set-sec[data-sec-id="tabs"]').hidden));
    check('4.18: no «Офис» anywhere', !(await js(() => !!document.querySelector('[data-act="tab-hide"][data-id="office"], #tabs [data-id="office"]'))));
    await js(() => { const i = document.querySelector('.settings-modal [data-act="tab-hide"][data-id="kanban"]'); if (i.checked) i.click(); }); await wait(300); // 4.83: off the GIP's menu by default
    check('4.12: «Сообщения» is in the menu, «Канбан» is not, the floating button stays', await js(() => !!document.querySelector('#tabs [data-act="msg-full"]') && !document.querySelector('#tabs [data-id="kanban"]') && !!document.querySelector('.msg-fab')));
    await js(() => document.querySelector('.settings-modal [data-act="nav-pos"][data-v="left"]').click()); await wait(300);
    check('4.18: «Где меню» in «Настройки → Меню» moves it', await js(() => document.getElementById('shell').classList.contains('nav-left')));
    await js(() => document.querySelector('.settings-modal [data-act="nav-pos"][data-v="top"]').click()); await wait(300);
    await js(() => document.querySelector('.settings-modal [data-act="about"]').click()); await wait(400);
    check('4.12: «О программе» shows the version (a category of the settings)', await js(() => /4\.\d+\.\d+/.test(document.querySelector('.set-sec[data-sec-id="about"]:not([hidden])')?.textContent || '')), await js(() => (document.querySelector('.set-sec[data-sec-id="about"]')?.textContent || '').replace(/\s+/g, ' ').slice(0, 160)));
    await js(() => { document.querySelector('.about-modal')?.remove(); document.querySelector('.settings-modal')?.remove(); });
    await js(() => document.querySelector('#tabs [data-act="msg-full"]').click()); await wait(500);
    const box = () => js(() => { const r = document.querySelector('.msg-panel.full')?.getBoundingClientRect(); return r && { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }; });
    const mr0 = await box();
    // 4.64: it opens wider (room for the rail and «Сведения»), still at the right and not over the whole program
    check('4.35: the messages window is compact, at the right, not over the whole program, nothing dimmed', !!mr0 && mr0.w <= 1240 && mr0.w >= 560 && mr0.x > 40 && mr0.x + mr0.w > 1300 && await js(() => !document.querySelector('.mp-back')), JSON.stringify(mr0));
    // the resize check needs room around the window: a 900 px one, as before 4.64
    await js(() => { localStorage.setItem('glavspec.msgBox', JSON.stringify({ x: 1400 - 900 - 24, y: 60, w: 900, h: 640 })); for (let i = 0; i < 2; i++) document.querySelector('#tabs [data-act="msg-full"]').click(); }); await wait(500);
    const mr = await box();
    // Resize by the bottom-left corner, move by the title, the list's width — and it stays after a re-render.
    { const c = await js(() => { const r = document.querySelector('.msg-panel.full .rs-sw').getBoundingClientRect(); return { x: r.left + 7, y: r.top + 7 }; });
      await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x - 120, c.y + 40, { steps: 5 }); await p.mouse.up(); await wait(150);
      const h = await js(() => { const r = document.querySelector('.msg-panel.full .mp-head b').getBoundingClientRect(), n = document.querySelector('.msg-panel.full .mp-head .btn').getBoundingClientRect(); return { x: (r.right + n.left) / 2, y: r.top + r.height / 2 }; });
      await p.mouse.move(h.x, h.y); await p.mouse.down(); await p.mouse.move(h.x - 60, h.y + 30, { steps: 5 }); await p.mouse.up(); await wait(150);
      for (let i = 0; i < 2; i++) { await js(() => document.querySelector('#tabs [data-act="msg-full"]').click()); await wait(400); } // closed and opened again
      const after = await box();
      check('4.35: the messages window is resized by its corner and moved by its title (remembered)', !!after && after.w === mr.w + 120 && after.x === mr.x - 180 && after.y === mr.y + 30, JSON.stringify({ mr, after }));
    }
    await js(() => document.querySelector('#msg-root .mp-head b').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))); await wait(150);
    check('4.35: double click on the title — the first size again', JSON.stringify(await box()) === JSON.stringify(mr0), JSON.stringify(await box()));
    await p.keyboard.press('Escape'); await wait(400);
    check('4.35: Esc hides the messages window', await js(() => !document.querySelector('.msg-panel') && !!document.querySelector('.msg-fab')));
    await js(() => document.querySelector('#tabs [data-act="msg-full"]').click()); await wait(500);
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-msg-full.png' }).catch(() => {});
    await js(() => document.querySelector('.msg-panel [data-act="msg-close"]').click()); await wait(400);
    check('4.12: closed — the menu item and the floating button stay', await js(() => !document.querySelector('.msg-panel') && !!document.querySelector('.msg-fab')));
    await js(() => document.querySelector('.msg-fab').click()); await wait(400);
    check('4.12.1: the floating button opens the side panel', await js(() => !!document.querySelector('.msg-panel.side') && !document.querySelector('.msg-panel.max')));
    await js(() => document.querySelector('.msg-panel [data-act="msg-close"]').click()); await wait(400);
    // Right click on the menu; moving an item with the mouse.
    await js(() => document.querySelector('#tabs [data-id="people"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 60 }))); await wait(200);
    check('4.18: right click on the menu offers where the menu stands', await js(() => document.querySelectorAll('#card-menu [data-act="nav-pos-menu"]').length === 3));
    check('4.12.1: right click on the menu offers «Убрать» and «Настроить меню…»', await js(() => !!document.querySelector('#card-menu [data-act="tab-hide-one"][data-id="people"]') && !!document.querySelector('#card-menu [data-act="settings"][data-sec="tabs"]')));
    await js(() => document.querySelector('#card-menu')?.remove());
    check('4.12.1: «Настроить меню» button on the panel', await js(() => !!document.querySelector('#nav [data-act="settings"][data-sec="tabs"]')));
    const ord0 = await js(() => [...document.querySelectorAll('#tabs .tab')].map(t => t.dataset.id));
    const tabBox = async id => p.locator(`#tabs [data-id="${id}"]`).boundingBox();
    const a0 = await tabBox(ord0[1]), b0 = await tabBox(ord0[3]);
    await p.mouse.move(a0.x + a0.width / 2, a0.y + a0.height / 2); await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(a0.x + a0.width / 2 + (b0.x + b0.width / 2 + 6 - a0.x - a0.width / 2) * i / 8, a0.y + a0.height / 2);
    const mid = await js(() => ({ moving: document.body.classList.contains('tab-moving'), shifted: [...document.querySelectorAll('#tabs .tab:not(.dragging)')].filter(t => t.style.transform).length }));
    await p.mouse.up(); await wait(400);
    const ord1 = await js(() => [...document.querySelectorAll('#tabs .tab')].map(t => t.dataset.id));
    check('4.12.1: an item moves under the mouse, the neighbours slide aside', mid.moving && mid.shifted === 2, JSON.stringify(mid));
    check('4.12.1: released — the item takes the new place, no section opened by the release', ord1.indexOf(ord0[1]) === 3 && ord1.indexOf(ord0[2]) === 1, ord1.join());
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'tabs-reset'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
    // Back as before for the later checks: «Офис» in the menu, the floating button instead of the menu item.
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'tabs'; document.body.append(b); b.click(); b.remove(); }); await wait(400);
    await js(() => document.querySelector('.settings-modal')?.remove()); await wait(200);
    check('4.83: «Как для роли» — the role\'s menu: «Карточки» in, «Канбан» a view of it', await js(() => !!document.querySelector('#tabs [data-id="tasks"]') && !document.querySelector('#tabs [data-id="kanban"]')));
    // 36: a notification with buttons when the window is not in front; «Открыть» opens the card
    const tid = await js(() => [...window.AppBridge.state.tasks.values()].find(t => !t.deletedAt)?.id);
    await js(() => { window.__win.focused = false; });
    await js(([id]) => window.api.notifyMe('ЭОМ · Корпус: ждёт вашей проверки', 'task:' + id), [tid]); await wait(200);
    check('4.4: notification with «Открыть» and «Через час»', sysCalls.some(c => c === `toast:task:${tid}:Открыть/Через час:ЭОМ · Корпус: ждёт вашей проверки`), sysCalls.filter(c => c.startsWith('toast')).join());
    await js(() => { window.__win.focused = true; });
    await js(([id]) => window.__emit('toast:action', 'open|task:' + id), [tid]); await wait(500);
    check('4.4: «Открыть» from the notification opens the card', await js(([id]) => window.AppBridge.state.drawer?.kind === 'task' && window.AppBridge.state.drawer.id === id, [tid]));
    await js(() => document.querySelector('#dform [data-act="discard"]')?.click()); await wait(200);
    // 4.12.2: a personal message and an @ mention reach Windows notifications (window not in front); «Открыть» → the chat.
    {
      const me = await js(() => window.AppBridge.state.me.id);
      const other = await js(m => [...window.AppBridge.state.users.values()].find(u => u.id !== m && u.role !== 'specialist')?.id, me);
      await js(() => { window.__win.focused = false; });
      const n0 = sysCalls.length;
      await js(o => window.api.switchUser(o), other); await wait(400);
      const dm = await js(m => window.api.chatDirect(m), me);
      const dmId = dm.id || dm.chatId || dm.chat?.id;
      await js(([id]) => window.api.chatSend(id, 'Глянь чертёж КР-3, пожалуйста'), [dmId]); await wait(200);
      const meSurname = await js(m => window.AppBridge.state.users.get(m).name.replace(/^Пример:\s*/, '').split(/\s+/)[0], me);
      const grp = await js(([m, o]) => window.api.chatCreate({ title: 'Проверка упоминаний', members: [m, o] }), [me, other]);
      await js(([id, t]) => window.api.chatSend(id, t), [grp.id, `@${meSurname} нужен ответ по сроку`]); await wait(200);
      await js(m => window.api.switchUser(m), me); await wait(800);
      const got = sysCalls.slice(n0).filter(c => c.startsWith('toast:'));
      check('4.12.2: personal and @ messages → a Windows notification with «Открыть»', got.some(c => c.startsWith('toast:msgs:') && c.includes('Глянь чертёж') && c.includes('@') && c.includes('Проверка упоминаний')), got.join(' | ') + ' ' + JSON.stringify(dm));
      await js(() => { window.__win.focused = true; });
      await js(([id]) => window.__emit('toast:action', 'open|chat:' + id), [dmId]); await wait(500);
      check('4.12.2: «Открыть» from the notification opens the chat', await js(([id]) => !!document.querySelector('.msg-panel') && (document.querySelector('.msg-panel')?.textContent || '').includes('Глянь чертёж'), [dmId]));
      await js(() => document.querySelector('.msg-panel [data-act="msg-close"]')?.click()); await wait(300);
    }
    // 41: Ctrl+Alt+N from another program
    const pr = await js(() => { const p = [...window.AppBridge.state.projects.values()].find(x => !x.archived && x.code); return p && { id: p.id, code: p.code }; });
    const hidesBefore = await js(() => window.__win.calls.filter(c => c === 'hide').length);
    await js(() => window.__emit('quick:open', { wasInFront: false })); await wait(300);
    check('4.4: Ctrl+Alt+N opens the quick line with «+ »', await js(() => document.querySelector('#pal-q')?.value === '+ ' && !!document.querySelector('.pal-quick')));
    const tasksBefore = Object.keys(disk.data.tasks).length;
    await js(([code]) => { const i = document.querySelector('#pal-q'); i.value = `+ ЭОМ #${code} !+3 проверка быстрого ввода`; i.dispatchEvent(new Event('input')); }, [pr?.code || 'нет']); await wait(200);
    const qprev = await js(() => document.querySelector('#pal-list')?.textContent || '');
    await js(() => document.querySelector('#pal-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await wait(1500);
    const made = Object.values(disk.data.tasks).find(t => /проверка быстрого ввода/.test(t.title || ''));
    const plus3 = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    check('4.4: «#шифр !+3» — the card in that project with the finish in 3 days', !!made && made.projectId === pr?.id && made.finish === plus3 && Object.keys(disk.data.tasks).length === tasksBefore + 1, JSON.stringify({ made: made && { p: made.projectId, f: made.finish }, want: [pr?.id, plus3], qprev: qprev.slice(0, 160) }));
    check('4.4: after Enter Пульт goes back to the tray', await js(() => window.__win.calls.filter(c => c === 'hide').length) === hidesBefore + 1);
    await js(() => window.__win.visible = true);
    // 40: holding Alt
    await js(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true }))); await wait(600);
    const alt = await js(() => ({ on: document.body.classList.contains('alt-hints'), first: document.querySelector('#tabs [data-alt-key]')?.dataset.altKey, k: document.querySelector('[data-act="open-search"]')?.dataset.altKey }));
    check('4.4: holding Alt shows the keys', alt.on && alt.first === 'Alt+1' && alt.k === 'Ctrl+K', JSON.stringify(alt));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-alt.png' }).catch(() => {});
    await js(() => document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }))); await wait(100);
    check('4.4: releasing Alt hides them', await js(() => !document.body.classList.contains('alt-hints') && !document.querySelector('[data-alt-key]')));
  }
  // 4.5: tabs for the whole program (13), two modes of the messages window and cards in chats (12), own pictures (14).
  {
    const st = () => js(() => window.AppBridge.state);
    // 13
    await js(() => { const t = document.querySelector('#tabs [data-id="tasks"]'); t.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); }); await wait(400);
    check('4.5: Ctrl+click on «Все карточки» opens it as a tab', await js(() => !!document.querySelector('.dtab.ws-tab.on[data-doc-id="tab:tasks"]')));
    await js(() => { const q = document.querySelector('#f-q'); q.value = 'ЭОМ'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(500);
    await js(() => document.querySelector('[data-act="ws-plus"]').click()); await wait(400);
    const t2 = await js(() => ({ on: document.querySelector('.dtab.on')?.dataset.docId, q: document.querySelector('#f-q')?.value }));
    check('4.5: «＋» opens the same section once more', t2.on === 'tab:tasks~2', JSON.stringify(t2));
    await js(() => { const q = document.querySelector('#f-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(500);
    await js(() => document.querySelector('[data-act="ws-open"][data-key="tab:tasks"]').click()); await wait(400);
    check('4.5: each tab keeps its own filters', await js(() => document.querySelector('#f-q').value) === 'ЭОМ' && /фильтр/.test(await js(() => document.querySelector('[data-doc-id="tab:tasks"]').textContent)));
    await js(() => document.querySelector('[data-act="ws-open"][data-key="tab:tasks~2"]').click()); await wait(400);
    check('4.5: the second one has none', await js(() => document.querySelector('#f-q').value) === '');
    await js(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', ctrlKey: true, bubbles: true }))); await wait(300);
    check('4.5: Ctrl+Tab goes to the next tab', await js(() => document.querySelector('.dtab.on')?.dataset.docId) !== 'tab:tasks~2');
    await js(() => document.querySelector('[data-act="ws-open"][data-key="tab:tasks~2"]').click()); await wait(300);
    await js(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', ctrlKey: true, bubbles: true }))); await wait(300);
    check('4.5: Ctrl+W closes it', await js(() => !document.querySelector('[data-doc-id="tab:tasks~2"]')));
    await js(() => document.querySelector('[data-act="dtab-close"][data-id="tab:tasks"]')?.click()); await wait(300);
    await js(() => { const q = document.querySelector('#f-q'); if (q) { q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); } }); await wait(300);
    // 12
    const chat = await js(() => { const me = window.AppBridge.state.me.id, other = [...window.AppBridge.state.users.values()].find(u => u.id !== me && !u.deletedAt).id; return window.api.chatCreate({ title: 'Проверка 4.5', members: [other] }); });
    await wait(300);
    const cid = chat?.id || await js(() => Object.values(window.AppBridge.state.chats || {}).find?.(c => c.title === 'Проверка 4.5')?.id);
    const chatId = cid || Object.keys(disk.data.chats || {}).find(k => disk.data.chats[k].title === 'Проверка 4.5');
    await js(() => document.querySelector('[data-act="msg-open"]').click()); await wait(300);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, chatId); await wait(400);
    check('4.5: chat opened in the side window', await js(() => !!document.querySelector('.msg-panel.side #msg-text')));
    await p.mouse.click(300, 600); await wait(400);
    check('4.5: not pinned — a click outside folds it to the right', await js(() => !document.querySelector('.msg-panel.side') && !!document.querySelector('.msg-fab')));
    await js(() => document.querySelector('[data-act="msg-open"]').click()); await wait(300);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'msg-chat'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, chatId); await wait(300);
    await js(() => document.querySelector('[data-act="msg-stick"]').click()); await wait(300);
    await p.mouse.click(300, 600); await wait(400);
    check('4.5: pinned — stays after a click outside', await js(() => !!document.querySelector('.msg-panel.side #msg-text') && !!document.querySelector('.msg-stick.on')));
    // drag a Kanban card into the chat
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'kanban'; document.body.append(b); b.click(); b.remove(); }); await wait(500);
    const kid = await js(() => document.querySelector('[data-kb-id]')?.dataset.kbId);
    await js(() => {
      const card = document.querySelector('[data-kb-id]'), panel = document.querySelector('.msg-panel'), dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      panel.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      panel.querySelector('#msg-text').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    }); await wait(200);
    check('4.5: a Kanban card dropped into the chat goes into the message', await js(() => document.querySelector('#msg-text').value).then(v => v.includes(`[[task:${kid}]]`)));
    await js(() => document.querySelector('.msg-panel [data-act="mc-send"]').click()); await wait(800);
    const chip = await js(() => { const b = document.querySelector('.msg-panel .msg-card[data-act="open-task"]'); return b && { id: b.dataset.id, text: b.textContent }; });
    check('4.5: the reader sees the card and opens it with a click', !!chip && chip.id === kid, JSON.stringify(chip));
    if (chip) { await js(() => document.querySelector('.msg-panel .msg-card[data-act="open-task"]').click()); await wait(400); }
    check('4.5: …the card opens', await js(k => window.AppBridge.state.drawer?.kind === 'task' && window.AppBridge.state.drawer.id === k, kid));
    await js(() => document.querySelector('#dform [data-act="discard"]')?.click()); await wait(200);
    // «Во вкладку» for the chat
    await js(() => document.querySelector('[data-act="ws-chat"]')?.click()); await wait(300);
    check('4.5: a chat can sit in the tab strip', await js(id => !!document.querySelector(`.dtab.ws-chat[data-doc-id="chat:${id}"]`), chatId));
    await js(id => document.querySelector(`[data-act="dtab-close"][data-id="chat:${id}"]`)?.click(), chatId); await wait(200);
    await js(() => document.querySelector('[data-act="msg-stick"]').click()); await js(() => document.querySelector('[data-act="msg-close"]')?.click()); await wait(200);
    // 14
    const png = await js(() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#F26A1F'; g.fillRect(0, 0, 64, 64); return c.toDataURL('image/png'); });
    const pid = await js(() => [...window.AppBridge.state.projects.values()].find(p => !p.archived && !p.deletedAt).id);
    await js(([id, icon]) => window.api.write([{ type: 'update', col: 'projects', id, data: { icon } }], { action: 'Значок' }), [pid, png]); await wait(400);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'project-page'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, pid); await wait(400);
    check('4.5: the project picture shows on its tab and page', await js(id => !!document.querySelector(`.dtab[data-doc-id="${id}"] img.own-ic`) && !!document.querySelector('#app h2')?.previousElementSibling?.matches('img.own-ic'), pid));
    const bad = await js(id => window.api.chatUpdate(id, { icon: 'data:text/html;base64,PHNjcmlwdD4=' }), chatId);
    check('4.5: a chat picture must be an image', bad && bad.ok === false, JSON.stringify(bad));
    const good = await js(([id, icon]) => window.api.chatUpdate(id, { icon }), [chatId, png]); await wait(300);
    await js(() => document.querySelector('[data-act="msg-open"]').click()); await wait(300);
    await js(() => document.querySelector('.msg-panel [data-act="msg-back"]')?.click()); await wait(300);
    check('4.5: the group chat shows its picture in the list', good?.ok && await js(id => !!document.querySelector(`.mc-item[data-id="${id}"] .mc-ic.pic img`), chatId), JSON.stringify(good) + ' ' + await js(id => document.querySelector(`.mc-item[data-id="${id}"]`)?.outerHTML.slice(0, 300) + ' | icon:' + String(window.AppBridge.state.chats?.get?.(id)?.icon || '').slice(0, 30), chatId));
    await js(() => document.querySelector('[data-act="msg-close"]')?.click()); await wait(200);
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-45.png' }).catch(() => {});
  }
  // 4.6: «Для заказчика» by tabs (1), «Кто кому что» in the tech card (10), surveys as their own block (11).
  {
    const clickAct = (act, extra = {}) => js(([a, x]) => { const b = document.createElement('button'); b.dataset.act = a; Object.assign(b.dataset, x); document.body.append(b); b.click(); b.remove(); }, [act, extra]);
    const pid = await js(() => [...window.AppBridge.state.projects.values()].find(p => !p.archived && !p.deletedAt).id);
    await clickAct('open-project', { id: pid }); await wait(500);
    await js(() => document.querySelector('.dtabs [data-act="dtab"][data-id="cust"]')?.click()); await wait(500);
    const cn = await js(() => ({ tabs: [...document.querySelectorAll('.cust-nav [data-act="cust-sec"]')].map(b => b.textContent.replace(/\d+$/, '')), shown: [...document.querySelectorAll('#cust-box .sub[data-cs]')].filter(x => x.offsetParent).map(x => x.dataset.cs) }));
    check('4.84: «Для заказчика» in four groups', JSON.stringify(cn.tabs) === JSON.stringify(['Доступ', 'Этапы и запросы', 'Документы и договор', 'Что показывать']) && cn.shown.length > 0 && cn.shown.every(x => ['plan', 'req', 'ird', 'meet'].includes(x)), JSON.stringify(cn));
    await js(() => document.querySelector('.cust-nav [data-v="docs"]').click()); await wait(200);
    check('4.84: a group shows only its blocks', await js(() => [...document.querySelectorAll('#cust-box .sub[data-cs]')].filter(x => x.offsetParent).every(x => ['docs', 'money'].includes(x.dataset.cs)) && !!document.querySelector('#cust-box .sub[data-cs="docs"]').offsetParent));
    await js(() => document.querySelector('.cust-nav [data-v="cab"]').click()); await wait(200);
    check('4.6: «Кабинет» shows the cabinet box', await js(() => !!document.querySelector('#cab-box').offsetParent && ![...document.querySelectorAll('#cust-box .sub[data-cs]')].some(x => x.offsetParent)));
    await js(() => document.querySelector('.cust-nav [data-v="flow"]').click());
    // 11: switch the project to «делаем мы»
    await js(() => document.querySelector('.dtabs [data-act="dtab"][data-id="main"]')?.click()); await wait(200);
    await js(() => { const r = document.querySelector('#dform [name="surveys"][value="ours"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(200);
    await js(() => document.querySelector('#dform button[type="submit"]').click()); await wait(700);
    check('4.6: the project keeps «изыскания делаем мы»', disk.data.projects[pid].surveys === 'ours', String(disk.data.projects[pid].surveys));
    await js(() => document.querySelector('#dform [data-act="discard"]')?.click()); await wait(200);
    await clickAct('project-page', { id: pid }); await wait(500);
    const sv = await js(() => ({ heads: [...document.querySelectorAll('.pt-aux h3')].map(h => h.textContent), rows: document.querySelectorAll('.sv-t tbody tr').length }));
    check('4.6: project page has «Сбор ИРД» and «Инженерные изыскания»', sv.heads.includes('Сбор ИРД') && sv.heads.includes('Инженерные изыскания') && sv.rows === 5, JSON.stringify(sv));
    await js(() => { const i = document.querySelector('.sv-t input[data-sv="finish"][data-k="geology"]'); i.value = '2026-01-10'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(500);
    check('4.6: a survey past its date is marked overdue', (disk.data.projects[pid].surveyRows || {}).geology?.finish === '2026-01-10' && await js(() => /просрочено 1/.test(document.querySelector('.pt-aux .meta')?.parentElement?.textContent || '') || [...document.querySelectorAll('.pt-aux')].some(b => /просрочено 1/.test(b.textContent))));
    check('4.6: survey folders leave «Сбор ИРД»', await js(() => ![...document.querySelectorAll('.ird-folders .ird-f')].some(b => /Инженерная геология/.test(b.textContent))));
    // 10
    await js(() => document.querySelector('[data-act="techcard"]').click()); await wait(300);
    await js(() => document.querySelector('.tc-nav [data-sec="bysec"]').click()); await wait(200);
    const ov = await js(() => document.querySelector('.tc-sec[data-key="ИОС4"]')?.textContent.replace(/\s+/g, ' ') || '');
    check('4.6: tech card «Кто кому что»: ОВ gets plans from АР, gives КР openings and ЭОМ loads', /ОВ/.test(ov) && /Получает.*от АР/.test(ov) && /Выдаёт.*КР — Отверстия/.test(ov) && /ЭОМ — Электрические нагрузки/.test(ov), ov.slice(0, 300));
    await js(() => document.querySelector('.tc-back')?.remove());
  }
  // System: the window starts hidden and is shown at its saved place; the tray menu; compact; levels; hide.
  const w0 = await js(() => window.__win);
  check('window shown at its saved place', w0.visible && w0.calls.includes('show') && w0.x === 200 && w0.width === 1200, JSON.stringify(w0));
  check('tray menu sent', Array.isArray(disk.tray?.items) && disk.tray.items.some(i => i.id === 'quit') && /^Пульт/.test(disk.tray.tooltip), JSON.stringify(disk.tray?.items?.map(i => i.id)));
  await js(() => window.__emit('tray:action', 'compact')); await wait(500);
  const w1 = await js(() => window.__win);
  check('tray: compact mode — small window, own min size, full bounds kept', disk.settings.compact === true && w1.width === 360 && w1.min.width === 280 && disk.settings.fullBounds.width === 1200, JSON.stringify({ w1, c: disk.settings.compact }));
  check('interface in compact mode', await js(() => window.AppBridge.state.win.compact === true));
  await js(() => window.__emit('tray:action', 'compact')); await wait(500);
  check('back to the full window at its place', (await js(() => window.__win.width)) === 1200 && disk.settings.compact === false);
  await js(() => window.api.setLevel('desktop')); await wait(300);
  check('«на рабочем столе»: not on top, no taskbar button, sent under the windows', (await js(() => window.__win.top)) === false && (await js(() => window.__win.skip)) === true && sysCalls.includes('bottom') && disk.settings.windowLevel === 'desktop');
  await js(() => window.api.setLevel('top')); await wait(300);
  check('back on top', (await js(() => window.__win.top)) === true && (await js(() => window.__win.skip)) === false);
  await js(() => window.__emit('tray:action', 'autostart')); await wait(800);
  check('tray: start with Windows', sysCalls.includes('autostart:true') && disk.tray.items.find(i => i.id === 'autostart').checked === true);
  await js(() => window.__emit('tray:action', 'digest-now')); await wait(300);
  check('tray: digest now → notification', sysCalls.some(c => c.startsWith('notify:')));
  await js(() => window.api.hide()); await wait(100);
  check('hide → hidden (back via the tray)', (await js(() => window.__win.visible)) === false);
  await js(() => window.__emit('tray:action', 'quit')); await wait(100);
  check('tray: quit', sysCalls.includes('quit'));
  // A key saved by 3.x (Electron encryption) cannot be read: the cabinet settings ask for it again.
  disk.settings = { ...disk.settings, cabinetUrl: 'http://192.168.1.10:8080', cabinetKey: 'enc:djEwAAAA', cabinetLocal: false };
  await p.reload(); await wait(1200);
  const kl = await js(() => window.api.cabinetGet());
  check('3.x cabinet key: asked again, address kept', kl.keyLost === true && kl.hasKey === false && kl.url === 'http://192.168.1.10:8080', JSON.stringify(kl).slice(0, 200));
  // 4.1 in the Tauri window: org structure (new «depts» collection through the Rust store), Kanban card view, density.
  await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'people'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
  await js(() => document.querySelector('[data-act="people-mode"][data-v="org"]').click()); await wait(300);
  check('4.1: org structure renders', await js(() => document.querySelectorAll('.org-card').length > 0));
  const orgBtn = await js(() => !!document.querySelector('[data-act="org-from-groups"]'));
  if (orgBtn) {
    await js(() => document.querySelector('[data-act="org-from-groups"]').click()); await wait(600);
    const saved = disk.data || {};
    check('4.1: departments saved to data.json', Object.keys(saved.depts || {}).length > 0, Object.keys(saved));
  }
  await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'kanban'; document.body.append(b); b.click(); b.remove(); }); await wait(300);
  check('4.1: Kanban card view menu and assignments switch', await js(() => !!document.querySelector('.kb-view') && !!document.querySelector('[data-act="show-assign"][data-v="kanban"]')));
  await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-check.png' });
  // «Сервер Пульта»: the GIP moves the base through the window, the window works with the shared base, live updates,
  // work without a connection (queue), a conflict, files. A real server in this process.
  {
    const { createServer: createPult } = require(require('path').resolve('server/pult-server.js'));
    const pDir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'pult-srv-'));
    const PORT = 8791;
    let pult = null;
    // GitHub for the update hub: remembers the token it was given (4.76: the dialog cut it at 40 characters).
    let ghAuth = '';
    const ghStub = async (url, o = {}) => { ghAuth = o.headers?.Authorization || ghAuth; return new Response('{}', { status: /\/releases/.test(url) ? 404 : 200, headers: { 'Content-Type': 'application/json' } }); };
    const up = async () => { pult = createPult({ dataDir: pDir, host: '127.0.0.1', port: PORT, configFile: pDir + '/none.json', devOrigins: ['http://127.0.0.1:8766'], publicUrl: 'http://127.0.0.1:' + PORT, cabinetPort: 8793, cabinetUrl: 'http://127.0.0.1:8793', updateFetch: ghStub }); await new Promise(r => pult.server.listen(PORT, '127.0.0.1', r)); };
    const down = async () => { pult.close(); pult.server.closeAllConnections?.(); await new Promise(r => pult.server.close(r)); };
    const http2 = async (method, pth, body, tok) => (await fetch(`http://127.0.0.1:${PORT}${pth}`, { method, headers: { 'X-Pult-Protocol': '2', 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
    await up();
    // the current user must be the GIP
    const gipId = await js(() => [...window.AppBridge.state.users.values()].find(u => u.role === 'gip').id);
    await js(id => window.api.switchUser(id), gipId); await wait(400);
    const tasksLocal = await js(() => window.AppBridge.state.tasks.size);
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'server'; document.body.append(b); b.click(); b.remove(); }); await wait(300); // 4.82: from the status line or «Настройки → Подключения»
    await js(() => document.querySelector('.srv-modal [data-st="move"]').click()); await wait(300);
    await js(([port, code]) => { const set = (s, v) => { document.querySelector(s).value = v; }; set('#sv-url', 'http://127.0.0.1:' + port); set('#sv-code', code); set('#sv-login', 'volkov'); set('#sv-pass', 'secret-123'); }, [PORT, pult.acc.setupCode]);
    await js(() => document.querySelector('.srv-modal [data-sv="move"]').click());
    await wait(4500);
    check('server: the base moved from the window', Object.keys(pult.store.data.tasks).length === tasksLocal && !!pult.acc.byUser[gipId], `${Object.keys(pult.store.data.tasks).length} / ${tasksLocal}`);
    check('server: the window remembers the server (token protected)', disk.settings.server?.url === 'http://127.0.0.1:' + PORT && String(disk.settings.server.token).startsWith('dpapi:'));
    await wait(1500);
    const chip = await js(() => ({ text: document.querySelector('#srv-chip')?.textContent, n: window.AppBridge.state.tasks.size }));
    check('server: after the restart the window shows the shared base', chip.text === 'Сервер' && chip.n === tasksLocal, JSON.stringify(chip));
    // 4.76: the customer cabinet on the server. Its view comes from the server (a promise); the regular refresh
    // (every 2 minutes) gave the window the promise itself, and «Кабинет» of a project went empty.
    await js(() => window.api.cabinetSync()); await wait(800);
    const cabPid = await js(() => [...window.AppBridge.state.projects.keys()][0]);
    await js(id => { const b = document.createElement('button'); b.dataset.act = 'open-project-cust'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, cabPid); await wait(600);
    const cabTxt = await js(() => document.querySelector('#cab-box')?.textContent || '');
    check('server: after a refresh the project still shows the cabinet («Кто видит проект»)', /Кто видит проект/.test(cabTxt) && /Сохранить и опубликовать/.test(cabTxt), cabTxt.replace(/\s+/g, ' ').slice(0, 160));
    await p.keyboard.press('Escape'); await wait(300);
    // 4.76: a GitHub token (~93 characters) reaches the server whole.
    const ghTok = 'github_pat_' + 'A1b2C3d4E5'.repeat(8) + 'xy';
    await js(() => { const b = document.createElement('button'); b.dataset.act = 'server'; document.body.append(b); b.click(); b.remove(); }); // 4.82: from the status line or «Настройки → Подключения»
    for (let i = 0; i < 40 && !(await js(() => !!document.querySelector('[data-sv="upd-token"]'))); i++) await wait(200); // the window asks the server first
    await js(() => document.querySelector('[data-sv="upd-token"]').click()); await wait(300);
    await js(t => { const i = document.querySelector('#m-text'); i.value = t; i.closest('form').requestSubmit(); }, ghTok); await wait(1500);
    check('updates: a long GitHub token reaches the server whole', ghAuth === 'Bearer ' + ghTok && /подключён/.test(await js(() => document.querySelector('.srv-modal')?.textContent || '')), `${ghAuth.length} / ${ghTok.length + 7}`);
    await p.keyboard.press('Escape'); await wait(300);
    await js(() => window.api.serverCall('updToken', '')); // the checks below expect GitHub not connected
    // A change goes to the server.
    const tid = await js(() => [...window.AppBridge.state.tasks.values()].find(t => !t.deletedAt).id);
    const w1 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { note: 'с сервера' } }], { action: 'Заметка' }), tid);
    check('server: a change is written on the server', w1?.ok && pult.store.data.tasks[tid].note === 'с сервера', JSON.stringify(w1));
    // Invitation through the window (GIP), the chief joins and changes something — the GIP's window gets it live.
    const chiefId = await js(() => [...window.AppBridge.state.users.values()].find(u => u.role === 'chief').id);
    await js(() => document.querySelector('#srv-chip').click()); await wait(700);
    // 4.80: the people are behind «Пользователи · N»; opened, they stay open while the window is redrawn.
    check('4.80: «Вход в Пульт» — the people behind a button', await js(() => { const d = document.querySelector('.srv-modal .srv-people'); return !!d && !d.open && /Пользователи · \d/.test(d.querySelector('summary').textContent); }));
    await js(() => document.querySelector('.srv-modal .srv-people > summary').click()); await wait(200);
    await js(id => document.querySelector(`.srv-modal [data-sv="invite"][data-id="${id}"]`).click(), chiefId); await wait(500);
    const code = await js(() => document.querySelector('#sv-inv .mono')?.textContent);
    check('server: invitation code shown with a text to send', /^[A-Z2-9]{8}$/.test(code || '') && await js(() => /Сервер Пульта/.test(document.querySelector('#sv-inv textarea').value)), code);
    check('server: the invitation has the link to open and the lines the Пульт reads back', await js(c => { const v = document.querySelector('#sv-inv textarea').value; return v.includes('/join/' + c) && /адрес: /.test(v) && v.includes('код приглашения: ' + c); }, code));
    await js(() => document.querySelector('.srv-modal [data-sv="pair"]').click()); await wait(600);
    check('server: «Войти на телефоне» shows a QR code', await js(() => /^data:image\/svg\+xml;base64,/.test(document.querySelector('#sv-qr img')?.src || '')));
    await js(() => document.querySelector('.srv-modal [data-sv="close"]').click());
    const chief = await http2('POST', '/api/join', { code, login: 'orlov', password: 'orlov-pass-1' });
    const ctask = (await http2('GET', '/api/view', null, chief.token)).data.tasks[0];
    await http2('POST', '/api/rpc', { fn: 'write', args: [[{ type: 'update', col: 'tasks', id: ctask.id, data: { note: 'от главспеца' } }], {}] }, chief.token);
    await wait(1500);
    check('server: a change of another person arrives by itself', await js(id => window.AppBridge.state.tasks.get(id)?.note, ctask.id) === 'от главспеца');
    // Without a connection: the change shows at once and waits; the server comes back — it goes out.
    await down(); await wait(500);
    const w2 = await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { note: 'без связи' } }], {}), tid); await wait(1500);
    const offChip = await js(() => document.querySelector('#srv-chip')?.textContent);
    check('server: offline — the change is kept and waits', w2?.queued && /Нет связи · ждут отправки 1/.test(offChip || '') && await js(id => window.AppBridge.state.tasks.get(id).note, tid) === 'без связи', offChip);
    // Meanwhile (on the server) the chief changes the same field of his card; the GIP changes it offline too → conflict.
    await js(id => window.api.write([{ type: 'update', col: 'tasks', id, data: { finish: '2027-01-20' } }], {}), ctask.id);
    await up();
    await http2('POST', '/api/rpc', { fn: 'write', args: [[{ type: 'update', col: 'tasks', id: ctask.id, data: { finish: '2027-01-10' } }], {}] }, chief.token);
    await wait(9000);
    check('server: back online — the queue went out («Сохранено · …», 4.55)', pult.store.data.tasks[tid].note === 'без связи' && /^Сохранено · /.test(await js(() => document.querySelector('#srv-chip')?.textContent) || ''));
    const cf = await js(() => ({ on: !!document.querySelector('.conflict-modal'), text: document.querySelector('.conflict-modal')?.textContent || '' }));
    check('server: two changed one field — the person is asked', cf.on && /Плановый финиш/.test(cf.text) && /20\.01\.27/.test(cf.text) && /10\.01\.27/.test(cf.text), cf.text.slice(0, 200));
    await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-conflict.png' }).catch(() => {});
    if (cf.on) { await js(() => document.querySelector('.conflict-modal [data-cf="mine"]').click()); await wait(1200); }
    check('server: «Оставить моё» wins', pult.store.data.tasks[ctask.id].finish === '2027-01-20', pult.store.data.tasks[ctask.id].finish);
    // Files go to the server and come back.
    const pid = await js(() => [...window.AppBridge.state.projects.values()][0].id);
    const fu = await js(id => window.api.attachBytes(id, 'Обмер.pdf', new Uint8Array([5, 6, 7])), pid);
    check('server: a file goes to the server', fu?.ok && require('fs').existsSync(require('path').join(pDir, 'attachments', pid, fu.file.id)), JSON.stringify(fu).slice(0, 120));
    // 65: the GIP puts a newer Пульт on the server → «Обновить» → the installer, checked by its SHA-256, is started.
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4000, 7)]);
    nextPath = 'C:\\Users\\gip\\Downloads\\Пульт.ТАНДЕМ_9.1.0_x64-setup.exe'; fsMem[nextPath] = exe;
    await js(() => document.querySelector('#srv-chip').click()); await wait(700);
    await js(() => document.querySelector('.srv-modal [data-sv="upd-put"]').click()); await wait(400);
    await js(() => [...document.querySelectorAll('.modal [data-m="yes"]')].pop()?.click()); await wait(2500);
    const updInfo = (() => { try { return JSON.parse(require('fs').readFileSync(require('path').join(pDir, 'updates', 'pult.json'), 'utf8')); } catch { return null; } })();
    check('update: the GIP put the installer on the server', updInfo?.version === '9.1.0' && updInfo.size === exe.length, JSON.stringify(updInfo));
    const updChip = await js(() => document.querySelector('#srv-chip')?.textContent);
    check('update: the window sees a newer Пульт', /обновление/.test(updChip || ''), updChip);
    await js(() => document.querySelector('.srv-modal [data-sv="close"]')?.click());
    await js(() => document.querySelector('#srv-chip').click()); await wait(700);
    check('update: «Обновить» offered', await js(() => !!document.querySelector('.srv-modal [data-sv="upd-run"]') && /9\.1\.0/.test(document.querySelector('.srv-modal').textContent)));
    await js(() => document.querySelector('.srv-modal [data-sv="upd-run"]').click()); await wait(400);
    await js(() => [...document.querySelectorAll('.modal [data-m="yes"]')].pop()?.click()); await wait(2500);
    check('update: the same installer is started', sysCalls.includes('update:9.1.0') && fsMem.__update?.equals(exe), sysCalls.filter(x => x.startsWith('update')).join(','));
    await js(() => document.querySelector('.srv-modal')?.remove());
    // 4.42: a signed version from GitHub waits for the GIP («pult-next»): he gets it first, then «Выпустить для всех».
    {
      const fs = require('fs'), path = require('path');
      const exe2 = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000, 9)]);
      fs.writeFileSync(path.join(pDir, 'updates', 'pult-9.2.0.exe'), exe2);
      fs.writeFileSync(path.join(pDir, 'updates', 'pult-next.json'), JSON.stringify({ version: '9.2.0', file: 'pult-9.2.0.exe', size: exe2.length, sha256: require('crypto').createHash('sha256').update(exe2).digest('hex'), sig: 'GOOD', at: new Date().toISOString(), source: 'github', notes: 'ЧТО НОВОГО В 9.2 — проверка' }));
      pult.store.save(); await wait(3000);
      await js(() => document.querySelector('#srv-chip').click()); await wait(900);
      const t = await js(() => document.querySelector('.srv-modal')?.textContent || '');
      check('update 4.42: the GIP sees the version waiting for release, first for him', /ждёт выпуска 9\.2\.0/.test(t) && /вы получаете её первым/.test(t) && /Выпустить для всех/.test(t), t.slice(0, 300));
      check('update 4.42: GitHub not connected is said', /GitHub/.test(t) && /не подключён/.test(t));
      await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-updates.png' }).catch(() => {});
      await js(() => document.querySelector('.srv-modal [data-sv="upd-run"]').click()); await wait(2500);
      check('update 4.42: a signed version — no question, checked and installed', sysCalls.includes('stage:9.2.0') && sysCalls.includes('update:9.2.0') && fsMem.__update?.equals(exe2), sysCalls.filter(x => /^(stage|update)/.test(x)).join(','));
      await js(() => document.querySelector('.srv-modal')?.remove());
      await js(() => document.querySelector('#srv-chip').click()); await wait(900);
      const t1 = await js(() => document.querySelector('.srv-modal')?.textContent || 'нет окна');
      check('update 4.42: after installing, «Выпустить для всех» still there', /Выпустить для всех/.test(t1), t1.slice(0, 400));
      await js(() => document.querySelector('.srv-modal [data-sv="upd-release"]')?.click()); await wait(300);
      await js(() => [...document.querySelectorAll('.modal [data-m="yes"]')].pop()?.click()); await wait(1500);
      const rel = JSON.parse(fs.readFileSync(path.join(pDir, 'updates', 'pult.json'), 'utf8'));
      check('update 4.42: «Выпустить для всех» — the version for everyone, the old one kept for «Откатить»', rel.version === '9.2.0' && JSON.parse(fs.readFileSync(path.join(pDir, 'updates', 'pult-prev.json'), 'utf8')).version === '9.1.0', rel.version);
      const t2 = await js(() => document.querySelector('.srv-modal')?.textContent || '');
      check('update 4.42: «Откатить на 9.1.0» offered', /Откатить на 9\.1\.0/.test(t2), t2.slice(0, 300));
      await js(() => document.querySelector('.srv-modal')?.remove());
    }
    // 4.9.2: requisites by INN through the server — the GIP enters the DaData key once, a card fills by INN, «Сверить с ЕГРЮЛ».
    {
      const REG = {
        '7736050003': { type: 'LEGAL', kpp: '772801001', ogrn: '1027700070518', name: { full_with_opf: 'ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО «ГАЗПРОМ»', short_with_opf: 'ПАО «ГАЗПРОМ»' }, management: { post: 'ПРЕДСЕДАТЕЛЬ ПРАВЛЕНИЯ', name: 'Миллер Алексей Борисович' }, address: { unrestricted_value: '197229, г Санкт-Петербург, Лахтинский пр-кт, д 2 к 3 стр 1' }, state: { status: 'ACTIVE' } },
        '7707083893': { type: 'LEGAL', kpp: '773601001', ogrn: '1027700132195', name: { full_with_opf: 'ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО «СБЕРБАНК РОССИИ»', short_with_opf: 'ПАО СБЕРБАНК' }, address: { unrestricted_value: '117312, г Москва, ул Вавилова, д 19' }, management: { name: 'Греф Герман Оскарович', post: 'ПРЕЗИДЕНТ' }, state: { status: 'ACTIVE' } },
        '500100732259': { type: 'INDIVIDUAL', ogrn: '304500116000157', name: { full_with_opf: 'Индивидуальный предприниматель Иванов Иван Иванович', short_with_opf: 'ИП Иванов Иван Иванович' }, address: { value: 'Московская обл, г Коломна' }, state: { status: 'LIQUIDATED', liquidation_date: 1700000000000 } },
      };
      const realFetch = globalThis.fetch;
      globalThis.fetch = async (u, o) => {
        if (!String(u).startsWith('https://suggestions.dadata.ru/')) return realFetch(u, o);
        if (o.headers.Authorization !== 'Token 0123456789abcdef0123456789abcdef01234567') return new Response('', { status: 403 });
        const inn = JSON.parse(o.body).query, d = REG[inn];
        return new Response(JSON.stringify({ suggestions: d ? [{ value: d.name.short_with_opf, data: { ...d, inn } }] : [] }), { status: 200 });
      };
      try {
        const at = new Date().toISOString();
        await js(at => window.api.write([
          { type: 'set', col: 'orgs', id: 'chk-o1', data: { name: 'Газпром (наш)', roles: ['supplier'], inn: '7736050003', kpp: '000000000', contacts: [], createdAt: at } },
          { type: 'set', col: 'orgs', id: 'chk-o2', data: { name: 'ИП Иванов', roles: ['contractor'], inn: '500100732259', contacts: [], createdAt: at } },
          { type: 'set', col: 'orgs', id: 'chk-o3', data: { name: 'Без ИНН', roles: ['customer'], contacts: [], createdAt: at } },
        ], { action: 'test' }), at); await wait(1500);
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'orgs'; document.body.append(b); b.click(); b.remove(); }); await wait(400);
        check('4.9.2: no key on the server — no «Сверить с ЕГРЮЛ»', await js(() => !document.querySelector('[data-act="orgcheck"]')));
        await js(() => document.querySelector('#srv-chip').click()); await wait(700);
        check('4.9.2: the GIP sees «Реквизиты по ИНН» in «Сервер Пульта»', await js(() => !!document.querySelector('.srv-modal [data-sv="party-key"]')));
        await js(() => document.querySelector('.srv-modal [data-sv="party-key"]').click()); await wait(300);
        await js(() => { const i = document.querySelector('#pk-key'); i.value = '0123456789abcdef0123456789abcdef01234567'; i.closest('form').requestSubmit(); }); await wait(2500);
        const pj = (() => { try { return JSON.parse(fs.readFileSync(require('path').join(pDir, 'party.json'), 'utf8')); } catch { return null; } })();
        check('4.9.2: the key is on the server, not in the window\'s settings', pj?.key?.length === 40 && !JSON.stringify(disk.settings).includes('0123456789abcdef'), JSON.stringify(Object.keys(disk.settings)));
        check('4.9.2: «Сверить с ЕГРЮЛ» appears', await js(() => !!document.querySelector('[data-act="orgcheck"]')));
        await js(() => document.querySelector('[data-act="new-org"]').click()); await wait(500);
        await js(() => { const i = document.querySelector('#o-inn'); i.value = '7707083893'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(1800);
        const f = await js(() => ({ name: document.querySelector('#o-name').value, kpp: document.querySelector('#o-kpp').value, addr: document.querySelector('#o-address').value }));
        check('4.9.2: a new card fills by INN through the server', f.name === 'ПАО СБЕРБАНК' && f.kpp === '773601001' && f.addr.startsWith('117312'), JSON.stringify(f));
        await js(() => document.querySelector('[data-act="discard"]').click()); await wait(300);
        await js(() => document.querySelector('[data-act="orgcheck"]').click()); await wait(2500);
        const box = await js(() => document.querySelector('#orgcheck-box')?.textContent || '');
        check('4.9.2: the check lists differences, a liquidated ИП and those without INN', /Проверено: 2 из 2/.test(box) && /Расхождения/.test(box) && /ликвидирована/.test(box) && /Без ИНН.*1/.test(box), box.replace(/\s+/g, ' ').slice(0, 300));
        const picks = await js(() => Object.fromEntries([...document.querySelectorAll('[data-oc-pick]')].map(i => [i.dataset.ocPick.split(':')[1] + ':' + i.dataset.ocPick.split(':')[0], i.checked])));
        check('4.9.2: our own short name is not ticked, a wrong KPP is', Object.entries(picks).some(([k, v]) => k.startsWith('name:') && !v) && Object.entries(picks).some(([k, v]) => k.startsWith('kpp:') && v), JSON.stringify(picks));
        await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-orgcheck.png' }).catch(() => {});
        await js(() => document.querySelector('[data-act="orgcheck-apply"]').click()); await wait(2500);
        const o1 = pult.store.data.orgs['chk-o1'], o2 = pult.store.data.orgs['chk-o2'];
        check('4.9.2: «Обновить отмеченное» — KPP and the rest by the registry, our name kept', o1.kpp === '772801001' && o1.name === 'Газпром (наш)' && o1.fullName?.includes('ГАЗПРОМ') && !!o1.regCheckedAt, JSON.stringify(o1));
        check('4.9.2: the liquidated ИП is marked in the base and in the list', o2.regStatus === 'ликвидирована' && await js(() => /ликвидирована/.test(document.querySelector('.org-t')?.textContent || '')), JSON.stringify(o2));
        // 4.79: «Согласие и политика» of the cabinet — the INN alone fills the operator, OGRN, address and the one responsible.
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'cab-legal'; document.body.append(b); b.click(); b.remove(); }); await wait(1200);
        await js(() => { const i = document.querySelector('#lg-inn'); i.value = '7707083893'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(1800);
        const lg = await js(() => Object.fromEntries(['operator', 'ogrn', 'address', 'responsible', 'party'].map(k => [k, k === 'party' ? document.querySelector('#lg-party')?.textContent || '' : document.querySelector('#lg-' + k)?.value || ''])));
        check('4.79: the policy fills by INN from ЕГРЮЛ', /СБЕРБАНК/.test(lg.operator) && lg.ogrn === '1027700132195' && lg.address.startsWith('117312') && /Греф/.test(lg.responsible) && /Заполнено из ЕГРЮЛ/.test(lg.party), JSON.stringify(lg));
        await js(() => document.querySelector('.modal [data-m="close"]')?.click()); await wait(300);
      } finally { globalThis.fetch = realFetch; }
    }
    // 4.29: «Настройки → ИИ»: this computer becomes the AI node (a stand-in model on this machine), «Проверить».
    {
      const model = http.createServer((q, res) => { let b = ''; q.on('data', c => { b += c; }); q.on('end', () => {
        const m = JSON.parse(b || '{}'); res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: `<think>…</think>Да, на связи (${m.model}).` } }] })); }); });
      await new Promise(r => model.listen(8792, '127.0.0.1', r));
      try {
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'ai'; document.body.append(b); b.click(); b.remove(); }); await wait(900);
        check('4.29: «ИИ» in the settings — not on the line yet', await js(() => /не на связи/.test(document.querySelector('#ai-box')?.textContent || '') && !!document.querySelector('[data-act="ai-node-on"]')), await js(() => document.querySelector('#ai-box')?.textContent?.slice(0, 160)));
        await js(() => { document.querySelector('#ai-url').value = 'http://127.0.0.1:1/v1'; document.querySelector('[data-act="ai-node-on"]').click(); }); await wait(1500);
        check('4.29: a model that does not answer — not turned on', !disk.settings.aiNodeKey);
        await js(() => { document.querySelector('#ai-url').value = 'http://127.0.0.1:8792/v1'; document.querySelector('#ai-model').value = 'qwen3:8b'; document.querySelector('[data-act="ai-node-on"]').click(); }); await wait(3000);
        check('4.29: this computer serves the AI (the key kept protected)', String(disk.settings.aiNodeKey || '').startsWith('dpapi:') && disk.settings.aiModel === 'qwen3:8b', JSON.stringify(disk.settings.aiModelUrl));
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'ai'; document.body.append(b); b.click(); b.remove(); }); await wait(1200);
        const box = await js(() => (document.querySelector('#ai-box')?.textContent || '').replace(/\s+/g, ' '));
        check('4.29: on the line, the node ready', /на связи/.test(box) && /ждёт вопросов|отвечает/.test(box), box.slice(0, 200));
        await js(() => { document.querySelector('#ai-q').value = 'Ты на связи?'; document.querySelector('[data-act="ai-test"]').click(); }); await wait(2500);
        check('4.29: «Проверить» goes server → node → model and back', await js(() => /Ответ: Да, на связи \(qwen3:8b\)\./.test(document.querySelector('#ai-a')?.textContent || '')), await js(() => document.querySelector('#ai-a')?.textContent));
        await p.screenshot({ path: require('os').tmpdir() + '/tauri-ui-ai.png' }).catch(() => {});
        // 4.31: «Обзор ИИ на сегодня» in «Мой день» — made by itself once a day.
        await js(() => document.querySelector('.settings-modal [data-m="close"]')?.click()); await wait(200);
        await js(() => localStorage.removeItem('glavspec.aiBrief'));
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.id = 'day'; document.body.append(b); b.click(); b.remove(); }); await wait(3000);
        const brief = await js(() => document.querySelector('.ai-brief')?.textContent.replace(/\s+/g, ' ') || '');
        check('4.31: «Обзор ИИ на сегодня» in «Мой день»', /Обзор ИИ на сегодня/.test(brief) && /Да, на связи/.test(brief), brief.slice(0, 160));
        await js(() => { const b = document.createElement('button'); b.dataset.act = 'settings'; b.dataset.sec = 'ai'; document.body.append(b); b.click(); b.remove(); }); await wait(900);
        await js(() => document.querySelector('[data-act="ai-node-off"]').click()); await wait(1200);
        check('4.29: «Отключить ИИ-узел совсем»', !disk.settings.aiNodeKey && await js(() => /не включён/.test(document.querySelector('#ai-box')?.textContent || '')));
        await js(() => document.querySelector('.settings-modal [data-m="close"]')?.click()); await wait(200);
      } finally { model.close(); }
    }
    // The user picker: no switching on the server.
    await js(() => document.querySelector('#btn-user').click()); await wait(200);
    check('server: no switching between people', await js(() => !document.querySelector('#user-menu [data-act="switch-user"]') && !!document.querySelector('#user-menu [data-act="my-profile"]') && !document.querySelector('#user-menu [data-act="server"]'))); // 4.82: the server window is not in the name menu
    await js(() => document.querySelector('#btn-user').click());
    // Back to the file on this computer.
    await js(() => window.api.serverDisconnect()); await wait(1800);
    check('server: disconnect → the local file again', !disk.settings.server && await js(() => !document.querySelector('#srv-chip') || document.querySelector('#srv-chip').hidden));
    await down();
    // While the server was switched off on purpose, the browser logs the refused (or cut, for a waiting request) connections.
    for (let i = errs.length - 1; i >= 0; i--) if (/ERR_CONNECTION_(REFUSED|RESET)/.test(errs[i])) errs.splice(i, 1);
  }
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(log.join('\n')); process.exitCode = log.some(l => l.startsWith('FAIL')) ? 1 : 0;
  if (localCab) { localCab.store.flush(); localCab.server.closeAllConnections?.(); localCab.server.close(); }
  await b.close(); srv.close();
})();
