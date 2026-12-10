// E-book d'ABP: es dibuixa a partir de les dades que porta a dins (<script id="abp-data">).
// Qui pot editar l'e-book (el míster) veu el botó «EDITAR»: hi pot posar i treure jugades, senyals, rols,
// responsabilitats i barrera, i en desar l'e-book es torna a publicar sol al mateix enllaç.
// Les jugadores (enllaç públic) no veuen mai el botó.
(() => {
const SKELETON = '__SKELETON__';
const CSS = document.getElementById('css').textContent;
const APP = document.getElementById('app').textContent;
let DATA = JSON.parse(document.getElementById('abp-data').textContent);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const up = (s) => esc(String(s ?? '').toUpperCase());
const src = (img) => (/^data:image\/(jpeg|png|webp);base64,/.test(img) ? img : 'img/' + encodeURIComponent(img));
const isDef = (d, cat) => d.defensive_cats.includes(cat);

function numbering(d) {
  const seen = {};
  return d.plays.map((p) => {
    seen[p.cat] = (seen[p.cat] || 0) + 1;
    const c = d.categories[p.cat] || { label: p.cat, code: p.cat };
    return isDef(d, p.cat) ? { label: c.label, code: c.code } : { label: `${c.label} ${seen[p.cat]}`, code: `${c.code}${seen[p.cat]}` };
  });
}

const LEGEND = `<div class="legend">
  <div><svg viewBox="0 0 60 16" aria-hidden="true"><path d="M2 8 H50" stroke="#fff" stroke-width="3"/><path d="M44 3 L52 8 L44 13" fill="none" stroke="#fff" stroke-width="3"/></svg><span><b>PILOTA</b> Línia blanca contínua: el camí de la pilota.</span></div>
  <div><svg viewBox="0 0 60 16" aria-hidden="true"><path d="M2 8 H50" stroke="#0b1846" stroke-width="3" stroke-dasharray="3 3"/><path d="M44 3 L52 8 L44 13" fill="none" stroke="#0b1846" stroke-width="3"/></svg><span><b>MOVIMENT</b> Línia de punts blau marí: on corre la jugadora.</span></div>
  <div><svg viewBox="0 0 60 30" aria-hidden="true"><circle cx="30" cy="15" r="12" fill="#fff" stroke="#0b1846" stroke-width="2"/><path d="M24 4 L30 10 L36 4" fill="none" stroke="#0b1846" stroke-width="3"/></svg><span><b>JUGADORA</b> Cada cercle és una de nosaltres.</span></div>
</div>`;

function pagesHtml(d) {
  const N = numbering(d);
  const out = [];
  out.push(`<section class="page cover" id="inici"><div class="in"><img src="escut.png" alt="Escut del CE Europa"><div class="k" style="margin-top:22px">FUTBOL FEMENÍ · 2a RFEF</div>
      <h1>LLIBRE<br><em>D'ABP</em></h1><div class="sub">ACCIONS A PILOTA ATURADA · 2026/27</div><button class="btn go" type="button" data-next>OBRE EL LLIBRE →</button></div></section>`);
  out.push(`<section class="page" id="com-llegir"><div class="in"><div class="k">ABANS DE COMENÇAR</div><h2>COM LLEGIR<br><em>ELS DIBUIXOS</em></h2>
      <p>Aquí tens totes les nostres jugades d'ABP: còrners i faltes laterals en atac, i com ens col·loquem en defensa. Cada jugada té un nom i una senyal: quan la llançadora la fa, totes sabem què toca. Passa les pàgines amb el dit i toca un dibuix per veure'l en gran.</p>${LEGEND}</div></section>`);
  const roles = d.roles.map((r) => `<div class="role "><div class="role-h"><span class="role-i" aria-hidden="true">${esc(r.icon)}</span><b>${up(r.name)}</b></div><p>${esc(r.what)}</p><div class="names">${r.players.map((p) => `<span>${up(p)}</span>`).join('')}</div></div>`).join('');
  out.push(`<section class="page" id="rols"><div class="in"><div class="k">QUI FA QUÈ</div><h2>ELS NOSTRES<br><em>ROLS</em></h2><div class="roles">${roles}</div></div></section>`);
  const sig = d.plays.map((p, i) => (p.signal == null || isDef(d, p.cat) ? '' : `<tr><td class="c">${esc(N[i].code)}</td><td class="n"><a href="#jugada-${i + 1}" data-go="jugada-${i + 1}">${up(p.name)}</a></td><td class="s">${esc(p.signal)}</td></tr>`)).join('');
  out.push(`<section class="page" id="senyals"><div class="in"><div class="k">LA CHULETA</div><h2>TOTES LES<br><em>SENYALS</em></h2>
      <table class="sig">${sig}</table><p class="hint">Toca el nom d'una jugada per anar-hi.</p></div></section>`);
  const resp = () => `<div class="resp "><div><div class="k">RESPONSABILITATS · REFERÈNCIES</div><table class="sig">${d.responsibilities.map(([a, b]) => `<tr><td class="c">${esc(a)}</td><td class="n">${up(b)}</td></tr>`).join('')}</table></div>`
    + `<div><div class="k">BARRERA · ORDRE A LES FALTES DIRECTES</div><ol class="barrera">${d.barrier.map((n, i) => `<li><span>${i + 1}</span>${up(n)}</li>`).join('')}</ol></div></div>`;
  d.sections.forEach((s, si) => {
    const plays = d.plays.map((p, i) => [i + 1, p]).filter(([, p]) => s.cats.includes(p.cat));
    const lis = plays.map(([k, p]) => `<li><a href="#jugada-${k}" data-go="jugada-${k}"><span>${esc(N[k - 1].code)}</span>${up(p.name)}</a></li>`).join('');
    out.push(`<section class="page sect" id="seccio-${si + 1}"><div class="big" aria-hidden="true">${esc(s.big)}</div><div class="in" style="padding-top:18vh"><div class="k">SECCIÓ ${si + 1}</div><h2>${esc(s.title)}<br><em>${esc(s.em)}</em></h2><ul>${lis}</ul></div></section>`);
    if (s.cats.includes('D')) out.push(`<section class="page" id="responsabilitats"><div class="in"><div class="k">ABP DEFENSIVA</div><h2>QUI DEFENSA<br><em>CADA ZONA</em></h2>${resp()}</div></section>`);
    plays.forEach(([k, p]) => {
      let box;
      if (isDef(d, p.cat)) {
        const rows = (d.positions[p.cat] || []).map((q) => `<li><b>${esc(q)}</b><span>${esc(d.position_meaning[q] || '')}${d.responsibility_of_position[q] ? `<em>${esc(d.responsibility_of_position[q])}</em>` : ''}</span></li>`).join('');
        box = `<div class="pos"><div class="k">POSICIONS</div><ul>${rows}</ul></div>`;
      } else {
        box = `<div class="signal"><div class="hand" aria-hidden="true">✋</div><div><div class="k">SENYAL</div><b>${up(p.signal || '—')}</b></div></div>`;
      }
      out.push(`<section class="page play" id="jugada-${k}"><div class="in"><div class="head"><div><div class="k">${esc(N[k - 1].label)}</div><h2>${up(p.name)}</h2></div><div class="num" aria-hidden="true">${esc(N[k - 1].code)}</div></div>
              <button class="dia" type="button" aria-label="Veure el dibuix de ${esc(p.name)} en gran"><img src="${src(p.img)}" alt="Dibuix de la jugada ${esc(p.name)}" loading="lazy" width="1600" height="1004"></button>
              ${box}</div></section>`);
    });
  });
  out.push(`<section class="page back" id="final"><div class="in"><img src="escut.png" alt=""><h2>JUNTES,<br><em>A PILOTA ATURADA</em></h2><p>Repassa les senyals abans de cada partit.</p><button class="btn" type="button" data-first>TORNAR A L'INICI</button></div></section>`);
  return out.join('');
}

/* ---------------- Lectura (pàgines, botons, zoom) ---------------- */
const book = document.getElementById('book');
book.innerHTML = pagesHtml(DATA);
let pages = [...book.querySelectorAll('.page')];
const prev = document.getElementById('prev'), next = document.getElementById('next'), count = document.getElementById('count'), bar = document.getElementById('bar');
let cur = 0;
const go = (i, smooth = true) => { i = Math.max(0, Math.min(pages.length - 1, i)); book.scrollTo({ left: i * book.clientWidth, behavior: smooth ? 'smooth' : 'auto' }); };
const update = () => {
  cur = Math.round(book.scrollLeft / Math.max(1, book.clientWidth));
  prev.disabled = cur === 0; next.disabled = cur === pages.length - 1;
  count.textContent = `${cur + 1} / ${pages.length}`; bar.style.width = `${((cur + 1) / pages.length) * 100}%`;
  const id = pages[cur].id; if (id && location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
};
let t; book.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(update, 60); });
prev.onclick = () => go(cur - 1); next.onclick = () => go(cur + 1);
document.getElementById('toc').onclick = () => go(pages.findIndex((p) => p.id === 'senyals'));
document.addEventListener('keydown', (e) => {
  if (document.querySelector('.ed')) return;
  if (document.querySelector('.zoom')) { if (e.key === 'Escape') closeZoom(); return; }
  if (e.key === 'ArrowRight') go(cur + 1); if (e.key === 'ArrowLeft') go(cur - 1);
});
document.addEventListener('click', (e) => {
  if (e.target.closest('.ed')) return;
  const a = e.target.closest('[data-go]'); if (a) { e.preventDefault(); go(pages.findIndex((p) => p.id === a.dataset.go)); return; }
  if (e.target.closest('[data-next]')) go(1); if (e.target.closest('[data-first]')) go(0);
  const d = e.target.closest('.dia'); if (d) openZoom(d.querySelector('img'));
});
function openZoom(img) {
  const z = document.createElement('div'); z.className = 'zoom'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', img.alt);
  const i = document.createElement('img'); i.src = img.src; i.alt = img.alt;
  const s = document.createElement('span'); s.textContent = 'TANCAR ✕';
  z.append(i, s); z.onclick = closeZoom; document.body.appendChild(z);
}
function closeZoom() { document.querySelector('.zoom')?.remove(); }
const fromHash = () => { const i = pages.findIndex((p) => '#' + p.id === location.hash); if (i >= 0) { go(i, false); setTimeout(update, 80); } };
window.addEventListener('hashchange', fromHash);
new ResizeObserver(() => go(cur, false)).observe(book);
fromHash(); update();

/* ---------------- Mode edició (només qui pot editar l'e-book) ---------------- */
const CATS = [['C', 'Còrner ofensiu'], ['F', 'Falta lateral'], ['D', 'Còrner defensiu'], ['E', 'Falta lateral defensiva']];
const DRAFT = 'abp-esborrany';
let artifact = null;

function pageDoc(d) {
  const json = JSON.stringify(d).replace(/</g, '\\u003c');
  return SKELETON + `<title>Llibre d'ABP</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style id="css">${CSS}</style>\n`
    + `<main class="book" id="book"></main>\n<nav class="nav" aria-label="Pàgines"><button id="prev" type="button" aria-label="Pàgina anterior">←</button>\n`
    + `<div class="mid"><button id="toc" type="button">SENYALS</button><span class="count" id="count">1 / 1</span><span class="bar" aria-hidden="true"><i id="bar"></i></span></div>\n`
    + `<button id="next" type="button" aria-label="Pàgina següent">→</button></nav>\n`
    + `<script type="application/json" id="abp-data">${json}<\/script>\n<script id="app">${APP}<\/script></body></html>`;
}

(async () => {
  try {
    for (let n = 0; !window.claude?.use && n < 30; n++) await new Promise((r) => setTimeout(r, 100));
    if (!window.claude?.use) return;
    const [a, user] = await Promise.all([claude.use('artifact'), claude.use('user')]);
    if (!a || !user || !(await user.canEdit())) return;
    artifact = a;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ed-open'; b.textContent = '✎ EDITAR';
    b.onclick = () => openEditor();
    document.body.appendChild(b);
    let draft = null;
    try { draft = sessionStorage.getItem(DRAFT); } catch { /* sense emmagatzematge */ }
    if (draft) openEditor(JSON.parse(draft), 'Tens canvis que no s’han desat. Revisa’ls i torna a tocar «Desa i publica».');
  } catch { /* sense mode edició */ }
})();

function readImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const w = Math.min(1600, im.naturalWidth), h = Math.round(im.naturalHeight * (w / im.naturalWidth));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(im, 0, 0, w, h);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}

function openEditor(start, notice) {
  const d = structuredClone(start || DATA);
  let tab = 'jugades';
  const ed = document.createElement('div');
  ed.className = 'ed'; ed.setAttribute('role', 'dialog'); ed.setAttribute('aria-label', 'Editar l’e-book');
  document.body.appendChild(ed);
  let msg = notice || '', msgKind = notice ? 'warn' : '';
  const say = (m, k = '') => { msg = m; msgKind = k; const el = ed.querySelector('.ed-msg'); if (el) { el.textContent = m; el.className = 'ed-msg ' + k; el.hidden = !m; } };

  function chips(list, key) {
    return `<div class="ed-chips">${list.map((n, i) => `<span>${esc(n)}<button type="button" data-act="chip-del" data-key="${key}" data-i="${i}" aria-label="Treure ${esc(n)}">×</button></span>`).join('')}
      <input type="text" placeholder="Escriu i prem Intro…" data-add="${key}" aria-label="Afegir"></div>`;
  }

  function render() {
    const N = numbering(d);
    let body = '';
    if (tab === 'jugades') {
      body = d.plays.map((p, i) => `<div class="ed-play">
        <button type="button" class="ed-thumb" data-act="img" data-i="${i}" title="Canvia el dibuix"><img src="${src(p.img)}" alt=""><span>Canvia el dibuix</span></button>
        <div class="ed-fields">
          <div class="ed-row"><b class="ed-code">${esc(N[i].code)}</b>
            <select data-f="cat" data-i="${i}" aria-label="Tipus">${CATS.map(([v, l]) => `<option value="${v}"${p.cat === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          <label>Nom<input type="text" data-f="name" data-i="${i}" value="${esc(p.name)}" maxlength="40"></label>
          ${isDef(d, p.cat) ? '<p class="ed-note">Les defensives mostren les posicions (pestanya «Defensa») en lloc de la senyal.</p>'
            : `<label>Senyal<input type="text" data-f="signal" data-i="${i}" value="${esc(p.signal ?? '')}" maxlength="40"></label>`}
          <div class="ed-row ed-btns">
            <button type="button" data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Pujar">↑</button>
            <button type="button" data-act="down" data-i="${i}" ${i === d.plays.length - 1 ? 'disabled' : ''} aria-label="Baixar">↓</button>
            <button type="button" class="ed-del" data-act="play-del" data-i="${i}">Treure</button>
          </div>
        </div></div>`).join('')
        + `<button type="button" class="ed-add" data-act="play-add">+ Afegir jugada (amb el dibuix)</button>`;
    } else if (tab === 'rols') {
      body = d.roles.map((r, i) => `<div class="ed-box">
        <div class="ed-row"><input class="ed-icon" type="text" data-r="icon" data-i="${i}" value="${esc(r.icon)}" aria-label="Icona" maxlength="4">
          <input type="text" data-r="name" data-i="${i}" value="${esc(r.name)}" aria-label="Nom del rol" maxlength="30">
          <button type="button" class="ed-del" data-act="role-del" data-i="${i}">Treure</button></div>
        <label>Què fan<input type="text" data-r="what" data-i="${i}" value="${esc(r.what)}" maxlength="120"></label>
        <span class="ed-lbl">Jugadores</span>${chips(r.players, 'role:' + i)}</div>`).join('')
        + `<button type="button" class="ed-add" data-act="role-add">+ Afegir rol</button>`;
    } else {
      const allPos = [...new Set([...(d.positions.D || []), ...(d.positions.E || [])])];
      body = `<div class="ed-box"><h3>Responsabilitats · referències</h3>
        ${d.responsibilities.map(([a, b], i) => `<div class="ed-row"><input type="text" data-resp="0" data-i="${i}" value="${esc(a)}" aria-label="Zona" maxlength="20" class="ed-short">
          <input type="text" data-resp="1" data-i="${i}" value="${esc(b)}" aria-label="Qui" maxlength="60">
          <button type="button" class="ed-del" data-act="resp-del" data-i="${i}">Treure</button></div>`).join('')}
        <button type="button" class="ed-add" data-act="resp-add">+ Afegir fila</button></div>
        <div class="ed-box"><h3>Barrera · ordre a les faltes directes</h3>
        ${d.barrier.map((n, i) => `<div class="ed-row"><b class="ed-code">${i + 1}</b><input type="text" data-bar data-i="${i}" value="${esc(n)}" aria-label="Jugadora ${i + 1}" maxlength="40">
          <button type="button" data-act="bar-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Pujar">↑</button>
          <button type="button" class="ed-del" data-act="bar-del" data-i="${i}">Treure</button></div>`).join('')}
        <button type="button" class="ed-add" data-act="bar-add">+ Afegir a la barrera</button></div>
        <div class="ed-box"><h3>Posicions del còrner defensiu</h3>${chips(d.positions.D || [], 'pos:D')}
        <h3>Posicions de la falta lateral defensiva</h3>${chips(d.positions.E || [], 'pos:E')}</div>
        <div class="ed-box"><h3>Què vol dir cada posició</h3>
        ${allPos.map((q) => `<div class="ed-pos"><b>${esc(q)}</b><label>Què fa<input type="text" data-mean="${esc(q)}" value="${esc(d.position_meaning[q] || '')}" maxlength="80"></label>
          <label>Qui hi va (opcional)<input type="text" data-who="${esc(q)}" value="${esc(d.responsibility_of_position[q] || '')}" maxlength="60"></label></div>`).join('')}</div>`;
    }
    ed.innerHTML = `<div class="ed-in">
      <header class="ed-h"><div><div class="k">MODE EDICIÓ · NOMÉS TU HO VEUS</div><h2>EDITAR L’<em>E-BOOK</em></h2></div>
        <button type="button" class="ed-x" data-act="close" aria-label="Tancar">✕</button></header>
      <div class="ed-tabs" role="tablist">${[['jugades', 'Jugades'], ['rols', 'Rols'], ['defensa', 'Defensa']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="ed-body">${body}</div></div>
      <footer class="ed-f"><p class="ed-msg ${msgKind}" ${msg ? '' : 'hidden'}>${esc(msg)}</p>
        <button type="button" class="ed-cancel" data-act="close">Descarta</button>
        <button type="button" class="btn ed-save" data-act="save">DESA I PUBLICA</button></footer>`;
  }

  const pick = () => new Promise((res) => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
    f.onchange = () => res(f.files?.[0] || null); f.click();
  });

  ed.addEventListener('input', (e) => {
    const el = e.target, i = +el.dataset.i;
    if (el.dataset.f === 'name' || el.dataset.f === 'signal') d.plays[i][el.dataset.f] = el.value;
    else if (el.dataset.r) d.roles[i][el.dataset.r] = el.value;
    else if (el.dataset.resp) d.responsibilities[i][+el.dataset.resp] = el.value;
    else if ('bar' in el.dataset) d.barrier[i] = el.value;
    else if (el.dataset.mean) d.position_meaning[el.dataset.mean] = el.value;
    else if (el.dataset.who) { if (el.value.trim()) d.responsibility_of_position[el.dataset.who] = el.value; else delete d.responsibility_of_position[el.dataset.who]; }
  });
  ed.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.f === 'cat') { const p = d.plays[+el.dataset.i]; p.cat = el.value; p.signal = isDef(d, p.cat) ? null : (p.signal || ''); render(); }
  });
  ed.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Enter' || !el.dataset.add) return;
    e.preventDefault();
    const v = el.value.trim(); if (!v) return;
    const [kind, x] = el.dataset.add.split(':');
    if (kind === 'role') d.roles[+x].players.push(v);
    else { (d.positions[x] ||= []).push(v.toUpperCase()); }
    render();
    ed.querySelector(`[data-add="${el.dataset.add}"]`)?.focus();
  });
  ed.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; render(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.dataset.i, act = b.dataset.act;
    const swap = (arr, a, c) => { [arr[a], arr[c]] = [arr[c], arr[a]]; };
    if (act === 'close') return close();
    if (act === 'save') return save();
    if (act === 'up') swap(d.plays, i, i - 1);
    else if (act === 'down') swap(d.plays, i, i + 1);
    else if (act === 'play-del') { if (!confirm(`Segur que vols treure «${d.plays[i].name}»?`)) return; d.plays.splice(i, 1); }
    else if (act === 'img' || act === 'play-add') {
      const f = await pick(); if (!f) return;
      let img; try { img = await readImage(f); } catch { say('No s’ha pogut llegir la imatge. Prova amb una foto JPG o PNG.', 'err'); return; }
      if (act === 'img') d.plays[i].img = img;
      else { d.plays.push({ cat: 'C', name: 'Jugada nova', signal: '', img }); say('Jugada afegida al final: posa-li el nom, el tipus i la senyal.', ''); }
    }
    else if (act === 'role-del') { if (!confirm(`Segur que vols treure el rol «${d.roles[i].name}»?`)) return; d.roles.splice(i, 1); }
    else if (act === 'role-add') d.roles.push({ name: 'Rol nou', icon: '⭐', what: '', players: [] });
    else if (act === 'chip-del') {
      const [kind, x] = b.dataset.key.split(':');
      if (kind === 'role') d.roles[+x].players.splice(i, 1); else d.positions[x].splice(i, 1);
    }
    else if (act === 'resp-del') d.responsibilities.splice(i, 1);
    else if (act === 'resp-add') d.responsibilities.push(['', '']);
    else if (act === 'bar-del') d.barrier.splice(i, 1);
    else if (act === 'bar-up') swap(d.barrier, i, i - 1);
    else if (act === 'bar-add') d.barrier.push('');
    render();
  });

  function close() {
    if (JSON.stringify(d) !== JSON.stringify(start || DATA) && !confirm('Tens canvis sense desar. Els vols descartar?')) return;
    try { sessionStorage.removeItem(DRAFT); } catch { /* res */ }
    ed.remove();
  }

  async function save() {
    d.plays.forEach((p) => { p.name = p.name.trim(); if (p.signal != null) p.signal = p.signal.trim(); });
    d.roles.forEach((r) => { r.name = r.name.trim(); r.what = r.what.trim(); });
    d.responsibilities = d.responsibilities.map(([a, b]) => [a.trim(), b.trim()]).filter(([a, b]) => a || b);
    d.barrier = d.barrier.map((n) => n.trim()).filter(Boolean);
    const bad = d.plays.findIndex((p) => !p.name || (!isDef(d, p.cat) && !p.signal));
    if (bad >= 0) { tab = 'jugades'; render(); say(`A la jugada ${bad + 1} li falta el nom o la senyal.`, 'err'); return; }
    if (d.roles.some((r) => !r.name)) { tab = 'rols'; render(); say('Hi ha un rol sense nom.', 'err'); return; }
    const btn = ed.querySelector('.ed-save'); btn.disabled = true; say('Publicant…');
    try { sessionStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* massa gran: no passa res */ }
    try {
      await artifact.publish(pageDoc(d));
      try { sessionStorage.removeItem(DRAFT); } catch { /* res */ }
      say('Publicat! L’e-book es torna a carregar amb els canvis.', 'ok');
    } catch (err) {
      btn.disabled = false;
      const c = err?.code;
      if (c === 'conflict') say('Hi havia una versió més nova de l’e-book. Es torna a carregar: els teus canvis es recuperaran sols.', 'warn');
      else if (c === 'not_writer' || c === 'not_granted' || c === 'consent_required' || c === 'capability_disabled' || c === 'not_declared') say('Des d’aquí no es pot desar. Obre l’e-book des de claude.ai amb el teu compte.', 'err');
      else if (c === 'too_large') say('L’e-book queda massa gran. Treu algun dibuix o fes-los més petits.', 'err');
      else if (c === 'rate_limited') say('Massa publicacions seguides. Espera un minut i torna-hi.', 'err');
      else say('No s’ha pogut publicar. Torna-ho a provar d’aquí a un moment.', 'err');
    }
  }
  render();
}
})();
