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

/* ---------------- Dorsals i «què em toca» ---------------- */
// Les xifres són les del document de dorsals del club (img/xifra-0.png … xifra-9.png).
const digits = (n) => String(n).replace(/\D/g, '').split('').map((c) => `<img src="img/xifra-${c}.png" alt="">`).join('');
const num = (n, cls = 'num-d') => `<span class="${cls}" role="img" aria-label="Dorsal ${esc(n)}">${digits(n)}</span>`;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
const rawTokens = (s) => String(s ?? '').split(/\s*(?:\/|,|\s+i\s+)\s*/).map((t) => t.trim()).filter(Boolean);
const tokens = (s) => rawTokens(s).map(norm).filter(Boolean);
const allNames = (d) => [...d.roles.flatMap((r) => r.players), ...d.responsibilities.map((r) => r[1]), ...Object.values(d.responsibility_of_position), ...d.barrier];
/** Les jugadores: primer les de la plantilla (amb dorsal), després els noms del llibre que no hi són. */
function people(d) {
  const sq = (d.squad || []).filter((p) => String(p.name || '').trim()).map((p) => ({ n: p.n ?? null, name: p.name.trim(), photo: p.photo || '', keys: [...new Set([norm(p.name), ...(p.aka || []).map(norm)].filter(Boolean))] }))
    .sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
  const known = new Set(sq.flatMap((p) => p.keys));
  const extra = new Map();
  allNames(d).forEach((raw) => rawTokens(raw).forEach((t) => { const k = norm(t); if (k && !known.has(k) && !extra.has(k)) extra.set(k, { n: null, name: t, keys: [k], extra: true }); }));
  return [...sq, ...[...extra.values()].sort((a, b) => a.keys[0].localeCompare(b.keys[0]))];
}
// Foto retallada de la jugadora (opcional): img/<fitxer> dins de l'e-book.
const face = (p, cls) => (p && /^[\w.-]+\.(webp|png|jpe?g)$/i.test(p.photo || '') ? `<img class="${cls}" src="img/${encodeURIComponent(p.photo)}" alt="" loading="lazy">` : '');
const matches = (p, s) => !!p && tokens(s).some((k) => p.keys.includes(k));
const ME_KEY = 'abp-jo';
const MOTION = !matchMedia('(prefers-reduced-motion: reduce)').matches;
// Repàs «abans del partit» (es pot amagar construint el llibre amb ABP_PREMATCH=off).
const PREMATCH = '__PREMATCH__' !== 'off';
let ME = '';
try { ME = localStorage.getItem(ME_KEY) || ''; } catch { /* sense emmagatzematge */ }
const meOf = (d) => people(d).find((p) => p.keys[0] === ME) || null;
// Cada posició del dibuix pot tenir més d'un dorsal (totes les que la poden fer). Sempre de menor a major:
// no es mostra mai qui és titular i qui no.
const nsOf = (x) => [...new Set((Array.isArray(x.ns) ? x.ns : x.n != null ? [x.n] : []).map(Number))].sort((a, b) => a - b);
const spotsOf = (p, n) => (n == null ? [] : (p.dorsals || []).filter((x) => nsOf(x).includes(+n)));
// Les jugadores només veuen el seu dorsal, a les posicions que pot fer; la resta no surt.
const myDorsalsHtml = (p, me) => (me && me.n != null ? (p.dorsals || []).filter((x) => nsOf(x).includes(+me.n)).map((x) => `<span class="dn me" style="left:${+x.x}%;top:${+x.y}%">${digits(me.n)}</span>`).join('') : '');
// Al mode edició (només el míster) es veuen tots.
// Al mode edició: un sol dorsal es veu tal qual; si una posició en té més, una bombolla amb quantes en té (la llista és a sota).
const dorsalsHtml = (p) => (p.dorsals || []).map((x, k) => { const ns = nsOf(x); return ns.length > 1 ? `<span class="dn cnt" data-k="${k}" style="left:${+x.x}%;top:${+x.y}%" title="${ns.join(', ')}">${ns.length}</span>` : `<span class="dn" data-k="${k}" style="left:${+x.x}%;top:${+x.y}%">${ns.map(digits).join('')}</span>`; }).join('');
const whoIn = (d, n) => (d.squad || []).find((q) => +q.n === +n)?.name || '';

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
  <div><svg viewBox="0 0 60 30" aria-hidden="true"><circle cx="30" cy="15" r="12" fill="#fff" stroke="#0b1846" stroke-width="2"/><path d="M24 4 L30 10 L36 4" fill="none" stroke="#0b1846" stroke-width="3"/></svg><span><b>JUGADORA</b> Cada cercle és una de nosaltres. El número és el dorsal de qui hi va.</span></div>
</div>`;

function mePage(d, N) {
  const ps = people(d), p = meOf(d);
  const opts = '<option value="">— Tria el teu nom —</option>' + ps.map((x) => `<option value="${esc(x.keys[0])}"${p && x.keys[0] === p.keys[0] ? ' selected' : ''}>${x.n != null ? esc(x.n) + ' · ' : ''}${esc(x.name)}</option>`).join('');
  let body;
  if (!ps.length) body = '<p>Encara no hi ha jugadores al llibre.</p>';
  else if (!p) body = '<p>Tria el teu nom: et diem quin rol tens, on defenses i et marquem el dorsal a cada dibuix on surts.</p>';
  else {
    const rs = d.roles.filter((r) => r.players.some((s) => matches(p, s)));
    const zones = new Map();
    d.responsibilities.forEach(([a, b]) => { if (matches(p, b)) zones.set(a, d.position_meaning[a] || ''); });
    Object.entries(d.responsibility_of_position).forEach(([q, s]) => { if (matches(p, s) && ![...zones.keys()].some((z) => norm(z) === norm(q))) zones.set(q, d.position_meaning[q] || ''); });
    const bar = d.barrier.findIndex((s) => matches(p, s));
    const plays = p.n == null ? [] : d.plays.map((pl, i) => [i, pl, spotsOf(pl, p.n)]).filter(([, , xs]) => xs.length);
    const sec = (k, html) => `<div class="me-sec"><div class="k">${k}</div>${html}</div>`;
    body = `<div class="me-card shine${p.photo ? ' has-ph' : ''}">${p.n != null ? num(p.n, 'me-num') : ''}<div><b>${up(p.name)}</b>${p.n != null ? `<span>DORSAL ${esc(p.n)}</span>` : ''}</div>${face(p, 'me-ph')}</div>`
      + sec('EL MEU ROL', rs.length ? `<div class="roles">${rs.map((r) => `<div class="role"><div class="role-h"><span class="role-i" aria-hidden="true">${esc(r.icon)}</span><b>${up(r.name)}</b></div><p>${esc(r.what)}</p></div>`).join('')}</div>` : '<p class="hint">Encara no tens cap rol assignat.</p>')
      + sec('A DEFENSA', zones.size || bar >= 0 ? `<ul class="me-list">${[...zones].map(([z, m]) => `<li><b>${esc(z)}</b><span>${esc(m)}</span></li>`).join('')}${bar >= 0 ? `<li><b>BARRERA ${bar + 1}</b><span>Ets la número ${bar + 1} de la barrera a les faltes directes.</span></li>` : ''}</ul>` : '<p class="hint">No tens cap zona ni posició fixa a defensa.</p>')
      + sec('JUGADES ON SURTS', plays.length ? `<ul class="me-plays">${plays.map(([i, pl, xs]) => `<li><a class="shine" href="#jugada-${i + 1}" data-go="jugada-${i + 1}"><span>${esc(N[i].code)}</span><div>${up(pl.name)}${xs.filter((x) => x.task).map((x) => `<small>${xs.length > 1 ? '· ' : ''}${esc(x.task)}</small>`).join('')}</div></a></li>`).join('')}</ul><p class="hint">Al dibuix, el teu dorsal brilla en daurat.</p>`
        : `<p class="hint">${p.n == null ? 'Encara no tens dorsal a la plantilla del llibre.' : 'Encara no surts amb el dorsal a cap dibuix.'}</p>`);
  }
  return `<section class="page" id="jo"><div class="in"><div class="k">NOMÉS PER A TU</div><h2>QUÈ EM<br><em>TOCA FER</em></h2>
    <label class="me-pick"><span>QUI ETS?</span><select id="me-sel">${opts}</select></label>${body}</div></section>`;
}

function pagesHtml(d) {
  const N = numbering(d);
  const me = meOf(d);
  const out = [];
  out.push(`<section class="page cover" id="inici"><canvas class="sparks" aria-hidden="true"></canvas><div class="in"><span class="crest"><img src="escut.png" alt="Escut del CE Europa"></span><div class="k" style="margin-top:22px">FUTBOL FEMENÍ · 2a RFEF</div>
      <h1>LLIBRE<br><em>D'ABP</em></h1><div class="sub">ACCIONS A PILOTA ATURADA · 2026/27</div>${me && me.n != null ? `<div class="cover-me shine${me.photo ? ' has-ph' : ''}">${face(me, 'cv-ph')}${num(me.n, 'me-num')}<div><span>AQUEST LLIBRE ÉS DE</span><b>${up(me.name)}</b></div></div>` : ''}<button class="btn go" type="button" data-next>OBRE EL LLIBRE →</button>${PREMATCH ? '<button class="btn-ghost" type="button" data-story>⚡ REPÀS ABANS DEL PARTIT</button>' : ''}</div></section>`);
  out.push(`<section class="page" id="com-llegir"><div class="in"><div class="k">ABANS DE COMENÇAR</div><h2>COM LLEGIR<br><em>ELS DIBUIXOS</em></h2>
      <p>Aquí tens totes les nostres jugades d'ABP: còrners i faltes laterals en atac, i com ens col·loquem en defensa. Cada jugada té un nom i una senyal: quan la llançadora la fa, totes sabem què toca. Passa les pàgines amb el dit i toca un dibuix per veure'l en gran.</p>${LEGEND}</div></section>`);
  out.push(mePage(d, N));
  const roles = d.roles.map((r) => `<div class="role shine"><div class="role-h"><span class="role-i" aria-hidden="true">${esc(r.icon)}</span><b>${up(r.name)}</b></div><p>${esc(r.what)}</p><div class="names">${r.players.map((p) => `<span${matches(me, p) ? ' class="me"' : ''}>${up(p)}</span>`).join('')}</div></div>`).join('');
  out.push(`<section class="page" id="rols"><div class="in"><div class="k">QUI FA QUÈ</div><h2>ELS NOSTRES<br><em>ROLS</em></h2><div class="roles">${roles}</div></div></section>`);
  const ix = d.plays.map((p, i) => `<a class="ix-card shine" href="#jugada-${i + 1}" data-go="jugada-${i + 1}"><span class="ix-img"><img src="${src(p.img)}" alt="" loading="lazy" width="400" height="251"><i>${esc(N[i].code)}</i>${me && spotsOf(p, me.n).length ? '<em>HI SURTS</em>' : ''}</span>
      <b>${up(p.name)}</b><small>${isDef(d, p.cat) ? 'Defensa' : '✋ ' + esc(p.signal || '—')}</small></a>`).join('');
  out.push(`<section class="page" id="senyals"><div class="in"><div class="k">L'ÍNDEX I LES SENYALS</div><h2>TOTES LES<br><em>JUGADES</em></h2>
      <div class="ix">${ix}</div><p class="hint">Toca una jugada per anar-hi.</p></div></section>`);
  const resp = () => `<div class="resp "><div><div class="k">RESPONSABILITATS · REFERÈNCIES</div><table class="sig">${d.responsibilities.map(([a, b]) => `<tr${matches(me, b) ? ' class="me"' : ''}><td class="c">${esc(a)}</td><td class="n">${up(b)}</td></tr>`).join('')}</table></div>`
    + `<div><div class="k">BARRERA · ORDRE A LES FALTES DIRECTES</div><ol class="barrera">${d.barrier.map((n, i) => `<li${matches(me, n) ? ' class="me"' : ''}><span>${i + 1}</span>${up(n)}</li>`).join('')}</ol></div></div>`;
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
        box = `<div class="signal shine"><div class="hand" aria-hidden="true">✋</div><div><div class="k">SENYAL</div><b>${up(p.signal || '—')}</b></div></div>`;
      }
      const mine = me ? spotsOf(p, me.n) : [];
      out.push(`<section class="page play" id="jugada-${k}"><div class="in"><div class="head"><div><div class="k">${esc(N[k - 1].label)}</div><h2>${up(p.name)}</h2></div><div class="num" aria-hidden="true">${esc(N[k - 1].code)}</div></div>
              <button class="dia${MOTION ? ' wait' : ''}" type="button" aria-label="Veure el dibuix de ${esc(p.name)} en gran"><img src="${src(p.img)}" alt="Dibuix de la jugada ${esc(p.name)}" loading="lazy" width="1600" height="1004">${myDorsalsHtml(p, me)}</button>
              ${box}
              ${mine.length ? `<div class="tasks shine"><div class="k">EL QUE POTS FER TU</div><div class="mine-h">${num(me.n, 'me-num sm')}<span>El teu dorsal brilla al dibuix${mine.length > 1 ? ` (${mine.length} posicions)` : ''}.</span></div>${mine.some((x) => x.task) ? `<ul>${mine.filter((x) => x.task).map((x) => `<li>${esc(x.task)}</li>`).join('')}</ul>` : ''}</div>`
                : me && me.n != null && (p.dorsals || []).length ? '<p class="hint">En aquesta jugada no tens cap posició assignada.</p>' : ''}</div></section>`);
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
const meBtn = document.getElementById('me'); if (meBtn) meBtn.onclick = () => go(pages.findIndex((p) => p.id === 'jo'));
book.addEventListener('change', (e) => {
  if (e.target.id !== 'me-sel') return;
  ME = e.target.value;
  try { if (ME) localStorage.setItem(ME_KEY, ME); else localStorage.removeItem(ME_KEY); } catch { /* res */ }
  const at = cur; book.innerHTML = pagesHtml(DATA); pages = [...book.querySelectorAll('.page')]; go(at, false); update();
  document.getElementById('me-sel')?.focus();
});
document.addEventListener('keydown', (e) => {
  if (document.querySelector('.ed') || e.target.closest?.('select, input')) return;
  if (document.querySelector('.story')) { if (e.key === 'Escape') closeStory(); if (e.key === 'ArrowRight') storyGo(1); if (e.key === 'ArrowLeft') storyGo(-1); return; }
  if (document.querySelector('.zoom')) { if (e.key === 'Escape') closeZoom(); return; }
  if (e.key === 'ArrowRight') go(cur + 1); if (e.key === 'ArrowLeft') go(cur - 1);
});
document.addEventListener('click', (e) => {
  if (e.target.closest('.ed') || e.target.closest('.story')) return;
  if (e.target.closest('[data-story]')) { openStory(); return; }
  const a = e.target.closest('[data-go]'); if (a) { e.preventDefault(); go(pages.findIndex((p) => p.id === a.dataset.go)); return; }
  if (e.target.closest('[data-next]')) go(1); if (e.target.closest('[data-first]')) go(0);
  const d = e.target.closest('.dia'); if (d) openZoom(d);
});
function openZoom(dia) {
  const img = dia.querySelector('img');
  const z = document.createElement('div'); z.className = 'zoom'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', img.alt);
  const w = document.createElement('div'); w.className = 'dz'; w.innerHTML = dia.innerHTML;
  const s = document.createElement('span'); s.textContent = 'TANCAR ✕';
  z.append(w, s); z.onclick = closeZoom; document.body.appendChild(z);
}
function closeZoom() { document.querySelector('.zoom')?.remove(); }
const fromHash = () => { const i = pages.findIndex((p) => '#' + p.id === location.hash); if (i >= 0) { go(i, false); setTimeout(update, 80); } };
window.addEventListener('hashchange', fromHash);
new ResizeObserver(() => go(cur, false)).observe(book);

// Passar pàgina com un llibre: la pàgina que marxa es doblega pel costat i s'enfosqueix una mica.
let raf = 0;
function curl() {
  raf = 0;
  const w = Math.max(1, book.clientWidth), x = book.scrollLeft;
  pages.forEach((pg, i) => {
    const t = (i * w - x) / w;
    if (Math.abs(t) >= 1 || Math.abs(t) < 0.001) { if (pg.style.transform) { pg.style.transform = ''; pg.style.filter = ''; } return; }
    pg.style.transformOrigin = t < 0 ? 'right center' : 'left center';
    pg.style.transform = `perspective(1400px) rotateY(${(t * 28).toFixed(2)}deg) scale(${(1 - Math.abs(t) * 0.06).toFixed(3)})`;
    pg.style.filter = `brightness(${(1 - Math.abs(t) * 0.45).toFixed(3)})`;
  });
}
if (MOTION) book.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(curl); }, { passive: true });

// Els dibuixos apareixen com si es dibuixessin, des del racó de la pilota, la primera vegada que es veuen.
let io = null;
function watchDrawings() {
  io?.disconnect();
  if (!MOTION || !('IntersectionObserver' in window)) { book.querySelectorAll('.dia.wait').forEach((d) => d.classList.remove('wait')); return; }
  io = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.intersectionRatio < 0.55) return;
    const d = e.target; io.unobserve(d);
    requestAnimationFrame(() => { d.classList.add('draw'); d.classList.remove('wait'); });
  }), { threshold: [0.55] });
  book.querySelectorAll('.dia.wait').forEach((d) => io.observe(d));
}
watchDrawings();
new MutationObserver(watchDrawings).observe(book, { childList: true });

// Brillantor daurada que segueix el dit (o el ratolí) per sobre de les targetes, com un cromo.
const shineAt = (e) => {
  const el = e.target.closest?.('.shine'); if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${((e.clientX - r.left) / r.width * 100).toFixed(1)}%`);
  el.style.setProperty('--my', `${((e.clientY - r.top) / r.height * 100).toFixed(1)}%`);
};
document.addEventListener('pointermove', shineAt, { passive: true });
document.addEventListener('pointerdown', (e) => { shineAt(e); const el = e.target.closest?.('.shine'); if (!el) return; el.classList.remove('sweep'); void el.offsetWidth; el.classList.add('sweep'); }, { passive: true });
document.addEventListener('animationend', (e) => { if (e.animationName === 'sweep') e.target.closest?.('.shine')?.classList.remove('sweep'); });
// Portada: partícules daurades que pugen a poc a poc, només mentre la portada es veu.
(() => {
  if (!MOTION) return;
  let cv = null, g = null, parts = [], on = false, last = 0;
  const seed = () => {
    cv = book.querySelector('.sparks'); if (!cv) return false;
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = r.width * dpr; cv.height = r.height * dpr; g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    parts = Array.from({ length: Math.round(Math.min(70, r.width * r.height / 9000)) }, () => ({ x: Math.random() * r.width, y: Math.random() * r.height, r: 0.6 + Math.random() * 2.2, v: 6 + Math.random() * 16, d: (Math.random() - 0.5) * 8, a: 0.25 + Math.random() * 0.6, p: Math.random() * 6.3 }));
    return true;
  };
  const frame = (t) => {
    if (!on) return;
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    const w = cv.clientWidth, h = cv.clientHeight; g.clearRect(0, 0, w, h);
    for (const q of parts) {
      q.y -= q.v * dt; q.x += Math.sin(t / 1600 + q.p) * q.d * dt; if (q.y < -6) { q.y = h + 6; q.x = Math.random() * w; }
      const tw = 0.55 + 0.45 * Math.sin(t / 700 + q.p * 3);
      g.beginPath(); g.fillStyle = `rgba(246,215,122,${(q.a * tw).toFixed(3)})`; g.shadowColor = 'rgba(246,215,122,.9)'; g.shadowBlur = q.r * 4; g.arc(q.x, q.y, q.r, 0, 6.283); g.fill();
    }
    requestAnimationFrame(frame);
  };
  const check = () => {
    const vis = cur === 0 && !document.hidden;
    if (vis && !on) { if (!cv || !cv.isConnected) if (!seed()) return; on = true; last = 0; requestAnimationFrame(frame); }
    else if (!vis) on = false;
  };
  book.addEventListener('scroll', () => setTimeout(check, 80), { passive: true });
  document.addEventListener('visibilitychange', check);
  new MutationObserver(() => { on = false; cv = null; check(); }).observe(book, { childList: true });
  new ResizeObserver(() => { if (cv) { on = false; seed(); check(); } }).observe(book);
  setTimeout(check, 50);
})();

/* ---------------- Benvinguda: la primera vegada, cada jugadora tria qui és ---------------- */
const SKIP_KEY = 'abp-jo-ara-no';
(() => {
  let skip = false;
  try { skip = !!localStorage.getItem(SKIP_KEY); } catch { /* sense emmagatzematge */ }
  const sq = people(DATA).filter((x) => !x.extra && x.n != null);
  if (ME || skip || !sq.length) return;
  const el = document.createElement('div'); el.className = 'welcome'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Qui ets?');
  el.innerHTML = `<div class="wl-in"><img class="wl-crest" src="escut.png" alt=""><div class="k">BENVINGUDA AL LLIBRE D'ABP</div><h2>QUI<br><em>ETS?</em></h2>
    <p>Toca el teu nom i el llibre serà teu: el teu dorsal a les jugades i el que et toca fer.</p>
    <div class="wl-grid${sq.some((x) => x.photo) ? ' cards' : ''}">${sq.map((x) => `<button type="button" class="wl-p shine" data-me="${esc(x.keys[0])}"><span class="wl-num" role="img" aria-label="Dorsal ${esc(x.n)}">${String(x.n).replace(/\D/g, '').split('').map((c) => `<i style="--m:url(img/xifra-${c}.png)"></i>`).join('')}</span>${face(x, 'wl-ph')}<b>${up(x.name)}</b></button>`).join('')}</div>
    <button type="button" class="wl-skip" data-me="">Ara no</button></div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-me]'); if (!b) return;
    const v = b.dataset.me;
    try { if (v) localStorage.setItem(ME_KEY, v); else localStorage.setItem(SKIP_KEY, '1'); } catch { /* res */ }
    if (v) { ME = v; book.innerHTML = pagesHtml(DATA); pages = [...book.querySelectorAll('.page')]; go(0, false); update(); }
    el.classList.add('out'); setTimeout(() => el.remove(), MOTION ? 450 : 0);
  });
})();

/* ---------------- Repàs abans del partit (com unes stories) ---------------- */
const STORY_MS = 6000;
let story = null;
function openStory() {
  const d = DATA, N = numbering(d), me = meOf(d);
  const items = d.plays.map((p, i) => ({ p, i }));
  const el = document.createElement('div'); el.className = 'story'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Repàs abans del partit');
  el.innerHTML = `<div class="st-bars">${items.map(() => '<i><b></b></i>').join('')}</div>
    <button class="st-x" type="button" aria-label="Tancar">✕</button><div class="st-body"></div>
    <button class="st-prev" type="button" aria-label="Anterior"></button><button class="st-next" type="button" aria-label="Següent"></button>`;
  document.body.appendChild(el);
  story = { el, items, k: 0, t0: 0, paused: 0, raf: 0, N, me, d };
  el.querySelector('.st-x').onclick = closeStory;
  el.querySelector('.st-prev').onclick = () => storyGo(-1);
  el.querySelector('.st-next').onclick = () => storyGo(1);
  const hold = (v) => () => { if (!story) return; if (v) story.paused = performance.now(); else if (story.paused) { story.t0 += performance.now() - story.paused; story.paused = 0; } };
  el.addEventListener('pointerdown', hold(true)); el.addEventListener('pointerup', hold(false)); el.addEventListener('pointercancel', hold(false));
  storyShow(0);
  story.raf = requestAnimationFrame(storyTick);
}
function storyShow(k) {
  const s = story; s.k = k; s.t0 = performance.now(); s.paused = 0;
  const { p, i } = s.items[k], N = s.N, me = s.me, d = s.d;
  const mine = me ? spotsOf(p, me.n) : [];
  s.el.querySelectorAll('.st-bars i').forEach((b, j) => { b.className = j < k ? 'done' : ''; b.firstChild.style.width = j < k ? '100%' : '0'; });
  s.el.querySelector('.st-body').innerHTML = `<div class="st-top"><span class="st-code">${esc(N[i].code)}</span><span class="k">${esc(N[i].label)}</span></div>
    <h2>${up(p.name)}</h2>
    <div class="st-dia dia"><img src="${src(p.img)}" alt="Dibuix de la jugada ${esc(p.name)}">${myDorsalsHtml(p, me)}</div>
    ${isDef(d, p.cat) ? '<div class="st-sig"><span>DEFENSA</span><b>MIRA LA TEVA POSICIÓ</b></div>' : `<div class="st-sig"><span>✋ SENYAL</span><b>${up(p.signal || '—')}</b></div>`}
    ${mine.length ? `<div class="st-me">${face(me, 'st-ph') || num(me.n, 'me-num sm')}<div>${mine.filter((x) => x.task).map((x) => `<b>${esc(x.task)}</b>`).join('') || '<b>Hi surts: mira el teu dorsal</b>'}</div></div>` : ''}`;
}
function storyTick(t) {
  const s = story; if (!s) return;
  const now = s.paused || t, f = Math.min(1, (now - s.t0) / STORY_MS);
  const bar = s.el.querySelectorAll('.st-bars i b')[s.k]; if (bar) bar.style.width = (f * 100).toFixed(1) + '%';
  if (f >= 1) { if (s.k + 1 < s.items.length) storyShow(s.k + 1); else { closeStory(); return; } }
  s.raf = requestAnimationFrame(storyTick);
}
function storyGo(dir) { const s = story; if (!s) return; const k = s.k + dir; if (k < 0) storyShow(0); else if (k >= s.items.length) closeStory(); else storyShow(k); }
function closeStory() { if (!story) return; cancelAnimationFrame(story.raf); story.el.remove(); story = null; }

fromHash(); update();

/* ---------------- Mode edició (només qui pot editar l'e-book) ---------------- */
const CATS = [['C', 'Còrner ofensiu'], ['F', 'Falta lateral'], ['D', 'Còrner defensiu'], ['E', 'Falta lateral defensiva']];
const DRAFT = 'abp-esborrany';
let artifact = null;

function pageDoc(d) {
  const json = JSON.stringify(d).replace(/</g, '\\u003c');
  return SKELETON + `<title>Llibre d'ABP</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style id="css">${CSS}</style>\n`
    + `<main class="book" id="book"></main>\n<nav class="nav" aria-label="Pàgines"><button id="prev" type="button" aria-label="Pàgina anterior">←</button>\n`
    + `<div class="mid"><button id="me" type="button">JO</button><button id="toc" type="button">ÍNDEX</button><span class="count" id="count">1 / 1</span><span class="bar" aria-hidden="true"><i id="bar"></i></span></div>\n`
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

/** Centre del cercle blanc més proper al lloc on s'ha tocat (x i y de 0 a 1). Si no n'hi ha, el lloc tocat. */
const pixCache = new Map();
async function snap(url, x, y) {
  try {
    let c = pixCache.get(url);
    if (!c) {
      const im = new Image(); im.src = url; await im.decode();
      const cv = document.createElement('canvas'); cv.width = 400; cv.height = Math.round(400 * im.naturalHeight / im.naturalWidth);
      const g = cv.getContext('2d'); g.drawImage(im, 0, 0, cv.width, cv.height);
      c = { w: cv.width, h: cv.height, px: g.getImageData(0, 0, cv.width, cv.height).data }; pixCache.set(url, c);
    }
    let cx = x * c.w, cy = y * c.h; const R = c.w * 0.034;
    for (let it = 0; it < 4; it++) {
      let sx = 0, sy = 0, k = 0;
      for (let yy = Math.floor(cy - R); yy <= cy + R; yy++) for (let xx = Math.floor(cx - R); xx <= cx + R; xx++) {
        if (xx < 0 || yy < 0 || xx >= c.w || yy >= c.h || (xx - cx) ** 2 + (yy - cy) ** 2 > R * R) continue;
        const o = (yy * c.w + xx) * 4;
        if (c.px[o] > 222 && c.px[o + 1] > 222 && c.px[o + 2] > 222) { sx += xx; sy += yy; k++; }
      }
      if (k < R * R * 0.9) return it ? [cx / c.w, cy / c.h] : [x, y];
      cx = sx / k; cy = sy / k;
    }
    return [cx / c.w, cy / c.h];
  } catch { return [x, y]; }
}

function openEditor(start, notice) {
  const d = structuredClone(start || DATA);
  d.squad ||= [];
  let tab = 'jugades';
  let placing = null, sel = null; // jugada on es posen dorsals i dorsal triat
  const ed = document.createElement('div');
  ed.className = 'ed'; ed.setAttribute('role', 'dialog'); ed.setAttribute('aria-label', 'Editar l’e-book');
  document.body.appendChild(ed);
  let msg = notice || '', msgKind = notice ? 'warn' : '';
  const say = (m, k = '') => { msg = m; msgKind = k; const el = ed.querySelector('.ed-msg'); if (el) { el.textContent = m; el.className = 'ed-msg ' + k; el.hidden = !m; } };

  function chips(list, key) {
    return `<div class="ed-chips">${list.map((n, i) => `<span>${esc(n)}<button type="button" data-act="chip-del" data-key="${key}" data-i="${i}" aria-label="Treure ${esc(n)}">×</button></span>`).join('')}
      <input type="text" placeholder="Escriu i prem Intro…" data-add="${key}" aria-label="Afegir"${key.startsWith('role') ? ' list="ed-names"' : ''}></div>`;
  }

  function render() {
    const N = numbering(d);
    let body = '';
    const sqNums = [...new Set(d.squad.map((x) => x.n).filter((n) => n != null))].sort((a, b) => a - b);
    if (placing != null) {
      const p = d.plays[placing]; p.dorsals ||= [];
      const used = new Set(p.dorsals.flatMap(nsOf));
      const who = (n) => whoIn(d, n);
      body = `<div class="ed-box"><div class="ed-row"><button type="button" data-act="place-done">← Tornar</button><b class="ed-code">${esc(N[placing].code)}</b><b>${up(p.name)}</b></div>
        <p class="ed-note"><b>1.</b> Tria el dorsal. <b>2.</b> Toca el cercle al dibuix (el número s'hi centra sol). Si toques un cercle que ja té dorsal, el nou s'hi <b>afegeix</b>: vol dir que aquesta posició la pot fer més d'una jugadora. <b>3.</b> A sota, escriu què es fa en aquesta posició.</p>
        <div class="ed-nums">${sqNums.map((n) => `<button type="button" data-act="pick-n" data-n="${n}" aria-pressed="${sel === n}"${used.has(n) ? ' class="used"' : ''} title="${esc(who(n))}">${n}</button>`).join('')}
          <label class="ed-other">${sqNums.length ? 'Un altre' : 'Dorsal'}<input type="number" min="0" max="99" inputmode="numeric" data-other value="${sel != null && !sqNums.includes(sel) ? sel : ''}"></label></div>
        ${sel != null ? `<p class="ed-note">Dorsal triat: <b>${sel}</b>${who(sel) ? ` · ${esc(who(sel))}` : ''}</p>` : ''}
        <div class="ed-place" data-place><img src="${src(p.img)}" alt="">${dorsalsHtml(p, null)}</div>
        ${p.dorsals.length ? `<h3>Què es fa a cada posició</h3><p class="ed-note">La × treu un dorsal d'aquesta posició.</p>${[...p.dorsals.keys()].sort((a, b) => (nsOf(p.dorsals[a])[0] ?? 999) - (nsOf(p.dorsals[b])[0] ?? 999)).map((k) => { const x = p.dorsals[k], ns = nsOf(x); return `<div class="ed-spot"><div class="ed-chips">${ns.map((n, j) => `<span>${esc(n)}${who(n) ? ' · ' + esc(who(n)) : ''}<button type="button" data-act="ns-del" data-k="${k}" data-j="${j}" aria-label="Treure el ${esc(n)}">×</button></span>`).join('')}</div>
          <div class="ed-task"><label>Feina<input type="text" data-task="${k}" value="${esc(x.task || '')}" placeholder="Ex.: Bloqueja la portera" maxlength="90"></label><button type="button" class="ed-del" data-act="dn-del" data-k="${k}" aria-label="Treure aquesta posició">✕</button></div></div>`; }).join('')}` : ''}
        <div class="ed-row"><button type="button" class="ed-del" data-act="place-clear" ${p.dorsals.length ? '' : 'disabled'}>Treure tots els dorsals d'aquesta jugada</button></div></div>`;
    } else if (tab === 'dorsals') {
      const extra = people(d).filter((x) => x.extra);
      body = `<div class="ed-box"><h3>Plantilla i dorsals</h3>
        <p class="ed-note">Posa el dorsal i el nom de cada jugadora. A «També la dius» escriu els altres noms amb què surt al llibre (rols, defensa, barrera), separats per comes. Així cada jugadora es troba a «Què em toca fer».</p>
        ${d.squad.map((x, i) => `<div class="ed-sq"><input type="number" min="0" max="99" inputmode="numeric" class="ed-n" data-sq="n" data-i="${i}" value="${x.n ?? ''}" aria-label="Dorsal">
          <input type="text" data-sq="name" data-i="${i}" value="${esc(x.name)}" placeholder="Nom" maxlength="40" aria-label="Nom">
          <input type="text" data-sq="aka" data-i="${i}" value="${esc((x.aka || []).join(', '))}" placeholder="També la dius…" maxlength="120" aria-label="Altres noms">
          <button type="button" class="ed-del" data-act="sq-del" data-i="${i}" aria-label="Treure">✕</button></div>`).join('')}
        <button type="button" class="ed-add" data-act="sq-add">+ Afegir jugadora</button></div>`
        + (extra.length ? `<div class="ed-box"><h3>Noms del llibre que no són a la plantilla</h3><p class="ed-note">Toca'n un per afegir-lo com a jugadora nova (després li poses el dorsal). Si és una que ja hi és amb un altre nom, escriu-lo a «També la dius».</p>
          <div class="ed-chips">${extra.map((x) => `<button type="button" class="ed-chipadd" data-act="sq-from" data-name="${esc(x.name)}">+ ${esc(x.name)}</button>`).join('')}</div></div>` : '');
    } else if (tab === 'jugades') {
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
            <button type="button" data-act="place" data-i="${i}">Dorsals${(p.dorsals || []).length ? ` (${(p.dorsals || []).flatMap(nsOf).length})` : ''}</button>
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
        + `<datalist id="ed-names">${people(d).map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>`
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
      <div class="ed-tabs" role="tablist">${[['jugades', 'Jugades'], ['dorsals', 'Dorsals'], ['rols', 'Rols'], ['defensa', 'Defensa']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k && placing == null}" data-tab="${k}">${l}</button>`).join('')}</div>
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
    else if (el.dataset.sq === 'n') d.squad[i].n = el.value === '' ? null : Math.max(0, Math.min(99, parseInt(el.value, 10) || 0));
    else if (el.dataset.sq === 'name') d.squad[i].name = el.value;
    else if (el.dataset.sq === 'aka') d.squad[i].aka = el.value.split(',').map((t) => t.trim()).filter(Boolean);
    else if (el.dataset.task != null && placing != null) d.plays[placing].dorsals[+el.dataset.task].task = el.value;
    else if ('other' in el.dataset) { sel = el.value === '' ? null : Math.max(0, Math.min(99, parseInt(el.value, 10) || 0)); ed.querySelectorAll('[data-act="pick-n"]').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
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
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; placing = null; render(); return; }
    const pl = e.target.closest('[data-place]');
    if (pl && placing != null) {
      const p = d.plays[placing];
      if (sel == null) { say('Primer tria quin dorsal vols posar.', 'warn'); return; }
      const r = pl.querySelector('img').getBoundingClientRect();
      let [x, y] = await snap(src(p.img), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      x = Math.round(Math.min(1, Math.max(0, x)) * 1000) / 10; y = Math.round(Math.min(1, Math.max(0, y)) * 1000) / 10;
      p.dorsals.forEach((q) => { if (!q.ns) { q.ns = nsOf(q); delete q.n; } });
      // Si es toca un cercle que ja té dorsal, el nou s'hi afegeix (més d'una jugadora pot fer aquesta posició).
      const near = p.dorsals.find((q) => Math.hypot((q.x - x) * r.width, (q.y - y) * r.height) / 100 < r.width * 0.03);
      if (near) { if (near.ns.includes(+sel)) { say(`El ${sel} ja és en aquesta posició.`, 'warn'); return; } near.ns = nsOf({ ns: [...near.ns, +sel] }); }
      else p.dorsals.push({ ns: [+sel], x, y });
      const used = new Set(p.dorsals.flatMap(nsOf));
      sel = sqNumsOf().find((n) => !used.has(n)) ?? null;
      say(''); render(); return;
    }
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
    else if (act === 'place') { placing = i; const used = new Set((d.plays[i].dorsals || []).flatMap(nsOf)); sel = sqNumsOf().find((n) => !used.has(n)) ?? null; say(''); }
    else if (act === 'place-done') { placing = null; tab = 'jugades'; }
    else if (act === 'pick-n') sel = +b.dataset.n;
    else if (act === 'dn-del') d.plays[placing].dorsals.splice(+b.dataset.k, 1);
    else if (act === 'ns-del') {
      const q = d.plays[placing].dorsals[+b.dataset.k], ns = nsOf(q);
      ns.splice(+b.dataset.j, 1); q.ns = ns; delete q.n;
      if (!ns.length) d.plays[placing].dorsals.splice(+b.dataset.k, 1);
    }
    else if (act === 'place-clear') { if (!confirm('Segur que vols treure tots els dorsals d’aquesta jugada?')) return; d.plays[placing].dorsals = []; }
    else if (act === 'sq-add') d.squad.push({ n: null, name: '', aka: [] });
    else if (act === 'sq-del') d.squad.splice(i, 1);
    else if (act === 'sq-from') d.squad.push({ n: null, name: b.dataset.name, aka: [] });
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

  function sqNumsOf() { return [...new Set(d.squad.map((x) => x.n).filter((n) => n != null))].sort((a, b) => a - b); }

  function close() {
    if (JSON.stringify(d) !== JSON.stringify(start || DATA) && !confirm('Tens canvis sense desar. Els vols descartar?')) return;
    try { sessionStorage.removeItem(DRAFT); } catch { /* res */ }
    ed.remove();
  }

  async function save() {
    d.plays.forEach((p) => { p.name = p.name.trim(); if (p.signal != null) p.signal = p.signal.trim(); p.dorsals = (p.dorsals || []).map((x) => { const o = { ns: nsOf(x), x: x.x, y: x.y }; const t = String(x.task || '').trim(); if (t) o.task = t; return o; }).filter((x) => x.ns.length); });
    d.roles.forEach((r) => { r.name = r.name.trim(); r.what = r.what.trim(); });
    d.responsibilities = d.responsibilities.map(([a, b]) => [a.trim(), b.trim()]).filter(([a, b]) => a || b);
    d.barrier = d.barrier.map((n) => n.trim()).filter(Boolean);
    d.squad = d.squad.map((x) => ({ n: x.n ?? null, name: String(x.name || '').trim(), aka: (x.aka || []).filter(Boolean), ...(x.photo ? { photo: x.photo } : {}) })).filter((x) => x.name || x.n != null);
    const nums = d.squad.map((x) => x.n).filter((n) => n != null);
    const dup = nums.find((n, k) => nums.indexOf(n) !== k);
    if (dup != null) { tab = 'dorsals'; placing = null; render(); say(`El dorsal ${dup} surt repetit a la plantilla.`, 'err'); return; }
    if (d.squad.some((x) => !x.name)) { tab = 'dorsals'; placing = null; render(); say('Hi ha un dorsal sense nom a la plantilla.', 'err'); return; }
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
