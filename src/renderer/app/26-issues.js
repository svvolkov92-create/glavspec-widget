/* ---------- 4.50: «Выпуск» — an issue of a section: its files frozen with a number and a date, shown to the customer ---------- */
const issuesOf = t => (Array.isArray(t?.issues) ? t.issues : []);
// How a file of the card stands against the issues: in the last issue that has a file of this name, the same file
// («в выпуске № 2») or another one — then this is a newer version that has not been issued yet.
function issueTag(t, f) {
  const list = issuesOf(t);
  for (let i = list.length - 1; i >= 0; i--) {
    const same = (list[i].files || []).find(x => x.name === f.name);
    if (!same) continue;
    return same.id === f.id ? `<span class="chip tone-ok" title="Этот файл вошёл в выпуск № ${list[i].n} от ${fmtDate(list[i].date)}">в выпуске № ${list[i].n}</span>`
      : `<span class="chip tone-warn" title="В выпуске № ${list[i].n} был прежний файл с этим именем — этот ещё не выпущен">новая версия</span>`;
  }
  return '';
}
function issuesHtml(t) {
  if (!t?.id) return '';
  const list = issuesOf(t);
  const may = canEditFields() && (t.files || []).length;
  return `<div class="iss-box"><span class="lbl">Выпуски${list.length ? ` <span class="hint">${list.length}</span>` : ''}</span>
    ${list.length ? `<div class="iss-list">${list.slice().reverse().map(x => `<details class="iss-row"><summary><b>Выпуск № ${x.n}</b> <span class="hint">${fmtDate(x.date)} · ${(x.files || []).length} ${plural((x.files || []).length, 'файл', 'файла', 'файлов')}</span>${x.public ? ' <span class="chip tone-ok" title="Заказчик видит этот выпуск в кабинете (если проект опубликован)">в кабинете</span>' : ''}${x.note ? ` <span class="hint">— ${esc(x.note)}</span>` : ''}</summary>
      <div class="iss-files">${(x.files || []).map(f => `<button class="linkbtn" type="button" data-act="iss-open" data-fid="${esc(f.id)}" data-n="${x.n}">${esc(f.name)}</button>`).join('')}</div>
      ${canEditFields() ? `<button class="btn ghostbtn sm" type="button" data-act="iss-public" data-id="${esc(t.id)}" data-iid="${esc(x.id)}">${x.public ? 'Убрать из кабинета' : 'Показать в кабинете'}</button>` : ''}</details>`).join('')}</div>` : '<span class="hint">Выпусков ещё не было.</span>'}
    ${may ? `<button class="btn sm" type="button" data-act="iss-new" data-id="${esc(t.id)}" title="Зафиксировать файлы раздела под номером выпуска и показать их заказчику">Выпустить…</button>` : ''}</div>`;
}
function issueDialog(t) {
  const files = Array.isArray(t.files) ? t.files : [];
  if (!files.length) return toast('В карточке нет файлов — приложите их, потом выпускайте.', true);
  const n = Math.max(0, ...issuesOf(t).map(x => Number(x.n) || 0)) + 1;
  const p = projectOf(t);
  const { root, q, $$q = s => [...root.querySelectorAll(s)], close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="is-t" novalidate><h2 id="is-t">Выпуск № ${n} · ${esc(marksText(t))}</h2>
    <p class="hint">Файлы фиксируются как есть: следующие правки пойдут уже в новый выпуск.</p>
    <div class="f"><span class="lbl">Файлы выпуска</span><div class="iss-pick">${files.map(f => `<label class="chk"><input type="checkbox" name="is-f" value="${esc(f.id)}" checked> ${esc(f.name)} <span class="hint">${fileSize(f.size)}</span></label>`).join('')}</div></div>
    <div class="f"><label for="is-note">Что изменилось</label><input id="is-note" maxlength="500" placeholder="${n === 1 ? 'Первый выпуск' : 'Например: по замечаниям экспертизы, листы 3–7'}"></div>
    <label class="chk"><input type="checkbox" id="is-pub"${p?.cabinet !== false ? ' checked' : ''}> Показать заказчику в кабинете («Документация» → «Выпуски разделов»)</label>
    <div class="err" id="is-err" hidden></div>
    <div class="modal-f"><button class="btn primary" type="submit">Выпустить</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  q('#is-note').focus();
  q('form').addEventListener('submit', async e => {
    e.preventDefault();
    e.stopPropagation();
    const ids = new Set($$q('input[name="is-f"]:checked').map(i => i.value));
    if (!ids.size) return modalErr(root, '#is-err', 'Отметьте хотя бы один файл.');
    const cur = state.tasks.get(t.id) || t;
    const issue = { id: 'is' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), n, date: state.today, at: new Date().toISOString(), by: state.me?.id || '',
      note: q('#is-note').value.trim(), public: q('#is-pub').checked, files: (cur.files || []).filter(f => ids.has(f.id)).map(f => ({ id: f.id, name: f.name, size: f.size || 0, type: f.type || '' })) };
    close();
    if (await write(op.update('tasks', t.id, { issues: [...issuesOf(cur), issue].slice(-50) }), `${marksText(t)}: выпуск № ${n}${issue.public ? ' — заказчик увидит его в кабинете' : ''}`)) refreshTaskFiles();
  });
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'iss-new': ({ id }) => { const t = state.tasks.get(id); if (t) issueDialog(t); },
  'iss-open': ({ el }) => {
    const t = state.tasks.get(state.drawer?.id);
    const x = t && issuesOf(t).find(i => String(i.n) === el.dataset.n);
    if (t && x) openFile(t.projectId, el.dataset.fid, x.files || []);
  },
  'iss-public': async ({ id, el }) => {
    const t = state.tasks.get(id);
    if (!t) return;
    const list = issuesOf(t).map(x => (x.id === el.dataset.iid ? { ...x, public: !x.public } : x));
    const x = list.find(i => i.id === el.dataset.iid);
    if (await write(op.update('tasks', id, { issues: list }), `Выпуск № ${x?.n}: ${x?.public ? 'показан заказчику' : 'убран из кабинета'}`)) refreshTaskFiles();
  },
});
