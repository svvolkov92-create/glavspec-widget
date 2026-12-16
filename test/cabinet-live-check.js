// Cabinet 1.14 — a live page in a real browser: the team answers in the chat and the customer sees it without F5;
// what he typed stays; while he types, a bar «Есть новое» waits; a colleague's message arrives in another tab.
// Run: node test/cabinet-live-check.js (Playwright Chromium). Screenshots go to <tmp>/cab-live-*.png.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.resolve(__dirname, '..');
const { createServer } = require(path.join(root, 'server/cabinet-server.js'));
const { pageModel } = require(path.join(root, 'src/report/customer.js'));
(async () => {
  const out = [], errs = [];
  const check = (name, ok, extra = '') => out.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cab-live-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), waitMs: 5000 });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const B = `http://127.0.0.1:${s.server.address().port}`;
  const api = async (method, p, body) => (await fetch(B + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + s.teamKey(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const today = new Date().toISOString().slice(0, 10);
  const project = { id: 'p1', name: 'ЖК «Нейбута»', code: '25-171', client: 'ООО Заказчик', status: 'work', phases: [], requests: [], milestones: [], docs: [] };
  const base = pageModel({ project, tasks: [], contact: { name: 'Волков С.В.', phone: '+7 900' }, today });
  const msg = (id, text) => ({ id, text, ts: new Date().toISOString(), user: 'Волков С.В.' });
  // A poll through evaluate: waitForFunction of some Playwright versions builds the check with eval, which the
  // cabinet's policy refuses (a console error that is the test's own).
  const until = async (page, fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate(fn).catch(() => false)) return true; await page.waitForTimeout(100); } return false; };
  const b = await chromium.launch();
  const shotDir = os.tmpdir();
  try {
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m0', 'Добрый день!')] } });
    const ivan = await api('POST', '/customers', { name: 'Иван Петров', login: 'ivan', projectIds: ['p1'] });
    const olga = await api('POST', '/customers', { name: 'Ольга Сидорова', login: 'olga', projectIds: ['p1'] });
    const open = async (login, password, w = 1280) => {
      const ctx = await b.newContext({ viewport: { width: w, height: 860 } });
      const p = await ctx.newPage();
      p.on('pageerror', e => errs.push(`${login}: ${e.message}`));
      p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(`${login}: ${m.text()}`); });
      await p.goto(B + '/login');
      await p.fill('#l', login); await p.fill('#p', password);
      await Promise.all([p.waitForNavigation(), p.click('button[type=submit]')]);
      await p.goto(B + '/p/p1#chat');
      await p.waitForTimeout(400);
      return p;
    };
    const pi = await open('ivan', ivan.password);
    const po = await open('olga', olga.password, 390);
    await pi.evaluate(() => { window.__noReload = true; });
    const reloaded = () => pi.evaluate(() => !window.__noReload);

    // 1. The team answers: the customer sees it without F5.
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m0', 'Добрый день!'), msg('m1', 'Экспертиза — до 25 декабря')] } });
    await until(pi, () => document.body.innerText.includes('Экспертиза — до 25 декабря'));
    check('the team\'s reply appears without F5', await pi.evaluate(() => document.body.innerText.includes('Экспертиза — до 25 декабря')));
    check('the page was not reloaded (no blink)', !(await reloaded()));
    check('the chat block is still the one shown', await pi.evaluate(() => location.hash === '#chat' && getComputedStyle(document.getElementById('chat')).display !== 'none'));
    await pi.screenshot({ path: path.join(shotDir, 'cab-live-1-reply.png') });

    // 2. A text typed, then the field left: the next update keeps it.
    await pi.fill('#chat textarea[name="text"]', 'Черновик вопроса');
    await pi.evaluate(() => document.activeElement.blur());
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m0', 'Добрый день!'), msg('m1', 'Экспертиза — до 25 декабря'), msg('m2', 'Счёт выставлен')] } });
    await until(pi, () => document.body.innerText.includes('Счёт выставлен'));
    check('an update while a draft waits keeps the draft', await pi.evaluate(() => document.body.innerText.includes('Счёт выставлен') && document.querySelector('#chat textarea[name="text"]').value === 'Черновик вопроса'));

    // 3. While he types: nothing is swapped, the bar appears; leaving the field shows the news.
    await pi.focus('#chat textarea[name="text"]');
    await pi.keyboard.type(' — когда');
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m0', 'Добрый день!'), msg('m1', 'Экспертиза — до 25 декабря'), msg('m2', 'Счёт выставлен'), msg('m3', 'Протокол в «Встречах»')] } });
    await pi.waitForSelector('#cab-live-bar', { timeout: 4000 }).catch(() => {});
    check('while typing: the bar «Есть новое», the text not swapped', await pi.evaluate(() => !!document.getElementById('cab-live-bar') && !document.body.innerText.includes('Протокол в «Встречах»') && document.activeElement?.name === 'text'));
    await pi.screenshot({ path: path.join(shotDir, 'cab-live-2-bar.png') });
    await pi.click('#cab-live-bar');
    await until(pi, () => document.body.innerText.includes('Протокол в «Встречах»'));
    check('a click on the bar shows it, the typed text stays', await pi.evaluate(() => document.body.innerText.includes('Протокол в «Встречах»') && !document.getElementById('cab-live-bar') && document.querySelector('#chat textarea[name="text"]').value === 'Черновик вопроса — когда'));
    await pi.keyboard.type('?');
    check('the field keeps the focus and the caret — typing goes on', await pi.evaluate(() => document.querySelector('#chat textarea[name="text"]').value === 'Черновик вопроса — когда?'));

    // 4. A colleague writes on the phone → it is in Иван's chat at once; her page keeps working after the post.
    await pi.evaluate(() => document.activeElement.blur());
    await po.fill('#chat textarea[name="text"]', 'Согласовано с директором');
    await Promise.all([po.waitForNavigation(), po.click('#chat form.cf button[type=submit]')]);
    await until(pi, () => document.body.innerText.includes('Согласовано с директором'));
    check('a colleague\'s message comes to the other person at once', await pi.evaluate(() => document.body.innerText.includes('Согласовано с директором')));
    check('still not reloaded', !(await reloaded()));
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m0', 'Добрый день!'), msg('m4', 'Принято, спасибо')] } });
    await until(po, () => document.body.innerText.includes('Принято, спасибо'));
    check('the phone page is live too', await po.evaluate(() => document.body.innerText.includes('Принято, спасибо')));
    await po.screenshot({ path: path.join(shotDir, 'cab-live-3-phone.png') });
    // The chat scrolled up to an old message stays there when a new one comes.
    const long = Array.from({ length: 40 }, (_, k) => msg('h' + k, 'Сообщение ' + k));
    await api('PUT', '/projects/p1', { model: { ...base, chat: long } });
    await until(pi, () => document.body.innerText.includes('Сообщение 39'));
    await pi.evaluate(() => { document.querySelector('#chat .cl').scrollTop = -300; });
    const s0 = await pi.evaluate(() => document.querySelector('#chat .cl').scrollTop);
    await api('PUT', '/projects/p1', { model: { ...base, chat: [...long, msg('h40', 'Сообщение 40')] } });
    await until(pi, () => document.body.innerText.includes('Сообщение 40'));
    const s1 = await pi.evaluate(() => document.querySelector('#chat .cl').scrollTop);
    check('the chat scrolled up stays where it was', s0 < -100 && Math.abs(s1 - s0) < 4, `${s0} → ${s1}`);
    // 5. The login closed by the GIP → the page goes to the login screen by itself.
    await api('PATCH', `/customers/${olga.customer.id}`, { disabled: true });
    await api('PUT', '/projects/p1', { model: { ...base, chat: [msg('m5', 'ещё')] } });
    await po.waitForURL(/\/login/, { timeout: 8000 }).catch(() => {});
    check('a closed login goes to the login screen', /\/login/.test(po.url()), po.url());
    check('no page errors', errs.length === 0, errs.join(' | ').slice(0, 400));
  } catch (e) { check('live check ran', false, e.stack); }
  console.log(out.join('\n')); process.exitCode = out.some(l => l.startsWith('FAIL')) ? 1 : 0;
  await b.close(); s.server.closeAllConnections?.(); s.server.close();
})();
