/* ---------- 4.58: the Gantt on paper — A3 or A4 landscape, the «Тандем» header, the legend ---------- */
function printGantt() {
  const { root, close } = openModal(`<div class="modal" role="dialog" aria-modal="true" aria-labelledby="gp-t"><h2 id="gp-t">Печать диаграммы</h2>
    <p class="hint">Печатается то, что видно сейчас: период, фильтр проекта, свёрнутые строки. Шапка — «ПМ «Тандем»», проект и дата. Можно сохранить в PDF через «Microsoft Print to PDF».</p>
    <div class="row-in"><button class="btn primary" type="button" data-sz="A3">А3 альбомом</button><button class="btn" type="button" data-sz="A4">А4 альбомом</button><button class="btn ghostbtn" type="button" data-m="close">Отмена</button></div></div>`);
  root.addEventListener('click', e => {
    const sz = e.target.closest('[data-sz]')?.dataset.sz;
    if (!sz) return;
    close();
    const p = state.projects.get(state.ganttFilter?.project || '');
    const head = document.createElement('div');
    head.id = 'print-head';
    head.innerHTML = `<img src="brand/tandem-logo.svg" alt=""><b>ПМ «Тандем»</b><span>${esc(p ? `${p.name}${p.code ? ' · ' + p.code : ''}` : 'Все проекты')} · график работ на ${fmtDate(state.today)}</span>`;
    document.body.append(head);
    const page = document.createElement('style');
    page.id = 'print-page';
    page.textContent = `@page { size: ${sz} landscape; margin: 8mm }`;
    document.head.append(page);
    document.body.classList.add('print-gantt');
    const done = () => { document.body.classList.remove('print-gantt'); head.remove(); page.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } finally { setTimeout(done, 1500); } }, 80);
  });
}
onAct({ 'g-print': () => { printGantt(); } });
