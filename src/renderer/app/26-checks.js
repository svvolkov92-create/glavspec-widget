/* ---------- 4.60: self-check of a section before review (idea 4) ---------- */
// Lists live in the collection `checklists` ({ key, items[] }) — one per section key (ОВ, ИОС4, КЖ…), kept by the GIP
// and chiefs. A card hands in with its ticks in `selfCheck` { items: [{ text, ok }], skip, by, at }; a point left
// unticked needs a reason, which the reviewer sees.
const checklistsArr = () => [...(state.checklists?.values() || [])].filter(c => !c.deletedAt);
function checklistFor(t) {
  if (!t) return null;
  const keys = [normKeyOf(t), ...sectionsOf(t).map(markKey)].filter(Boolean);
  for (const k of keys) { const c = checklistsArr().find(x => x.key === k); if (c) return c; }
  return null;
}
// What is ticked now: the draft of the open card, else what the card has saved (by the text of the point).
function scTicks(t) {
  const src = state.drawer?.id === t.id && state.draft?.selfCheck ? state.draft.selfCheck : t.selfCheck;
  return new Set((src?.items || []).filter(x => x.ok).map(x => x.text));
}
function scFrom(t, list, skip) {
  const ticks = scTicks(t);
  return { items: list.items.map(text => ({ text, ok: ticks.has(text) })), skip: String(skip || '').trim().slice(0, 1000), by: state.me?.id || '', at: new Date().toISOString() };
}
// In the card's title block: the list while the section is in work; the result for the one who checks it.
function selfCheckBox(t) {
  const list = checklistFor(t);
  const manage = A.canManageCatalog?.(state.me) ?? canEditFields();
  if (['review', 'done'].includes(t.status)) return t.selfCheck ? `<div class="sc-box sc-done">${scSummary(t.selfCheck)}</div>` : '';
  if (!['in_progress', 'rework', 'not_started'].includes(t.status)) return '';
  if (!list) {
    const k = normKeyOf(t);
    return manage && k ? `<div class="sc-none"><button class="linkbtn" type="button" data-act="sc-edit" data-key="${esc(k)}">＋ Список самопроверки для «${esc(k)}»</button></div>` : '';
  }
  const ticks = scTicks(t), done = list.items.filter(x => ticks.has(x)).length, all = done === list.items.length;
  return `<div class="sc-box" id="sc-box" data-id="${esc(t.id)}"><div class="sc-h"><b>Самопроверка перед сдачей</b><span class="sc-n">${done} из ${list.items.length}</span>
      ${manage ? `<button class="linkbtn" type="button" data-act="sc-edit" data-key="${esc(list.key)}">Изменить список</button>` : ''}</div>
    <div class="sc-prog"><i style="width:${Math.round((done / list.items.length) * 100)}%"></i></div>
    <div class="sc-items">${list.items.map((x, i) => `<label class="chk"><input type="checkbox" data-sc="${i}"${ticks.has(x) ? ' checked' : ''}> <span>${esc(x)}</span></label>`).join('')}</div>
    <div class="sc-skip"${all ? ' hidden' : ''}><input id="sc-skip" maxlength="1000" placeholder="Сдаёте без отметки — напишите почему (увидит проверяющий)" value="${esc(state.draft?.scSkip || '')}"></div></div>`;
}
function scSummary(sc) {
  const items = sc.items || [], ok = items.filter(x => x.ok).length, miss = items.filter(x => !x.ok);
  return `<div class="sc-h"><b>Самопроверка</b> <span class="chip ${miss.length ? 'tone-warn' : 'tone-ok'}">${ok} из ${items.length}</span></div>
    ${miss.length ? `<div class="sc-miss">Не отмечено: ${miss.map(x => `«${esc(x.text)}»`).join(', ')}${sc.skip ? `<br><span class="hint">Причина:</span> ${esc(sc.skip)}` : ''}</div>` : ''}`;
}
// For submitTask: the self-check to save, or an error that stops handing in.
function selfCheckOnSubmit(t, quick) {
  const list = checklistFor(t);
  if (!list) return {};
  const skip = $('#sc-skip')?.value || '';
  const sc = scFrom(t, list, skip);
  const changed = !!state.draft?.selfCheck;
  if (quick === 'submit') {
    if (sc.items.some(x => !x.ok) && !sc.skip) return { error: 'Отметьте все пункты самопроверки или напишите, почему какой-то пропущен.' };
    return { selfCheck: sc };
  }
  return changed ? { selfCheck: { ...sc, skip: '' } } : {};
}
// From the Kanban or a menu: a section with a list goes in through its card, where the list is.
function selfCheckBlocks(t) {
  const list = checklistFor(t);
  if (!list) return false;
  const ticks = new Set((t.selfCheck?.items || []).filter(x => x.ok).map(x => x.text));
  return list.items.some(x => !ticks.has(x));
}

document.addEventListener('change', e => {
  const i = e.target.dataset?.sc;
  if (i === undefined || !state.drawer?.id) return;
  const t = state.tasks.get(state.drawer.id), list = checklistFor(t);
  if (!t || !list) return;
  const ticks = scTicks(t);
  const text = list.items[Number(i)];
  if (e.target.checked) ticks.add(text); else ticks.delete(text);
  state.draft.selfCheck = { items: list.items.map(x => ({ text: x, ok: ticks.has(x) })) };
  const box = $('#sc-box'), done = list.items.filter(x => ticks.has(x)).length;
  box.querySelector('.sc-n').textContent = `${done} из ${list.items.length}`;
  box.querySelector('.sc-prog i').style.width = `${Math.round((done / list.items.length) * 100)}%`;
  box.querySelector('.sc-skip').hidden = done === list.items.length;
  scheduleTaskDraft?.({ target: e.target });
});

/* ---------- editing the lists ---------- */
function openCheckEditor(key) {
  const cur = checklistsArr().find(c => c.key === key);
  const { root, q, close } = openModal(`<form class="modal sc-modal" role="dialog" aria-modal="true" aria-labelledby="sc-t" novalidate>
    <h2 id="sc-t">Самопроверка · ${esc(cur ? keyTitle(key) : 'новый список')}</h2>
    <div class="f"><label for="sc-key">Раздел</label><input id="sc-key" value="${esc(key || '')}" maxlength="20" placeholder="ОВ, ИОС4, КЖ…"${cur ? ' readonly' : ''}>
      <span class="hint">Ключ раздела: для ПД — как в составе (АР, КР, ИОС4…), для РД — марка (ОВ, КЖ…).</span></div>
    <div class="f"><label for="sc-items">Пункты — по одному в строке</label><textarea id="sc-items" rows="10" placeholder="Расчёт теплопотерь приложен&#10;Спецификация сверена с планами&#10;Задание ЭОМ на нагрузки выдано">${esc((cur?.items || []).join('\n'))}</textarea></div>
    <p class="modal-err" role="alert" hidden></p>
    <div class="modal-f">${cur ? '<button class="btn ghostbtn danger" type="button" data-sc-del>Удалить список</button><span class="spacer"></span>' : ''}<button class="btn" type="button" data-m="cancel">Отмена</button><button class="btn primary" type="submit">Сохранить</button></div></form>`);
  root.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const k = markKey(q('#sc-key').value) || q('#sc-key').value.trim().toUpperCase();
    const items = q('#sc-items').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 40);
    const err = !k ? 'Укажите раздел.' : !items.length ? 'Добавьте хотя бы один пункт.' : !cur && checklistsArr().some(c => c.key === k) ? `Список для «${k}» уже есть.` : '';
    if (err) return modalErr(root, '.modal-err', err);
    close();
    await write(op.set('checklists', cur?.id || newId(), { key: k, items: items.map(x => x.slice(0, 200)), updatedAt: new Date().toISOString(), updatedBy: state.me?.id || '' }), `Самопроверка «${k}»: ${items.length} ${plural(items.length, 'пункт', 'пункта', 'пунктов')}`);
  });
  root.querySelector('[data-sc-del]')?.addEventListener('click', async () => { close(); await write(op.del('checklists', cur.id), `Список самопроверки «${key}» удалён`); });
}
function checksSectionHtml() {
  const manage = A.canManageCatalog?.(state.me) ?? canEditFields();
  if (!manage) return '';
  const list = checklistsArr().sort((a, b) => a.key.localeCompare(b.key, 'ru'));
  return `<section class="set-sec" data-sec-id="checks" data-sec-label="Самопроверка"><h3>Самопроверка разделов</h3>
    <p class="hint">Список пунктов, которые исполнитель отмечает перед «Сдать на проверку». Без отметок сдать можно только с причиной — её увидит проверяющий.</p>
    ${list.length ? `<div class="sc-list">${list.map(c => `<div class="sc-row"><b>${esc(keyTitle(c.key))}</b><span class="hint">${c.items.length} ${plural(c.items.length, 'пункт', 'пункта', 'пунктов')}</span><button class="btn ghostbtn sm" type="button" data-act="sc-edit" data-key="${esc(c.key)}">Изменить</button></div>`).join('')}</div>` : '<p class="hint">Списков пока нет.</p>'}
    <button class="btn sm" type="button" data-act="sc-edit" data-key="">＋ Список для раздела</button></section>`;
}

onAct({ 'sc-edit': ({ el }) => openCheckEditor(el.dataset.key || '') });
