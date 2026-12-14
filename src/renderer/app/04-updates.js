/* ---------- 4.42: automatic updates of the Пульт ---------- */
// The Сервер Пульта takes the signed releases from GitHub (server/update-hub.js). This part:
//   • downloads a newer signed Пульт in the background and keeps it (checked) — updAuto(), from renderRemote();
//   • says once «Пульт X скачан» with «Перезапустить»; otherwise it is installed at the next start (updAtStart());
//   • draws «Обновления» in the «Сервер Пульта» window: for everyone — the version; for the GIP — GitHub, «Выпустить
//     для всех», «Откатить», the server's own update.
let updState = { busy: false, triedFor: '', toldFor: '', at: 0 };

async function updAuto() {
  if (!api.updateFetch || updState.busy) return;
  const now = Date.now();
  if (now - updState.at < 60_000) return; // the status changes often: one look a minute is plenty
  updState.at = now;
  const info = await api.updateInfo().catch(() => null);
  const o = info?.offer;
  if (!o) return;
  if (info.staged?.version === o.version) return updTellReady(o.version);
  if (!o.sig) { // put by hand by the GIP — installed only after the person agrees (as before)
    if (loadLocal('updToldFor', '') !== o.version) { saveLocal('updToldFor', o.version); toast(`Есть новый Пульт ${o.version} — «Сервер» вверху → «Обновить»`); }
    return;
  }
  if (updState.triedFor === o.version) return; // a failed download is tried again only after a restart
  updState.busy = true; updState.triedFor = o.version;
  const r = await api.updateFetch().catch(e => ({ ok: false, message: e.message }));
  updState.busy = false;
  if (r?.ok) updTellReady(o.version);
  else console.warn('Обновление не скачалось:', r?.message);
}

function updTellReady(version) {
  if (updState.toldFor === version) return;
  updState.toldFor = version;
  toast(`Пульт ${version} скачан и проверен — установится при следующем запуске`, false, { label: 'Перезапустить сейчас', run: () => updApplyNow() });
}

async function updApplyNow(force = false) {
  toast('Устанавливаю обновление — Пульт перезапустится сам…');
  const r = await api.updateApply({ force });
  if (!r?.ok) toast(r?.message || 'Не получилось запустить установщик.', true);
}

// At the start: a kept installer newer than this Пульт is installed at once (the person was told «при следующем
// запуске»). Twice without success — no more by itself: the person decides.
async function updAtStart() {
  if (!api.updatePending) return;
  const p = await api.updatePending().catch(() => null);
  if (!p) return;
  if (p.failed) { toast(`Обновление ${p.version} не установилось уже дважды`, true, { label: 'Попробовать ещё раз', run: () => updApplyNow(true) }); return; }
  await updApplyNow();
}

/* ---------- the «Обновления» part of the «Сервер Пульта» window ---------- */
async function updSectionHtml() {
  const info = await api.updateInfo?.().catch(() => null);
  if (!info) return ''; // the web version is always as new as its server
  const gip = info.gip;
  const st = gip ? await api.serverCall('updStatus').catch(() => null) : null;
  const ver = v => `<b>${esc(v)}</b>`;
  let mine;
  // A kept installer older than the offered version does not count (a newer one is downloaded over it).
  if (info.staged && info.offer && newerVersion(info.offer.version, info.staged.version)) info.staged = null;
  if (info.staged && !info.staged.failed) mine = `<span class="chip tone-ok">Пульт ${esc(info.staged.version)} скачан</span> установится при следующем запуске <button class="btn primary sm" type="button" data-sv="upd-apply">Перезапустить сейчас</button>`;
  else if (info.staged?.failed) mine = `<span class="chip tone-bad">${esc(info.staged.version)} не установился</span> <button class="btn sm" type="button" data-sv="upd-apply" data-force="1">Попробовать ещё раз</button>`;
  else if (info.offer) mine = `<span class="chip tone-work">есть новая версия ${esc(info.offer.version)}</span>${info.offer.which === 'next' ? ' <span class="hint">(вы получаете её первым — остальным после «Выпустить для всех»)</span>' : ''} <button class="btn primary sm" type="button" data-sv="upd-run">Обновить</button>`;
  else mine = `<span class="hint">У вас Пульт ${esc(info.app)}${info.server ? ` · у всех ${esc(info.server.version)}` : ''} — обновлять нечего.</span>`;
  let html = `<h3>Обновления</h3><p>${mine}</p>
    <p class="hint">Пульт сам скачивает новую версию с сервера, проверяет подпись и ставит её при следующем запуске — без окон установщика. Данные не затрагиваются.</p>`;
  if (!gip) return html;
  if (!st?.ok) return `${html}<p class="hint">Автообновление появится после обновления Сервера Пульта до 1.15.</p>${updManualHtml()}`;
  const s = st, when = t => (t ? `${fmtDate(t.slice(0, 10))} ${t.slice(11, 16)}` : '—');
  const srv = s.server || {};
  html += `<div class="upd-gip">
    <p><b>GitHub</b> · ${s.token ? `<span class="chip tone-ok">подключён</span> <span class="hint">${esc(s.repo)} · проверено ${esc(when(s.lastCheck))}${s.latest?.tag ? ` · последний выпуск ${esc(s.latest.tag)}` : ''}</span>` : '<span class="chip tone-warn">не подключён</span> <span class="hint">сервер не знает о новых версиях</span>'}</p>
    ${s.lastError ? `<p class="err-inline">${esc(s.lastError)}</p>` : ''}
    <div class="row-in"><button class="btn sm" type="button" data-sv="upd-token">${s.token ? 'Заменить токен…' : 'Подключить GitHub…'}</button>${s.token ? '<button class="btn sm" type="button" data-sv="upd-check">Проверить сейчас</button><button class="btn ghostbtn sm" type="button" data-sv="upd-token-off">Отключить</button>' : ''}</div>
    <p>Пульт у всех: ${s.released ? ver(s.released.version) : '<span class="hint">не выложен</span>'}
      ${s.prev ? ` <button class="btn ghostbtn sm" type="button" data-sv="upd-rollback">Откатить на ${esc(s.prev.version)}</button>` : ''}</p>
    ${s.next ? `<p><span class="chip tone-work">ждёт выпуска ${esc(s.next.version)}</span> <span class="hint">у вас ставится первым — проверьте и выпустите</span> <button class="btn primary sm" type="button" data-sv="upd-release">Выпустить для всех</button></p>
      ${s.next.notes ? `<details class="upd-notes"><summary>Что нового в ${esc(s.next.version)}</summary><pre>${esc(s.next.notes)}</pre></details>` : ''}` : ''}
    <label class="chk"><input type="checkbox" data-sv-auto="release"${s.autoRelease ? ' checked' : ''}> Выпускать новые версии сразу всем (без проверки ГИПом)</label>
    <p>Сервер: ${ver(srv.version || '')}${srv.next ? ` · <span class="chip tone-work">доступен ${esc(srv.next.version)}</span> ${srv.request ? '<span class="hint">обновляется — сервер перезапустится на минуту</span>' : '<button class="btn sm" type="button" data-sv="upd-server">Обновить сервер сейчас</button>'}` : ''}</p>
    ${srv.last ? `<p class="hint">${srv.last.ok ? '' : icon('warn') + ' '}${esc(srv.last.message || '')} · ${esc(when(srv.last.at))}</p>` : ''}
    <label class="chk"><input type="checkbox" data-sv-auto="server"${s.autoServer ? ' checked' : ''}> Обновлять сервер ночью (в 03:30), с копией базы и возвратом при сбое</label>
  </div>${updManualHtml()}`;
  return html;
}

function updManualHtml() {
  return `<details class="upd-manual"><summary>Без GitHub: положить установщик вручную</summary>
    <p class="hint">Скачайте установщик (Pult.TANDEM_…_x64-setup.exe) и положите его на сервер — у всех появится «Обновить» (без подписи — каждый подтвердит сам).</p>
    <div class="row-in"><button class="btn sm" type="button" data-sv="upd-put">Положить новую версию на сервер…</button><span class="hint" id="sv-upd-st"></span></div></details>`;
}

// The buttons of the section; true — handled. `reopen` draws the window again.
async function updSectionClick(a, b, { err, busy, reopen }) {
  if (a === 'upd-apply') { await updApplyNow(b.dataset.force === '1'); return true; }
  if (a === 'upd-run') {
    const info = await api.updateInfo();
    const o = info?.offer;
    if (!o) return err('Обновления на сервере нет.'), true;
    if (!o.sig && !(await confirmBox(`Пульт ${o.version} положен на сервер вручную, без подписи выпуска. Установить его? Пульт закроется и откроется уже новым.`, 'Установить'))) return true;
    busy(b, true);
    const r = await api.updateFetch({ manual: !o.sig });
    if (!r?.ok) { busy(b, false); err(r?.message || 'Не получилось.'); return true; }
    await updApplyNow();
    busy(b, false);
    return true;
  }
  const call = async (name, ...args) => {
    busy(b, true);
    const r = await api.serverCall(name, ...args);
    busy(b, false);
    if (!r?.ok) { err(r?.message || 'Не получилось.'); toast(r?.message || 'Не получилось.', true); return null; }
    return r;
  };
  if (a === 'upd-token') {
    const t = (await askText('Токен GitHub для обновлений', 'Токен (github_pat_…): только чтение репозитория', 'github_pat_…', 255))?.trim();
    if (!t) return true;
    if (await call('updToken', t)) { toast('GitHub подключён — сервер проверит новые версии'); reopen(); }
    return true;
  }
  if (a === 'upd-token-off') { if ((await confirmBox('Отключить GitHub? Сервер перестанет сам узнавать о новых версиях.', 'Отключить')) && await call('updToken', '')) reopen(); return true; }
  if (a === 'upd-check') { const r = await call('updCheck'); if (r) { toast(r.lastError ? r.lastError : 'Проверено'); reopen(); } return true; }
  if (a === 'upd-release') {
    if (!(await confirmBox('Выпустить новую версию для всех? Пульты скачают её сами и поставят при следующем запуске.', 'Выпустить'))) return true;
    const r = await call('updRelease');
    if (r) { toast(`Пульт ${r.version} выпущен для всех`); reopen(); }
    return true;
  }
  if (a === 'upd-rollback') {
    if (!(await confirmBox('Вернуть всем прежнюю версию? Новая вернётся в «ждёт выпуска». Те, кто уже обновился, останутся на новой, пока не переустановят.', 'Откатить'))) return true;
    const r = await call('updRollback');
    if (r) { toast(`У всех снова ${r.version}`); reopen(); }
    return true;
  }
  if (a === 'upd-server') {
    if (!(await confirmBox('Обновить сервер сейчас? Он остановится примерно на минуту — Пульты подождут и продолжат сами. Перед обновлением делается копия базы; если новая версия не запустится, вернётся прежняя.', 'Обновить сервер'))) return true;
    const r = await call('updServerNow');
    if (r) { toast(`Сервер обновляется до ${r.version} — минуту без связи`); reopen(); }
    return true;
  }
  return false;
}

async function updAutoToggle(kind, on, err) {
  const r = await api.serverCall('updAuto', { [kind]: on });
  if (!r?.ok) err(r?.message || 'Не получилось.');
  else toast(kind === 'release' ? (on ? 'Новые версии сразу уходят всем' : 'Новые версии сначала у ГИПа') : (on ? 'Сервер будет обновляться ночью' : 'Ночное обновление сервера выключено'));
}
