import { BY_CODE } from './airports.js';
import * as L from './logic.js';
import { search } from './kiwi.js';
import { lastminute } from './lastminute.js';
import { edreams } from './edreams.js';
import { ryanair, onRyanair, officialSites } from './compagnie.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const eur = (n) => `€ ${Math.round(n).toLocaleString('it-IT')}`;
const fmtDay = (d) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const place = (c) => { const a = BY_CODE.get(c); return a ? `${a.city} ${c}` : c; };
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => iso(new Date());
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3800); }

// ---------- preferenze ----------
const old = store.get('form')?.sel?.from; // dalla prima versione dell'app
const prefs = store.get('prefs') || { homes: old?.main ? [old.main, ...(old.extra || [])].slice(0, 4).map((code) => ({ code, cost: 0 })) : [], bag: 'zaino', cabinCost: 50, holdCost: 80 };
let off = new Set(); // aeroporti esclusi solo per questa ricerca
const savePrefs = () => store.set('prefs', prefs);
const costPrefs = () => ({ bag: prefs.bag, cabinCost: prefs.cabinCost, holdCost: prefs.holdCost, ground: Object.fromEntries(prefs.homes.map((h) => [h.code, h.cost])) });

function drawHomes() {
  $('#homes').innerHTML = prefs.homes.map((h, i) => `<div class="home"><div><b>${esc(place(h.code))}</b>${i ? `<br><button type="button" class="link" style="height:auto;padding:4px 0;color:var(--brand);font-size:.88rem" data-main="${i}">Rendi abituale</button>` : '<br><span class="sub">Abituale</span>'}</div><div class="field"><label for="h${i}">Tragitto a/r €</label><input id="h${i}" data-cost="${i}" type="number" inputmode="decimal" min="0" max="2000" value="${h.cost || ''}" placeholder="0"></div><button type="button" data-del="${i}" aria-label="Togli ${esc(place(h.code))}">✕</button></div>`).join('');
  const near = prefs.homes.length && prefs.homes.length < 4 ? L.nearby(prefs.homes[0].code, 200, 6).filter((a) => !prefs.homes.some((h) => h.code === a.code)).slice(0, 4) : [];
  $('#suggest').innerHTML = near.length ? `<span class="mute">Vicini:</span>${near.map((a) => `<button type="button" class="chip" data-add="${a.code}">+ ${esc(a.city)} ${a.code}, ${a.km} km</button>`).join('')}` : '';
  $('#origins').innerHTML = prefs.homes.length ? prefs.homes.map((h) => `<button type="button" class="chip" data-origin="${h.code}" aria-pressed="${!off.has(h.code)}">${esc(place(h.code))}</button>`).join('') + '<button type="button" class="link" data-go="preferenze" style="padding:8px">Modifica</button>'
    : '<button type="button" class="second" data-go="preferenze">Scegli i tuoi aeroporti</button>';
}
function addHome(code) {
  if (prefs.homes.some((h) => h.code === code)) return;
  if (prefs.homes.length >= 4) return toast('Al massimo 4 aeroporti.');
  prefs.homes.push({ code, cost: 0 }); savePrefs(); drawHomes();
}
$('#preferenze').addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if (d.add) addHome(d.add);
  if (d.del) { prefs.homes.splice(+d.del, 1); savePrefs(); drawHomes(); }
  if (d.main) { prefs.homes.unshift(...prefs.homes.splice(+d.main, 1)); savePrefs(); drawHomes(); }
});
$('#preferenze').addEventListener('input', (e) => {
  const v = Math.min(2000, Math.max(0, +e.target.value || 0));
  if (e.target.dataset.cost) prefs.homes[+e.target.dataset.cost].cost = v;
  else if (e.target.id === 'bag') prefs.bag = e.target.value;
  else if (e.target.id === 'cabinCost' || e.target.id === 'holdCost') prefs[e.target.id] = Math.min(1000, v);
  else return;
  savePrefs();
});
$('#origins').addEventListener('click', (e) => {
  const c = e.target.closest('[data-origin]')?.dataset.origin; if (!c) return;
  if (off.has(c)) off.delete(c); else if (prefs.homes.length - off.size > 1) off.add(c); else return toast('Serve almeno un aeroporto di partenza.');
  drawHomes();
});

// ---------- navigazione ----------
function go(tab) {
  $$('main > section').forEach((s) => { s.hidden = s.id !== tab; });
  $$('.tabs button').forEach((b) => (b.dataset.go === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  scrollTo(0, 0);
  if (tab === 'avvisi') loadWatches();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });

// ---------- campi con suggerimenti ----------
function combo(id, find, pick) {
  const inp = $(`#${id}`), list = $(`#${id}-list`);
  let found = [];
  const show = (on) => { list.hidden = !on; inp.setAttribute('aria-expanded', on); };
  const choose = (x) => { show(false); pick(x); };
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('input', () => {
    found = find(inp.value);
    if (!found.length && /^[a-z]{3}$/i.test(inp.value.trim())) found = [{ label: inp.value.trim().toUpperCase(), sub: 'Usa questo codice aeroporto', codes: [inp.value.trim().toUpperCase()] }];
    list.innerHTML = found.map((x, i) => `<li><button type="button" data-i="${i}"><span>${esc(x.label)}<br><span class="sub">${esc(x.sub)}</span></span></button></li>`).join('');
    show(found.length > 0);
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show(false);
    if (e.key === 'ArrowDown' && !list.hidden) { e.preventDefault(); $('button', list).focus(); }
    if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); choose(found[0]); }
  });
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) choose(found[+b.dataset.i]); });
  inp.closest('.field').addEventListener('focusout', (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTimeout(() => show(false), 150); });
}
let dest = null; // { label, codes } oppure 'ANY'
function setDest(d) {
  dest = d;
  $('#to').value = d && d !== 'ANY' ? d.label : '';
  $('#to').disabled = d === 'ANY';
  $('#any').setAttribute('aria-pressed', d === 'ANY');
  save();
}
combo('to', L.searchPlaces, setDest);
combo('add', (v) => L.searchAirports(v).map((a) => ({ label: `${a.city}, ${a.name}`, sub: `${a.code}, ${a.country}`, codes: [a.code] })), (x) => { $('#add').value = ''; addHome(x.codes[0]); });
$('#any').onclick = () => setDest(dest === 'ANY' ? null : 'ANY');

// ---------- tappe ----------
let tour = [{ place: null, min: 2, max: 4 }, { place: null, min: 2, max: 4 }], free = true;
function drawTour() {
  $('#tour').innerHTML = tour.map((t, i) => `<div class="stop"><div class="field"><label for="st${i}">Tappa ${i + 1}</label><input id="st${i}" value="${esc(t.place?.label || '')}" placeholder="Città o codice" role="combobox" aria-expanded="false" aria-controls="st${i}-list"><ul id="st${i}-list" class="sugg" hidden></ul></div>
    <div class="field"><label for="mn${i}">Notti da</label><input id="mn${i}" data-t="${i}" data-k="min" type="number" inputmode="numeric" min="0" max="14" value="${t.min}"></div><div class="field"><label for="mx${i}">a</label><input id="mx${i}" data-t="${i}" data-k="max" type="number" inputmode="numeric" min="0" max="14" value="${t.max}"></div></div>`).join('')
    + `<div class="near">${tour.length < 3 ? '<button type="button" class="chip" id="moreStop">+ Terza tappa</button>' : '<button type="button" class="chip" id="lessStop">Togli la terza tappa</button>'}<button type="button" class="chip" id="freeOrder" aria-pressed="${free}">Prova anche altri ordini</button></div>`;
  tour.forEach((t, i) => combo(`st${i}`, L.searchPlaces, (x) => { t.place = x; $(`#st${i}`).value = x.label; save(); }));
  $('#moreStop')?.addEventListener('click', () => { tour.push({ place: null, min: 2, max: 4 }); drawTour(); save(); });
  $('#lessStop')?.addEventListener('click', () => { tour.pop(); drawTour(); save(); });
  $('#freeOrder').onclick = () => { free = !free; $('#freeOrder').setAttribute('aria-pressed', free); save(); };
}
$('#tour').addEventListener('input', (e) => { const { t, k } = e.target.dataset; if (t) tour[+t][k] = Math.min(14, Math.max(0, Math.round(+e.target.value) || 0)); });

// ---------- modulo ----------
const FIELDS = ['month', 'minNights', 'maxNights', 'out', 'ret', 'adults', 'stops', 'wkNights'];
const radio = (n) => $(`input[name=${n}]:checked`).value;
function save() { store.set('form2', { dest, tour, free, trip: radio('trip'), mode: radio('mode'), f: Object.fromEntries(FIELDS.map((k) => [k, $(`#${k}`).value])) }); }
function sync() {
  const trip = radio('trip');
  $('#wk').hidden = trip !== 'rt'; $('#wk').parentElement.classList.toggle('three', trip === 'rt');
  if (trip !== 'rt' && radio('mode') === 'weekend') $('input[value=flex]').checked = true;
  const mode = radio('mode'), wk = mode === 'weekend';
  $$('#form [data-rt]').forEach((e) => { e.hidden = trip !== 'rt' || (wk && 'nights' in e.dataset); });
  $$('#form [data-weekend]').forEach((e) => { e.hidden = !wk; });
  $$('#form [data-mode]').forEach((e) => { e.hidden = e.dataset.mode !== (wk ? 'flex' : mode); });
  $$('#form [data-single]').forEach((e) => { e.hidden = trip === 'tour'; });
  $$('#form [data-tour]').forEach((e) => { e.hidden = trip !== 'tour'; });
}
function init() {
  const m0 = today().slice(0, 7);
  $('#month').innerHTML = Array.from({ length: 11 }, (_, i) => { const m = L.shiftMonth(m0, i); return `<option value="${m}">${monthName(m)}</option>`; }).join('');
  $('#month').selectedIndex = 1;
  $('#out').min = $('#ret').min = today();
  const s = store.get('form2');
  if (s) {
    for (const k of FIELDS) {
      const el = $(`#${k}`), v = s.f?.[k];
      if (v == null || ((k === 'out' || k === 'ret') && v < today()) || (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === v))) continue;
      el.value = v;
    }
    for (const v of ['ow', 'tour']) if (s.trip === v) $(`input[value=${v}]`).checked = true;
    for (const v of ['weekend', 'exact']) if (s.mode === v) $(`input[value=${v}]`).checked = true;
    if (Array.isArray(s.tour) && s.tour.length > 1) tour = s.tour.slice(0, 3);
    if (s.free === false) free = false;
    if (s.dest === 'ANY' || s.dest?.codes) setDest(s.dest);
  }
  $('#bag').value = prefs.bag; $('#cabinCost').value = prefs.cabinCost; $('#holdCost').value = prefs.holdCost;
  drawHomes(); drawTour(); sync();
}
$('#form').addEventListener('change', (e) => { if (e.target.id === 'out' && $('#ret').value < e.target.value) $('#ret').value = L.addDays(e.target.value, 5); sync(); save(); });

$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!prefs.homes.length) { go('preferenze'); return toast('Scegli prima da quali aeroporti puoi partire.'); }
  const isTour = radio('trip') === 'tour';
  if (!isTour && dest !== 'ANY' && $('#to').value.trim() !== dest?.label) {
    const x = L.searchPlaces($('#to').value)[0];
    if (!x) return toast('Scegli la destinazione dalla lista, scrivi un codice di 3 lettere o tocca “Ovunque costi meno”.');
    setDest(x);
  }
  const q = { from: prefs.homes.map((h) => h.code).filter((c) => !off.has(c)), to: isTour ? [] : dest === 'ANY' ? 'ANY' : dest.codes.slice(0, 8), rt: radio('trip') === 'rt', adults: +$('#adults').value || 1, stops: $('#stops').value === '' ? null : +$('#stops').value };
  if (q.to !== 'ANY' && q.to.some((c) => q.from.includes(c))) return toast('Partenza e destinazione coincidono.');
  if (isTour) {
    for (const [i, t] of tour.entries()) {
      const v = $(`#st${i}`).value.trim();
      if (v !== t.place?.label) t.place = L.searchPlaces(v)[0] || (/^[a-z]{3}$/i.test(v) ? { label: v.toUpperCase(), codes: [v.toUpperCase()] } : null);
      if (!t.place) return toast(`Scegli la tappa ${i + 1}.`);
      if (t.min > t.max) return toast(`Tappa ${i + 1}: le notti minime superano le massime.`);
      if (t.place.codes.some((c) => q.from.includes(c))) return toast(`La tappa ${i + 1} coincide con la partenza.`);
      if (tour.slice(0, i).some((x) => x.place.codes.some((c) => t.place.codes.includes(c)))) return toast(`La tappa ${i + 1} è ripetuta.`);
    }
    q.tour = tour.map((t) => ({ label: t.place.label.split(',')[0], codes: t.place.codes, min: t.min, max: t.max })); q.free = free; q.rt = false;
    if (radio('mode') === 'exact') { q.out = $('#out').value; if (!q.out) return toast('Scegli la data di partenza.'); } else q.month = $('#month').value;
    save(); return huntTour(q);
  }
  if (radio('mode') === 'weekend') Object.assign(q, { month: $('#month').value, weekend: true, minNights: +$('#wkNights').value, maxNights: 3 });
  else if (radio('mode') === 'flex') {
    Object.assign(q, { month: $('#month').value, minNights: +$('#minNights').value || 0, maxNights: +$('#maxNights').value || 0 });
    if (q.rt && q.minNights > q.maxNights) return toast('Le notti minime superano le massime.');
  } else {
    Object.assign(q, { out: $('#out').value, ret: q.rt ? $('#ret').value : null });
    if (!q.out || (q.rt && !q.ret)) return toast('Scegli le date.');
    if (q.rt && q.ret < q.out) return toast('Il ritorno è prima dell’andata.');
  }
  save(); hunt(q);
});

// ---------- caccia ----------
let run = 0;
const cache = new Map(); // evita di ripetere la stessa ricerca per 10 minuti
async function cached(kind, args, fn) {
  const k = kind + JSON.stringify(args), c = cache.get(k);
  if (c && Date.now() - c.t < 6e5) return c.v;
  const v = await fn(); cache.set(k, { t: Date.now(), v }); return v;
}
const fromKiwi = (job) => cached('k', job.args, () => search(job.args));
const fromLm = (job, q) => cached('l', [job.c, q.adults, q.stops], () => lastminute(job.c, q));
const fromEd = (job, q) => cached('e', [job.c, q.adults], () => edreams(job.c, q, device));
const fromFr = (job, q) => cached('r', [job.f.id, q.adults], () => ryanair(job.f, q.adults));
const SECOND = { lm: fromLm, ed: fromEd, fr: fromFr };
/** Per ogni combinazione: lastminute, eDreams (solo le prime, passa dal nostro server) e il sito Ryanair se il volo è suo. */
function secondPass(checks, flights) {
  const seen = new Set();
  return [...checks.map((c) => ({ ...c, src: 'lm' })), ...checks.slice(0, 4).map((c) => ({ ...c, src: 'ed' })),
    ...flights.filter(({ f }) => onRyanair(f) && !seen.has(f.id) && seen.add(f.id)).slice(0, 8).map((x) => ({ ...x, src: 'fr' }))];
}
const crossState = (jobs, b) => {
  const miss = [...new Set(jobs.map((j) => j.src))].filter((k) => !b.results.some((r) => r.job.src === k));
  return miss.map((k) => ({ lm: 'lastminute.com', ed: 'eDreams', fr: 'il sito Ryanair' }[k]));
};
/** Esegue le ricerche quattro alla volta. Restituisce null se nel frattempo ne è partita un'altra. */
async function runAll(jobs, fn, mine, tick = () => {}, width = 4) {
  const queue = [...jobs], results = []; let failed = 0, done = 0, error;
  await Promise.all(Array.from({ length: width }, async () => {
    for (let job; mine === run && (job = queue.shift());) {
      try { results.push({ job, flights: await fn(job) }); } catch (e) { failed++; error = e; }
      if (mine === run) tick(++done);
    }
  }));
  return mine === run ? { results, failed, error } : null;
}
async function firstPass(jobs, mine, text) {
  const box = $('#results');
  box.innerHTML = `<div class="loading"><span id="step">${text}</span></div><progress max="${jobs.length}" value="0" aria-label="Avanzamento"></progress>`;
  box.scrollIntoView({ block: 'start' });
  const r = await runAll(jobs, fromKiwi, mine, (n) => { $('progress', box).value = n; $('#step').textContent = `Ricerca ${n} di ${jobs.length}…`; });
  if (r && !r.results.length) { box.innerHTML = `<div class="msg bad">${esc(r.error?.message || 'Nessuna ricerca possibile con queste date.')}</div>`; return null; }
  return r;
}
async function hunt(q) {
  const mine = ++run, jobs = L.plan(q, today()), a = await firstPass(jobs, mine, 'Confronto aeroporti e date…');
  if (!a) return;
  const first = L.judge(a.results, q, costPrefs()), checks = secondPass(L.toCheck(first).map((c) => ({ c, group: c.group })), [first.best, first.usual, first.alt, ...first.list.slice(0, 6)].filter(Boolean).map((f) => ({ f, group: f.group })));
  show(q, first, jobs.length, a.failed, checks.length ? 'wait' : '');
  $('#results').scrollIntoView({ block: 'start' });
  if (!checks.length) return;
  const b = await runAll(checks, (j) => SECOND[j.src](j, q), mine, () => {}, 6);
  if (b) show(q, L.judge([...a.results, ...b.results], q, costPrefs()), jobs.length, a.failed, crossState(checks, b));
}
async function huntTour(q) {
  const mine = ++run, p = costPrefs(), jobs = L.tourPlan(q, today()), a = await firstPass(jobs, mine, 'Confronto tratte, date e ordini…');
  if (!a) return;
  const first = L.solveTour(a.results, q, p, today());
  // Ricontrolla le tratte della soluzione migliore e di quella nell'ordine scelto.
  const seen = new Set(), legs = [first.best, first.fixed].filter(Boolean).flatMap((t) => t.legs.map((f, i) => ({ f, edge: `${i ? t.order[i - 1] : 'H'}>${t.order[i] ?? 'H'}` })))
    .map(({ f, edge }) => ({ f, edge, c: { from: f.out.legs[0].from, to: f.out.legs.at(-1).to, out: f.out.legs[0].dep.slice(0, 10), ret: null } }))
    .filter((j) => { const k = JSON.stringify(j.c); return !seen.has(k) && seen.add(k); });
  const checks = secondPass(legs.map(({ edge, c }) => ({ edge, c })), legs.map(({ f, edge }) => ({ f, edge })));
  showTour(q, first, jobs.length, a.failed, checks.length ? 'wait' : '');
  $('#results').scrollIntoView({ block: 'start' });
  if (!checks.length) return;
  const b = await runAll(checks, (j) => SECOND[j.src](j, q), mine, () => {}, 6);
  if (b) showTour(q, L.solveTour([...a.results, ...b.results], q, p, today()), jobs.length, a.failed, crossState(checks, b));
}
const crossNote = (x) => (x === 'wait' ? '<p class="hint" role="status">Ricontrollo i prezzi migliori su lastminute.com, eDreams e siti delle compagnie…</p>' : x?.length ? `<div class="msg warn">${plural(x.length, 'Fonte che non ha', 'Fonti che non hanno')} risposto: ${esc(x.join(', '))}. Il confronto usa le altre.</div>` : '');
/** Quanto costa lo stesso volo sull'altro sito. */
const offersNote = (f) => { const m = f.offers.find((o) => o.member); return (f.offers.length > 1 ? `Stesso volo: ${f.offers.map((o) => `${eur(o.price)} su ${o.source}`).join(', ')}.` : `Prezzo di ${f.offers[0].source}.`) + (m ? ` Con l’abbonamento a pagamento eDreams Prime: ${eur(m.member)}.` : ''); };
const failNote = (n) => (n ? `<div class="msg warn">${plural(n, 'ricerca non ha', 'ricerche non hanno')} risposto: potrebbe esserci di meglio. Riprova tra poco.</div>` : '');
const groundNote = () => (prefs.homes.length > 1 && !prefs.homes.some((h) => h.cost) ? '<div class="msg warn">Non hai indicato quanto spendi per raggiungere gli aeroporti: il confronto tra loro è incompleto. <button type="button" class="link" data-go="preferenze" style="padding:4px 0">Aggiungi i costi</button></div>' : '');

const dates = (f) => `${fmtDay(f.out.legs[0].dep)}${f.back ? ` – ${fmtDay(f.back.legs[0].dep)}` : ''}`;
const nights = (f) => (f.back ? plural(L.nightsBetween(f.out.legs.at(-1).arr, f.back.legs[0].dep), 'notte', 'notti') : 'solo andata');
const lineOf = (l) => {
  const a = l.legs[0], z = l.legs.at(-1), n = L.nightsBetween(a.dep, z.arr);
  return `<div class="line"><span><b>${esc(a.dep.slice(11, 16))}</b><small>${esc(a.from)}</small></span><span class="path">${'<i></i>'.repeat(l.stops)}</span><span><b>${esc(z.arr.slice(11, 16))}${n > 0 ? `<sup>+${n}</sup>` : ''}</b><small>${esc(z.to)}</small></span></div>
  <div class="sub">${esc([...new Set(l.legs.map((x) => x.airline))].join(' + '))} · ${L.dur(l.duration)} · ${l.layovers.length ? `scalo a ${esc(l.layovers.map((x) => `${x.at} ${L.dur(x.minutes)}`).join(', '))}` : l.stops ? plural(l.stops, 'scalo', 'scali') : 'diretto'}</div>`;
};
const split = (c) => [`biglietto ${eur(c.ticket)}`, c.bag && `bagaglio ${eur(c.bag)} (stima)`, c.ground && `tragitto ${eur(c.ground)}`].filter(Boolean).join(' + ');
function card(f, q) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'fl';
  b.innerHTML = `<div class="row"><b>${q.to === 'ANY' ? `${esc(f.city)}, ${esc(f.country)}` : esc(dates(f))}</b><span class="price">${eur(f.cost.total)}</span></div><div class="sub">${q.to === 'ANY' ? `${esc(dates(f))}, ` : ''}${nights(f)}; ${split(f.cost)}</div>${lineOf(f.out)}${f.back ? lineOf(f.back) : ''}`;
  b.onclick = () => detail(f, q);
  return b;
}
function show(q, r, searches, failed, cross) {
  const box = $('#results'), w = document.createElement('div');
  if (!r.best) {
    w.innerHTML = `<div class="msg warn">Nessun volo trovato con queste richieste.${r.alt ? '' : ' Prova più scali, più notti, un altro mese o altri aeroporti di partenza.'}</div>`;
    if (r.alt) { w.insertAdjacentHTML('beforeend', '<h2>Cambiando le date</h2>'); w.append(card(r.alt, q)); }
    return box.replaceChildren(w);
  }
  const f = r.best, home = q.from[0], a = f.out.legs[0].from, back = f.back?.legs.at(-1).to;
  const who = q.adults === 1 ? '1 persona' : `${q.adults} persone`;
  const why = r.usual == null ? (q.to === 'ANY' ? '' : `Da ${place(home)} non ho trovato voli: non c’è un prezzo di confronto.`)
    : r.saving > 0 ? `Risparmi <b>${eur(r.saving)}</b> rispetto alla soluzione migliore da ${esc(place(home))}${q.month ? ' nello stesso mese' : ' nelle stesse date'} (${eur(r.usual.cost.total)}), tutto compreso.`
      : `Partire da ${esc(place(home))} è già la scelta migliore: gli altri aeroporti non convengono.`;
  w.innerHTML = `<div class="verdict"><h2>${q.to === 'ANY' ? `${esc(f.city)}, ${esc(f.country)}` : `Parti da ${esc(place(a))}`}</h2><div class="sub">${esc(dates(f))}, ${nights(f)}${back && back !== a ? `, rientro a ${esc(place(back))}` : ''}</div>
      <div class="big" style="margin-top:8px">${eur(f.cost.total)}</div><div class="split">${split(f.cost)}, totale per ${who}<br>${esc(offersNote(f))}</div>
      ${why ? `<div class="msg ${r.usual ? 'ok' : 'warn'}">${why}</div>` : ''}<button type="button" class="primary" id="open">Controlla e prenota</button></div>
    ${crossNote(cross)}${groundNote()}${failNote(failed)}
    <div id="alt"></div><h2>${q.to === 'ANY' ? 'Le mete più economiche' : 'Le altre soluzioni'}</h2><div id="list"></div><div id="weeks"></div>
    <div class="stack"><button type="button" class="second" id="watch">Avvisami se scende</button></div><p class="hint">Confrontate ${plural(searches - failed, 'ricerca', 'ricerche')} in tempo reale. I prezzi possono cambiare fino al pagamento.</p>`;
  $('#open', w).onclick = () => detail(f, q);
  if (r.alt) {
    const d = f.cost.total - r.alt.cost.total;
    $('#alt', w).innerHTML = `<h2>${q.month ? 'Se cambi mese' : 'Se sposti le date'} risparmi altri ${eur(d)}</h2>`;
    $('#alt', w).append(card(r.alt, q));
  }
  const rest = r.list.filter((x) => x !== f);
  let n = 6;
  const draw = () => {
    $('#list', w).replaceChildren(...rest.slice(0, n).map((x) => card(x, q)));
    if (rest.length > n) { const b = document.createElement('button'); b.className = 'second'; b.type = 'button'; b.textContent = `Mostra altre ${rest.length - n}`; b.onclick = () => { n = rest.length; draw(); }; $('#list', w).append(b); }
    if (!rest.length) $('#list', w).innerHTML = '<p class="sub">Nessun’altra soluzione.</p>';
  };
  draw();
  const wk = r.weeks.filter((x) => x.best != null);
  if (wk.length > 1) {
    const max = Math.max(...wk.map((x) => x.best)), s = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    $('#weeks', w).innerHTML = `<div class="card" style="margin-top:14px"><h3>Quando conviene partire</h3><div class="bars">${r.weeks.map((x) => `<div><span>${s(x.from).split(' ')[0]}–${s(x.to)}</span>${x.best == null ? '<span class="mute">nessun volo</span><span></span>' : `<i style="width:${Math.max(3, (x.best / max) * 100)}%"></i><span>${eur(x.best)}</span>`}</div>`).join('')}</div><p class="sub">Costo reale più basso per periodo di partenza.</p></div>`;
  }
  $('#watch', w).onclick = () => watchSheet(q, (f.offers.find((o) => o.source === 'Kiwi.com') || f).cost.total);
  box.replaceChildren(w);
}

// ---------- risultati a più tappe ----------
const route = (q, t) => t.order.map((i) => q.tour[i].label).join(' → ');
const tourDates = (t) => `${fmtDay(t.legs[0].out.legs[0].dep)} – ${fmtDay(t.legs.at(-1).out.legs.at(-1).arr)}`;
const tourLegs = (t) => t.legs.map((f) => { const a = f.out.legs[0], z = f.out.legs.at(-1); return `<div class="row leg"><span><b>${esc(a.from)} → ${esc(z.to)}</b> <span class="sub">${esc(fmtDay(a.dep))} ${esc(a.dep.slice(11, 16))}–${esc(z.arr.slice(11, 16))}, ${esc(f.airlines.join(' + '))}${f.out.stops ? `, ${plural(f.out.stops, 'scalo', 'scali')}` : ''}</span></span><span>${eur(f.price)}</span></div>`; }).join('');
function tourCard(q, t) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'fl';
  b.innerHTML = `<div class="row"><b>${esc(route(q, t))}</b><span class="price">${eur(t.cost.total)}</span></div><div class="sub">${esc(tourDates(t))}; ${split(t.cost)}</div>${tourLegs(t)}`;
  b.onclick = () => tourDetail(q, t); return b;
}
function showTour(q, r, searches, failed, cross) {
  const box = $('#results'), w = document.createElement('div'), t = r.best;
  if (!t) { w.innerHTML = `${failNote(failed)}<div class="msg warn">Nessuna combinazione trovata. Allarga le notti, consenti più scali o cambia periodo.</div>`; return box.replaceChildren(w); }
  const save = r.fixed ? r.fixed.cost.total - t.cost.total : null, asked = q.tour.map((x) => x.label).join(' → ');
  const why = t.fixed ? (q.free ? 'L’ordine che hai scelto è già il più economico.' : '') : save > 0 ? `Cambiando l’ordine delle tappe risparmi <b>${eur(save)}</b> rispetto a ${esc(asked)} (${eur(r.fixed.cost.total)}).` : save == null ? `Nell’ordine ${esc(asked)} non ho trovato combinazioni.` : '';
  w.innerHTML = `<div class="verdict"><h2>${esc(route(q, t))}</h2><div class="sub">${esc(tourDates(t))}, da ${esc(place(t.legs[0].out.legs[0].from))} e rientro a ${esc(place(t.legs.at(-1).out.legs.at(-1).to))}</div>
    <div class="big" style="margin-top:8px">${eur(t.cost.total)}</div><div class="split">${split(t.cost)}, totale per ${plural(q.adults, 'persona', 'persone')}</div>${tourLegs(t)}
    ${why ? `<div class="msg ${save == null ? 'warn' : 'ok'}">${why}</div>` : ''}${L.airportChanges(t).map((x) => `<div class="msg warn">${esc(x.title)}: lo spostamento non è nel totale.</div>`).join('')}<button type="button" class="primary" id="open">Controlla e prenota</button></div>
    ${crossNote(cross)}${groundNote()}${failNote(failed)}<h2>Le altre combinazioni</h2><div id="list"></div>
    <p class="hint">Confrontate ${plural(searches - failed, 'ricerca', 'ricerche')} in tempo reale. Ogni volo è un biglietto separato. Gli avvisi di prezzo non sono disponibili per i viaggi a più tappe.</p>`;
  $('#open', w).onclick = () => tourDetail(q, t);
  const rest = r.list.filter((x) => x !== t).slice(0, 8);
  if (rest.length) $('#list', w).replaceChildren(...rest.map((x) => tourCard(q, x))); else $('#list', w).innerHTML = '<p class="sub">Nessun’altra combinazione.</p>';
  box.replaceChildren(w);
}
const auditHtml = (items) => items.map((i) => `<div class="item"><span class="tag ${i.level}">${{ rischio: 'Rischio', attenzione: 'Attenzione', ok: 'A posto' }[i.level]}</span><b>${esc(i.title)}</b><span class="sub">${esc(i.text)}</span></div>`).join('');
const offerLinks = (f, q) => f.offers.filter((o) => o.url).map((o, i) => `<a class="${i ? 'second' : 'primary'} btn" target="_blank" rel="noopener" href="${esc(o.url)}">${eur(o.price)} su ${esc(o.source)}</a>`).join('') + moreLinks(f, q);
/** Siti che non si possono leggere in automatico: si aprono per il confronto a mano. */
function moreLinks(f, q) {
  const o = f.out.legs[0], d = { from: o.from, to: f.out.legs.at(-1).to, out: o.dep.slice(0, 10), ret: f.back?.legs[0].dep.slice(0, 10), adults: q.adults };
  const links = [...(f.offers.some((x) => x.official) ? [] : officialSites(f)), ['Skyscanner', L.skyscannerLink(d)], ['Google Flights', L.googleLink(d)]];
  return `<div class="near"><span class="mute">Confronta su:</span>${links.map(([n, u]) => `<a class="chip" target="_blank" rel="noopener" href="${esc(u)}">${esc(n)}</a>`).join('')}</div>`;
}
/** Se il volo scelto non è ancora stato controllato sul sito della compagnia, lo fa adesso. */
async function checkOfficial(flights, q, redraw) {
  const l = flights.filter((f) => onRyanair(f) && !f.offers.some((o) => o.official));
  if (!l.length) return;
  const r = await Promise.allSettled(l.map((f) => fromFr({ f }, q)));
  let changed = false;
  l.forEach((f, i) => { const x = r[i].value; if (x?.length) { Object.assign(f, L.merge([...f.offers.map((o) => ({ ...f, ...o })), ...x], costPrefs(), q.adults)[0]); changed = true; } });
  if (changed) redraw();
}
function tourDetail(q, t, again) {
  const p = costPrefs();
  openSheet('Controllo prima di pagare', `<p class="lead" style="margin:8px 0 0">${esc(route(q, t))}, ${esc(tourDates(t))}</p>
    <div class="msg warn">Sono ${t.legs.length} biglietti separati. Prima di comprare il primo, apri tutti i link e verifica che i prezzi siano ancora validi: se un volo salta, gli altri non vengono rimborsati.</div>
    ${auditHtml(L.airportChanges(t))}${t.legs.map((f, i) => `<h3 style="margin-top:18px">Volo ${i + 1}</h3>${lineOf(f.out)}<div class="sub">${esc(fmtDay(f.out.legs[0].dep))}. ${esc(offersNote(f))}</div><div class="stack">${offerLinks(f, q)}</div>${auditHtml(L.audit(f, q, p, `Volo ${i + 1}`).filter((x) => x.level !== 'ok'))}`).join('')}
    <div class="row item"><span>Costo reale<br><span class="sub">${split(t.cost)}</span></span><span class="price">${eur(t.cost.total)}</span></div>`);
  sheetFor = t;
  if (!again) checkOfficial(t.legs, q, () => { L.retotal(t); if (sheet.open && sheetFor === t) tourDetail(q, t, true); });
}

// ---------- dettaglio ----------
const sheet = $('#sheet');
let sheetFor = null; // cosa mostra il pannello, per non sovrascriverlo con una risposta in ritardo
function openSheet(title, html) {
  sheetFor = null;
  sheet.innerHTML = `<div class="row" style="align-items:center"><h2 id="sheet-title" style="margin:0">${esc(title)}</h2><button type="button" class="close" aria-label="Chiudi">✕</button></div>${html}`;
  $('.close', sheet).onclick = () => sheet.close();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
function detail(f, q, again) {
  const o = f.out.legs[0], z = f.out.legs.at(-1);
  openSheet('Controllo prima di pagare', `<p class="lead" style="margin:8px 0 0">${esc(place(o.from))} → ${esc(f.city)}, ${esc(dates(f))}</p>${lineOf(f.out)}${f.back ? `<div class="item">${lineOf(f.back)}</div>` : ''}
    <div class="row item"><span>Costo reale<br><span class="sub">${split(f.cost)}</span></span><span class="price">${eur(f.cost.total)}</span></div>
    <p class="sub">${esc(offersNote(f))}</p>${auditHtml(L.audit(f, q, costPrefs()))}
    <div class="stack">${offerLinks(f, q)}<button class="second" type="button" id="tomiles">Confronta con le miglia</button></div>
    <p class="hint">Prima di pagare ricontrolla prezzo finale, bagagli e nome come sul documento.</p>`);
  sheetFor = f;
  if (!again) checkOfficial([f], q, () => { if (sheet.open && sheetFor === f) detail(f, q, true); });
  $('#tomiles', sheet).onclick = () => { sheet.close(); $('#m-cash').value = f.price; go('miglia'); drawMiles(); };
}

// ---------- avvisi ----------
let device = store.get('device');
if (!device) store.set('device', (device = crypto.randomUUID()));
if ('caches' in window) caches.open('segreto').then((c) => Promise.all([c.put('/_dev', new Response(device)), c.delete('/_pw')])).catch(() => {});
localStorage.removeItem('password'); // la prima versione usava una password: non serve più

async function api(path, { method, body } = {}) {
  let r;
  try { r = await fetch(`/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'x-device': device }, body: body && JSON.stringify(body) }); } catch { throw new Error('Server non raggiungibile. Controlla la connessione.'); }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `Errore ${r.status}`);
  return b;
}
async function busy(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { btn.disabled = false; } }
const destName = (q) => (q.to === 'ANY' ? 'ovunque' : [...new Set(q.to.map((c) => BY_CODE.get(c)?.city || c))].join(', '));
const when = (q) => (q.weekend ? `weekend di ${monthName(q.month)}, almeno ${plural(q.minNights, 'notte', 'notti')}` : q.month ? `${monthName(q.month)}${q.rt ? `, da ${q.minNights} a ${q.maxNights} notti` : ''}` : `${fmtDay(q.out)}${q.ret ? ` – ${fmtDay(q.ret)}` : ''}`);
function watchSheet(q, best) {
  openSheet('Nuovo avviso', `<p class="lead">${esc(q.from.join(', '))} → ${esc(destName(q))}, ${esc(when(q))}</p><form id="wform"><div class="field"><label for="w-t">Avvisami quando il costo reale scende sotto (€)</label><input id="w-t" type="number" inputmode="numeric" min="1" value="${Math.max(1, Math.floor(best * 0.9))}"></div><button class="primary" type="submit" style="margin-top:12px">Crea avviso</button></form><p class="sub">Ti avviso anche con un calo del 10% rispetto a oggi. L’avviso segue i prezzi di Kiwi.com (ora ${eur(best)}): quando arriva, rifai la ricerca per vedere se lastminute.com costa meno.</p>`);
  $('#wform', sheet).onsubmit = (e) => {
    e.preventDefault();
    busy($('.primary', sheet), async () => { await api('watches', { body: { q, p: costPrefs(), target: Math.round(+$('#w-t', sheet).value) || null } }); sheet.close(); go('avvisi'); toast('Avviso creato.'); });
  };
}
async function loadWatches() {
  drawPush();
  const el = $('#watches');
  el.innerHTML = '<div class="loading">Carico gli avvisi…</div>';
  try {
    const { watches, alerts, max } = await api('watches');
    $('#alerts').innerHTML = alerts.length ? `<h2>Ultime segnalazioni</h2><div class="card">${alerts.map((a) => `<div class="item"><b>${esc(a.title)}</b><span class="sub">${esc(new Date(a.t).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }))}: ${esc(a.text)}</span>${a.url ? `<br><a class="link" target="_blank" rel="noopener" href="${esc(a.url)}">Apri il volo</a>` : ''}</div>`).join('')}</div>` : '';
    if (!watches.length) { el.innerHTML = '<div class="card"><h3>Nessun avviso attivo</h3><p class="sub">Fai una ricerca e tocca “Avvisami se scende”.</p><button class="second" data-go="cerca" type="button">Vai alla ricerca</button></div>'; return; }
    el.innerHTML = '';
    for (const x of watches) {
      const c = document.createElement('div'), h = x.history.map((v) => v[1]); c.className = 'card';
      c.innerHTML = `<div class="row"><b>${esc(x.q.from.join(', '))} → ${esc(destName(x.q))}</b><span class="price">${h.length ? eur(h.at(-1)) : ''}</span></div>
        <div class="sub">${esc(when(x.q))}, ${plural(x.q.adults, 'adulto', 'adulti')}${x.target ? `. Soglia ${eur(x.target)}` : ''}<br>${x.ended ? 'Concluso: la data è passata.' : x.found ? `Ora: da ${esc(place(x.found.from))} per ${esc(x.found.city)}, ${esc(fmtDay(x.found.out))}${x.found.ret ? ` – ${esc(fmtDay(x.found.ret))}` : ''}.` : ''}${h.length > 1 ? ` Minimo visto ${eur(Math.min(...h))}.` : ''}</div>
        ${x.error ? `<div class="msg warn">${esc(x.error)}</div>` : ''}<button type="button" class="link">Elimina</button>`;
      $('.link', c).onclick = (e) => busy(e.target, async () => { await api(`watches/${x.id}`, { method: 'DELETE' }); c.remove(); });
      el.append(c);
    }
    el.insertAdjacentHTML('beforeend', `<p class="sub">Avvisi: ${watches.length} su ${max}.</p>`);
  } catch (e) { el.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
}
async function drawPush() {
  const el = $('#pushbox');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { el.innerHTML = '<div class="msg warn">Questo browser non riceve notifiche. Su iPhone installa prima l’app nella schermata Home. Le segnalazioni restano comunque elencate qui.</div>'; return; }
  if (Notification.permission === 'denied') { el.innerHTML = '<div class="msg warn">Le notifiche sono bloccate nelle impostazioni del browser per questo sito.</div>'; return; }
  const reg = await navigator.serviceWorker.getRegistration(), sub = await reg?.pushManager.getSubscription();
  if (sub && store.get('pushed') === sub.endpoint) { el.innerHTML = ''; return; }
  el.innerHTML = '<button class="primary" type="button" style="margin-bottom:12px">Attiva le notifiche su questo telefono</button>';
  $('button', el).onclick = (e) => busy(e.target, async () => {
    if (await Notification.requestPermission() !== 'granted') throw new Error('Permesso non concesso.');
    const { key } = await api('push');
    const s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) });
    const r = await api('push', { body: { endpoint: s.endpoint } });
    if (r.status >= 300) { await s.unsubscribe(); throw new Error(`Il servizio di notifica ha risposto ${r.status}.`); }
    store.set('pushed', s.endpoint); toast('Notifiche attive: ne arriva una di prova.'); drawPush();
  });
}

// ---------- miglia ----------
function drawMiles() {
  const v = (id) => +$(`#m-${id}`).value || 0;
  const r = L.miles({ cash: v('cash'), miles: v('miles'), taxes: v('taxes'), ratio: v('ratio') || 1, bonus: v('bonus'), worth: v('worth'), buy: v('buy') });
  store.set('miles', Object.fromEntries($$('#miles input').map((i) => [i.id, i.value])));
  const n = (x, d = 2) => x.toLocaleString('it-IT', { maximumFractionDigits: d });
  $('#miles-out').innerHTML = !r ? '<p class="sub" style="margin-top:14px">Scrivi prezzo e miglia per vedere il confronto.</p>' : `<div class="card" style="margin-top:16px">
    <div class="msg ${r.verdict === 'miglia' ? 'ok' : 'warn'}">${r.saved <= 0 ? 'Paga in denaro: le tasse del biglietto premio costano quanto il volo.' : r.verdict === 'miglia' ? 'Usa le miglia: rendono almeno quanto valgono per te.' : r.verdict === 'denaro' ? 'Paga in denaro: le miglia renderebbero meno di quanto valgono per te.' : 'Indica quanto vale per te un punto per avere un verdetto.'}</div>
    <div class="bars" style="font-size:1rem"><div class="row" style="display:flex"><span>Resa di ogni miglio</span><b>${n(r.perMile)} cent</b></div>${r.points !== v('miles') ? `<div class="row" style="display:flex"><span>Punti carta necessari</span><b>${n(r.points, 0)}</b></div><div class="row" style="display:flex"><span>Resa di ogni punto</span><b>${n(r.perPoint)} cent</b></div>` : ''}<div class="row" style="display:flex"><span>Denaro risparmiato</span><b>${eur(r.saved)}</b></div>${r.buyTotal != null ? `<div class="row" style="display:flex"><span>Se compri le miglia, spendi</span><b>${eur(r.buyTotal)}</b></div>` : ''}</div>
    ${r.buyTotal != null ? `<p class="sub">${r.buyTotal < v('cash') ? `Comprare le miglia farebbe risparmiare ${eur(v('cash') - r.buyTotal)}.` : 'Comprare le miglia costa più del biglietto.'}</p>` : ''}
    <p class="sub">Trasferisci i punti solo dopo aver visto il posto premio disponibile: di solito il trasferimento non si annulla.</p></div>`;
}
$('#miles').addEventListener('input', drawMiles);
$('#miles').addEventListener('submit', (e) => e.preventDefault());

// ---------- avvio ----------
const m = store.get('miles'); if (m) for (const [k, v] of Object.entries(m)) { const el = document.getElementById(k); if (el) el.value = v; }
init(); drawMiles();
go(location.hash === '#avvisi' ? 'avvisi' : prefs.homes.length ? 'cerca' : 'preferenze');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
