import { BY_CODE } from './airports.js';
import * as L from './logic.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const eur = (n) => (n == null ? 'n.d.' : `€ ${Math.round(n).toLocaleString('it-IT')}`);
const fmtDay = (d) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = (m, opt = { month: 'long', year: 'numeric' }) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('it-IT', { ...opt, timeZone: 'UTC' });
const place = (c) => { const a = BY_CODE.get(c); return a ? `${a.city} ${c}` : c; };
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => iso(new Date());
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };

let status = null;
const sel = { from: { main: null, extra: [] }, to: { main: null, extra: [] } };
let live = null; // ultima ricerca di prezzi attuali: { q, flights, insights, url, sort }

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3500); }

async function api(path, opt = {}) {
  const pw = store.get('password');
  if (!pw) { go('impostazioni'); throw new Error('Inserisci prima la password dell’app.'); }
  let r;
  try {
    r = await fetch(`/api/${path}`, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: { 'x-password': encodeURIComponent(pw) }, body: opt.body && JSON.stringify(opt.body) });
  } catch { throw new Error('Server non raggiungibile. Controlla la connessione.'); }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `Errore ${r.status}`);
  return b;
}
const errBox = (e) => `<div class="msg bad">${esc(e.message)}</div>`;
/** Mostra il caricamento in un riquadro ed evita che una risposta vecchia copra una nuova. */
async function into(el, text, fn) {
  const id = (el._id = (el._id || 0) + 1);
  el.innerHTML = `<div class="loading">${esc(text)}</div>`;
  try { const h = await fn(); if (el._id === id) { el.innerHTML = ''; if (typeof h === 'string') el.innerHTML = h; else if (h) el.append(h); return true; } } catch (e) { if (el._id === id) el.innerHTML = errBox(e); }
  return false;
}
async function busy(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { btn.disabled = false; } }

// ---------- navigazione ----------
function go(tab) {
  $$('main > section').forEach((s) => { s.hidden = s.id !== tab; });
  $$('.tabs button').forEach((b) => (b.dataset.go === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  scrollTo(0, 0);
  if (tab === 'avvisi') loadWatches();
  if (tab === 'impostazioni') showStatus();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });

// ---------- aeroporti ----------
function setAirport(side, code, extra = null) {
  sel[side].main = code;
  sel[side].extra = extra || [];
  $(`#${side}`).value = code ? place(code) : '';
  drawNear(); save();
}
function resolve(side) {
  const v = $(`#${side}`).value.trim();
  if (sel[side].main && v === place(sel[side].main)) return true;
  const code = /^[a-z]{3}$/i.test(v) ? v.toUpperCase() : L.searchAirports(v, 1)[0]?.code;
  if (!code) return false;
  setAirport(side, code);
  return true;
}
function drawNear() {
  const r = +$('#radius').value;
  const rows = ['from', 'to'].flatMap((side) => {
    const n = L.nearby(sel[side].main, r, side === 'from' ? 3 : 4);
    sel[side].extra = sel[side].extra.filter((c) => n.some((a) => a.code === c));
    return n.map((a) => `<button type="button" class="chip" data-side="${side}" data-code="${a.code}" aria-pressed="${sel[side].extra.includes(a.code)}">${esc(a.city)} ${a.code}, ${a.km} km</button>`);
  });
  $('#near').hidden = !rows.length;
  $('#near').innerHTML = `<span class="mute">Aggiungi vicini:</span>${rows.join('')}`;
}
$('#near').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  const x = sel[b.dataset.side].extra, i = x.indexOf(b.dataset.code), max = b.dataset.side === 'from' ? 3 : 2;
  if (i >= 0) x.splice(i, 1);
  else if (x.length >= max) return toast(`Al massimo ${max} aeroporti in più qui.`);
  else x.push(b.dataset.code);
  drawNear(); save();
});
for (const side of ['from', 'to']) {
  const inp = $(`#${side}`), list = $(`#${side}-list`);
  const show = (on) => { list.hidden = !on; inp.setAttribute('aria-expanded', on); };
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('input', () => {
    const r = L.searchAirports(inp.value);
    list.innerHTML = r.map((a) => `<li><button type="button" data-code="${a.code}"><b>${a.code}</b><span>${esc(a.city)}, ${esc(a.name)}<br><span class="sub">${esc(a.country)}</span></span></button></li>`).join('');
    show(r.length > 0);
  });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); if (e.key === 'ArrowDown' && !list.hidden) { e.preventDefault(); $('button', list).focus(); } });
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { setAirport(side, b.dataset.code); show(false); } });
  inp.closest('.field').addEventListener('focusout', (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTimeout(() => { show(false); if (inp.value.trim()) resolve(side); }, 150); });
}
$('#swap').onclick = () => { const a = structuredClone(sel.from), b = structuredClone(sel.to); setAirport('from', b.main, b.extra); setAirport('to', a.main, a.extra.slice(0, 2)); };

// ---------- modulo ----------
const FIELDS = ['month', 'minNights', 'maxNights', 'out', 'ret', 'adults', 'stops', 'bags', 'maxHours', 'radius'];
const radio = (n) => $(`input[name=${n}]:checked`).value;
function save() { store.set('form', { sel, trip: radio('trip'), mode: radio('mode'), f: Object.fromEntries(FIELDS.map((k) => [k, $(`#${k}`).value])) }); }
/** Ricerche SerpApi che costa il calendario: nessuna con Travelpayouts, altrimenti una per durata (massimo 3). */
const flexCost = () => {
  if (status?.tp) return 0;
  if (radio('trip') === 'ow') return 1;
  const a = Math.max(1, +$('#minNights').value || 0), b = Math.max(1, +$('#maxNights').value || 0);
  return new Set([a, Math.round((a + b) / 2), b]).size;
};
const costText = (n) => (n === 0 ? 'Usa prezzi in cache: non consuma ricerche.' : `Consuma ${n} ${n === 1 ? 'ricerca' : 'ricerche'} del tuo piano.`);
function sync() {
  const rt = radio('trip') === 'rt', mode = radio('mode');
  $$('#form [data-rt]').forEach((e) => { e.hidden = !rt; });
  $$('#form [data-mode]').forEach((e) => { e.hidden = e.dataset.mode !== mode; });
  $('#go').textContent = mode === 'flex' ? 'Trova i giorni più economici' : 'Cerca i prezzi attuali';
  $('#cost').textContent = mode === 'flex' ? `${costText(flexCost())}${flexCost() > 1 ? ' Con notti minime e massime uguali ne basta 1.' : ''}` : costText(1);
}
function init() {
  const n = new Date();
  $('#month').innerHTML = Array.from({ length: 12 }, (_, i) => { const m = iso(new Date(n.getFullYear(), n.getMonth() + i, 15)).slice(0, 7); return `<option value="${m}">${monthName(m)}</option>`; }).join('');
  $('#month').selectedIndex = 1;
  $('#out').min = $('#ret').min = today();
  const s = store.get('form');
  if (s) {
    for (const k of FIELDS) {
      const el = $(`#${k}`), v = s.f?.[k];
      if (v == null || ((k === 'out' || k === 'ret') && v < today())) continue;
      if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === v)) continue;
      el.value = v;
    }
    for (const k of ['trip', 'mode']) { const el = $(`input[name=${k}][value="${s[k] === 'ow' || s[k] === 'exact' ? s[k] : k === 'trip' ? 'rt' : 'flex'}"]`); el.checked = true; }
    for (const side of ['from', 'to']) if (/^[A-Z]{3}$/.test(s.sel?.[side]?.main || '')) { sel[side] = { main: s.sel[side].main, extra: s.sel[side].extra || [] }; $(`#${side}`).value = place(sel[side].main); }
  }
  drawNear(); sync();
}
$('#form').addEventListener('change', (e) => { if (e.target.id === 'radius') drawNear(); if (e.target.id === 'out' && $('#ret').value < e.target.value) $('#ret').value = L.addDays(e.target.value, 5); sync(); save(); });

const closeLists = () => $$('.sugg').forEach((l) => { l.hidden = true; $('input', l.parentElement).setAttribute('aria-expanded', 'false'); });
const query = () => ({
  from: [sel.from.main, ...sel.from.extra].join(','), to: [sel.to.main, ...sel.to.extra].join(','), trip: radio('trip'),
  adults: +$('#adults').value || 1, stops: $('#stops').value, bags: +$('#bags').value || 0, maxHours: $('#maxHours').value,
});
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  closeLists();
  if (!resolve('from') || !resolve('to')) return toast('Non riconosco un aeroporto: scegli dalla lista o scrivi il codice di 3 lettere.');
  if (sel.from.main === sel.to.main) return toast('Partenza e destinazione coincidono.');
  save();
  const q = query();
  if (radio('mode') === 'flex') return searchFlex({ ...q, month: $('#month').value, minNights: $('#minNights').value, maxNights: $('#maxNights').value });
  if (!$('#out').value || (q.trip === 'rt' && !$('#ret').value)) return toast('Scegli le date.');
  searchLive({ ...q, out: $('#out').value, ret: q.trip === 'rt' ? $('#ret').value : null });
});

// ---------- 1. date flessibili ----------
function ticketCard(t, q, google) {
  const n = t.ret ? L.nightsBetween(t.dep, t.ret) : null;
  const st = (x) => (x == null ? 'scali n.d.' : x === 0 ? 'diretto' : `${x} ${x === 1 ? 'scalo' : 'scali'}`);
  const d = document.createElement('div');
  d.className = 'fl';
  d.innerHTML = `<div class="row"><b>${esc(fmtDay(t.dep))}${t.ret ? ` – ${esc(fmtDay(t.ret))}` : ''}</b><span class="price">${eur(t.price)}</span></div>
    <div class="row sub"><span>${esc(place(t.from))} → ${esc(place(t.to))}${n != null ? `, ${n} ${n === 1 ? 'notte' : 'notti'}` : ''}</span><span>a persona${google ? '' : ', in cache'}</span></div>
    ${google ? '' : `<div class="sub">${esc(t.airline)} · andata ${st(t.stops)}${t.outMin ? `, ${L.dur(t.outMin)}` : ''}${t.ret ? ` · ritorno ${st(t.retStops)}${t.backMin ? `, ${L.dur(t.backMin)}` : ''}` : ''}</div>`}
    <div class="stack"><button class="second" type="button">${google ? 'Mostra i voli' : 'Verifica il prezzo attuale'} (1 ricerca)</button></div>`;
  $('button', d).onclick = () => searchLive({ ...q, out: t.dep.slice(0, 10), ret: t.ret ? t.ret.slice(0, 10) : null });
  return d;
}
async function searchFlex(q) {
  const box = $('#results');
  const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null));
  const ok = await into(box, 'Confronto i giorni del mese…', async () => {
    const r = await api(`calendar?${p}`);
    const google = r.source === 'google';
    if (google) refreshQuota();
    const w = document.createElement('div');
    if (!r.count) {
      w.innerHTML = '<div class="msg warn">Nessun prezzo per questa rotta con questi filtri. Prova un altro mese, più notti o aeroporti vicini, oppure passa a “Date precise” per i prezzi attuali.</div>';
      return w;
    }
    const [y, m] = q.month.split('-').map(Number);
    const off = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const prices = Object.values(r.days).map((t) => t.price).sort((a, b) => a - b), low = prices[Math.floor((prices.length - 1) * 0.2)];
    let cells = ['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((x) => `<span>${x}</span>`).join('') + '<span></span>'.repeat(off);
    for (let d = 1; d <= len; d++) {
      const k = `${q.month}-${String(d).padStart(2, '0')}`, t = r.days[k];
      cells += t ? `<button type="button" data-day="${k}" aria-pressed="false" class="${t.price <= low ? 'low' : ''}" aria-label="${esc(fmtDay(k))}, ${eur(t.price)}">${d}<b>${Math.round(t.price)}</b></button>` : `<button type="button" disabled>${d}</button>`;
    }
    w.innerHTML = `<h2>${esc(monthName(q.month))}</h2><p class="lead">${google ? `Prezzo più basso di Google Flights per giorno di partenza, in euro a persona${r.nights ? `, provando ${r.nights.join(', ')} notti` : ''}. Solo ${esc(place(q.from.split(',')[0]))} → ${esc(place(q.to.split(',')[0]))}: gli aeroporti vicini e il limite di durata si applicano quando tocchi “Mostra i voli”.` : 'Prezzo più basso trovato di recente per giorno di partenza, in euro a persona.'} In verde i giorni più economici.</p>
      ${r.failed ? '<div class="msg warn">Alcune combinazioni non hanno risposto: il quadro è parziale.</div>' : ''}
      <div class="card"><div class="cal">${cells}</div></div><h2 id="listh">Le combinazioni migliori</h2><div id="tickets"></div>
      <div class="stack"><button class="second" type="button" id="seasonbtn">Confronta mesi e giorni della settimana (${google ? '1 ricerca' : '0 ricerche'})</button><button class="second" type="button" id="wbtn">Avvisami se il prezzo scende</button></div><div id="season"></div>`;
    const list = $('#tickets', w), draw = (a) => list.replaceChildren(...a.map((t) => ticketCard(t, q, google)));
    draw(r.top.slice(0, 5));
    $('.cal', w).onclick = (e) => {
      const b = e.target.closest('[data-day]'); if (!b) return;
      const on = b.getAttribute('aria-pressed') === 'true';
      $$('.cal [aria-pressed]', w).forEach((x) => x.setAttribute('aria-pressed', 'false'));
      if (on) { draw(r.top.slice(0, 5)); $('#listh', w).textContent = 'Le combinazioni migliori'; return; }
      b.setAttribute('aria-pressed', 'true');
      draw([r.days[b.dataset.day]]); $('#listh', w).textContent = `Partenza ${fmtDay(b.dataset.day)}`;
      $('#listh', w).scrollIntoView({ block: 'nearest' });
    };
    $('#seasonbtn', w).onclick = () => loadSeason($('#season', w));
    $('#wbtn', w).onclick = () => watchSheet({ ...q, kind: 'mese' }, r.top[0].price);
    return w;
  });
  if (ok) box.scrollIntoView({ block: 'start' });
}
const bars = (rows) => {
  const max = Math.max(...rows.map((r) => r.v || 0));
  return `<div class="bars">${rows.map((r) => `<div><span>${esc(r.l)}</span>${r.v == null ? '<span class="mute">nessun dato</span><span></span>' : `<i style="width:${Math.max(3, (r.v / max) * 100)}%"></i><span>${eur(r.v)}</span>`}</div>`).join('')}</div>`;
};
function loadSeason(el) {
  into(el, 'Confronto dieci mesi…', async () => {
    const r = await api(`season?from=${sel.from.main}&to=${sel.to.main}`);
    if (r.source === 'google') refreshQuota();
    if (!r.months.some((m) => m.n)) return '<div class="msg warn">Nessun dato per questa rotta.</div>';
    const wd = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
    return `<div class="card" style="margin-top:12px"><h3>Per mese: tariffa più bassa</h3>${bars(r.months.map((m) => ({ l: monthName(m.k, { month: 'short', year: '2-digit' }), v: m.min })))}
      <h3 style="margin-top:18px">Per giorno di partenza: tariffa mediana</h3>${bars(r.weekdays.map((d) => ({ l: wd[d.k], v: d.median })))}
      <p class="sub">Sola andata ${esc(place(sel.from.main))} → ${esc(place(sel.to.main))}, a persona. Sono ${r.source === 'google' ? 'i prezzi attuali per partenze future' : 'tariffe future viste di recente'}, non uno storico degli anni passati.${r.failed ? ' Alcuni mesi non hanno risposto.' : ''}</p></div>`;
  });
}

// ---------- prezzi attuali ----------
const lineOf = (f) => {
  const a = f.legs[0], z = f.legs.at(-1), n = L.nightsBetween(a.dep, z.arr);
  return `<div class="line"><span><b>${esc(a.dep.slice(11, 16))}</b><small>${esc(a.from)}</small></span><span class="path">${'<i></i>'.repeat(f.legs.length - 1)}</span><span><b>${esc(z.arr.slice(11, 16))}${n ? `<sup>+${n}</sup>` : ''}</b><small>${esc(z.to)}</small></span></div>
    <div class="sub">${esc(f.airlines.join(' + '))} · ${L.dur(f.duration)} · ${f.legs.length === 1 ? 'diretto' : `scalo a ${esc(f.layovers.map((x) => `${x.id} ${L.dur(x.duration)}`).join(', '))}`}</div>`;
};
const forWho = (q) => `${q.ret ? 'andata e ritorno' : 'solo andata'}, ${q.adults === 1 ? '1 adulto' : `${q.adults} adulti`}`;
function card(f, onclick, note = '') {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'fl';
  b.innerHTML = `<div class="row"><span class="sub">${note}</span><span class="price">${eur(f.price)}</span></div>${lineOf(f)}`;
  b.onclick = onclick;
  return b;
}
function histSvg(i) {
  const h = i.history; if (h.length < 3) return '';
  const W = 340, H = 130, p = h.map((x) => x[1]), all = [...p, ...(i.range || [])], lo = Math.min(...all) * 0.95, hi = Math.max(...all) * 1.05;
  const x = (t) => 4 + ((t - h[0][0]) / (h.at(-1)[0] - h[0][0] || 1)) * (W - 8), y = (v) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 30);
  const d = (t) => new Date(t * 1000).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  return `<svg class="hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento del prezzo: minimo ${eur(Math.min(...p))}, massimo ${eur(Math.max(...p))}">
    ${i.range ? `<rect x="4" width="${W - 8}" y="${y(i.range[1])}" height="${y(i.range[0]) - y(i.range[1])}" fill="var(--tint)"/><text x="8" y="${y(i.range[1]) + 13}">fascia tipica</text>` : ''}
    <polyline fill="none" stroke="var(--brand)" stroke-width="2" stroke-linejoin="round" points="${h.map((v) => `${x(v[0]).toFixed(1)},${y(v[1]).toFixed(1)}`).join(' ')}"/>
    <circle cx="${x(h.at(-1)[0])}" cy="${y(p.at(-1))}" r="4" fill="var(--brand)"/>
    <text x="4" y="${H - 5}">${d(h[0][0])}</text><text x="${W - 4}" y="${H - 5}" text-anchor="end">${d(h.at(-1)[0])}: ${eur(p.at(-1))}</text></svg>`;
}
function timingCard(i, best) {
  const t = L.timing(i, best);
  if (!t) return '<div class="card"><h3>Quando comprare</h3><p class="sub">Google non fornisce lo storico dei prezzi per questa ricerca.</p></div>';
  const lv = { low: ['ok', 'Prezzo basso'], typical: ['ok', 'Prezzo nella norma'], high: ['attenzione', 'Prezzo alto'] }[t.level];
  return `<div class="card"><h3>Quando comprare</h3>${lv ? `<span class="tag ${lv[0]}">${lv[1]}</span> ` : ''}${esc(t.advice)}${histSvg(i)}
    <p class="sub">${t.range ? `Fascia tipica ${eur(t.range[0])}–${eur(t.range[1])}. ` : ''}${t.days ? `Ultimi ${t.days} giorni: da ${eur(t.min)} a ${eur(t.max)}; ${t.trend === 0 ? 'stabile' : `${t.trend > 0 ? '+' : ''}${t.trend}%`} in due settimane.` : ''}</p></div>`;
}
async function searchLive(q) {
  const box = $('#results');
  box.scrollIntoView({ block: 'start' });
  const google = L.googleLink({ from: q.from.split(',')[0], to: q.to.split(',')[0], out: q.out, ret: q.ret });
  await into(box, 'Chiedo i prezzi attuali a Google Flights…', async () => {
    let r;
    try { r = await api('flights', { body: q }); } catch (e) { return `${errBox(e)}<a class="link" target="_blank" rel="noopener" href="${esc(google)}">Apri la ricerca su Google Flights</a>`; }
    live = { q, ...r, sort: 'prezzo' };
    const w = document.createElement('div');
    const best = L.rank(r.flights, 'prezzo')[0]?.price ?? null;
    w.innerHTML = `<h2>${esc(place(q.from.split(',')[0]))} → ${esc(place(q.to.split(',')[0]))}</h2><p class="lead">${esc(fmtDay(q.out))}${q.ret ? ` – ${esc(fmtDay(q.ret))}` : ''}. Prezzo totale ${forWho(q)}, letto alle ${new Date(r.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.</p>
      ${r.flights.length ? `<div class="seg three" role="radiogroup" aria-label="Ordina">${[['prezzo', 'Prezzo'], ['compromesso', 'Compromesso'], ['durata', 'Durata']].map(([v, l], i) => `<label><input type="radio" name="sort" value="${v}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div><p class="hint" id="sorthint" hidden>Ogni ora in più rispetto al volo più veloce conta come € 10.</p><div id="flist" style="margin-top:10px"></div>` : '<div class="msg warn">Nessun volo trovato con questi filtri. Prova ad ammettere più scali o ad aggiungere aeroporti vicini.</div>'}
      ${r.flights.length ? timingCard(r.insights, best) : ''}<div id="hidden"></div>
      <div class="stack"><button type="button" class="second" id="wbtn">Avvisami se il prezzo scende</button></div>
      <a class="link" target="_blank" rel="noopener" href="${esc(r.url || google)}">Apri questa ricerca su Google Flights</a>`;
    let all = false;
    const draw = () => {
      const l = L.rank(r.flights, live.sort), show = all ? l : l.slice(0, 6);
      $('#flist', w).replaceChildren(...show.map((f) => card(f, () => detail({ out: f, q }))));
      if (l.length > show.length) { const b = document.createElement('button'); b.className = 'second'; b.type = 'button'; b.textContent = `Mostra tutti (${l.length})`; b.onclick = () => { all = true; draw(); }; $('#flist', w).append(b); }
    };
    if (r.flights.length) { draw(); $('.seg', w).onchange = (e) => { live.sort = e.target.value; $('#sorthint', w).hidden = live.sort !== 'compromesso'; draw(); }; }
    hiddenPanel($('#hidden', w), q, best);
    $('#wbtn', w).onclick = () => watchSheet({ ...q, kind: 'live' }, best);
    return w;
  });
  refreshQuota();
}

// ---------- 3. tariffe nascoste ----------
const compare = (price, best) => (best == null || price == null ? '' : price < best ? `<div class="msg ok">Risparmi ${eur(best - price)} rispetto al biglietto normale più economico (${eur(best)}), prima di bagagli e trasferimenti.</div>` : `<div class="msg warn">Non conviene: il biglietto normale più economico costa ${eur(best)}.</div>`);
function hiddenPanel(el, q, best) {
  const [from] = q.from.split(','), [to] = q.to.split(',');
  el.innerHTML = `<div class="card"><h3>Tariffe nascoste</h3><p class="sub">Combinazioni che i motori di ricerca spesso non mostrano. Fanno risparmiare solo se accetti i rischi indicati.</p>
    <div class="stack">${q.ret ? '<button class="second" type="button" data-h="sep">Due biglietti separati (2 ricerche)</button>' : ''}
    ${status?.tp ? '<button class="second" type="button" data-h="hub">Scalo fai-da-te (0 ricerche)</button>' : '<p class="sub">Lo scalo fai-da-te richiede Travelpayouts: con SerpApi consumerebbe troppe ricerche.</p>'}
    ${q.ret ? '<p class="sub">La “città nascosta” funziona solo con i biglietti di sola andata.</p>' : `<div class="field"><label for="beyond">Città nascosta: destinazioni oltre ${esc(place(to))} (codici separati da virgola, massimo 3)</label><input id="beyond" placeholder="Es. NAP, PMO" autocapitalize="characters"></div><button class="second" type="button" data-h="city">Cerca città nascosta (1 ricerca)</button>`}</div><div id="hout"></div></div>`;
  const out = $('#hout', el);
  el.onclick = (e) => {
    const h = e.target.closest('[data-h]')?.dataset.h; if (!h) return;
    if (h === 'sep') into(out, 'Cerco andata e ritorno separati…', async () => {
      const base = { ...q, ret: null };
      const [a, b] = await Promise.all([api('flights', { body: base }), api('flights', { body: { ...base, from: q.to, to: q.from, out: q.ret } })]);
      refreshQuota();
      const pairs = L.pairOneWays(a.flights, b.flights, 3);
      if (!pairs.length) return '<div class="msg warn">Nessuna coppia di voli trovata.</div>';
      const w = document.createElement('div');
      w.innerHTML = `${compare(pairs[0].price, best)}<p class="sub"><b>Rischi:</b> sono due contratti distinti. Se salti o ti cancellano un volo, l’altro non viene rimborsato né spostato; i bagagli si pagano due volte.</p>`;
      pairs.forEach((p) => {
        const c = document.createElement('button'); c.type = 'button'; c.className = 'fl'; c.style.background = 'var(--bg)';
        c.innerHTML = `<div class="row"><span class="sub">${p.openJaw ? 'Multi-città: aeroporti diversi tra andata e ritorno' : 'Stessi aeroporti'}</span><span class="price">${eur(p.price)}</span></div>${lineOf(p.out)}${lineOf(p.ret)}`;
        c.onclick = () => detail({ out: p.out, ret: p.ret, price: p.price, q, separate: true });
        w.append(c);
      });
      return w;
    });
    if (h === 'hub') into(out, 'Provo dieci scali possibili…', async () => {
      const r = await api(`hubs?from=${from}&to=${to}&date=${q.out}`);
      if (!r.combos.length) return `<div class="msg warn">Nessuna combinazione in cache per il ${esc(fmtDay(q.out))} passando da ${esc(r.tried.join(', '))}.</div>`;
      const t = (x) => `${esc(x.from)} → ${esc(x.to)}, ${esc(fmtDay(x.dep))} ${esc(x.dep.slice(11, 16))}, ${esc(x.airline)} ${eur(x.price)}${x.link ? ` <a class="link" style="padding:4px 0" target="_blank" rel="noopener" href="${esc(x.link)}">Controlla</a>` : ''}`;
      return `${q.ret ? '<p class="sub">Vale solo per l’andata.</p>' : compare(r.combos[0].price * q.adults, best)}<p class="sub"><b>Rischi:</b> se il primo volo ritarda perdi il secondo senza rimborso. Devi ritirare e reimbarcare i bagagli e, fuori Schengen, passare la frontiera. Prezzi a persona, in cache: verificali prima di comprare.</p>
        ${r.combos.map((c) => `<div class="item"><div class="row"><b>Via ${esc(place(c.hub))}</b><span class="price">${eur(c.price)}</span></div><div class="sub">${t(c.first)}<br>${t(c.second)}<br>Attesa ${L.dur(c.wait)}${c.change ? `. <span class="tag rischio">Cambio aeroporto: ${esc(c.first.to)} → ${esc(c.second.from)}</span>` : ''}</div></div>`).join('')}`;
    });
    if (h === 'city') {
      const list = $('#beyond', el).value.toUpperCase().split(/[\s,]+/).filter(Boolean);
      if (!list.length || list.length > 3 || !list.every((c) => /^[A-Z]{3}$/.test(c))) return toast('Scrivi da 1 a 3 codici aeroporto, per esempio NAP, PMO.');
      into(out, 'Cerco voli che fanno scalo dove vuoi andare…', async () => {
        const r = await api('flights', { body: { ...q, to: list.join(','), stops: '', maxHours: '' } });
        refreshQuota();
        const f = L.hiddenCity(r.flights, q.to.split(',')).slice(0, 3);
        if (!f.length) return `<div class="msg warn">Nessun volo verso ${esc(list.join(', '))} fa scalo a ${esc(q.to)}.</div>`;
        const w = document.createElement('div');
        w.innerHTML = `${compare(f[0].price, best)}<p class="sub"><b>Rischi:</b> scendi allo scalo e abbandoni l’ultima tratta. Solo bagaglio a mano: quello in stiva va alla destinazione finale. Le compagnie lo vietano nelle condizioni di trasporto e possono annullare le tratte successive, togliere le miglia o chiedere la differenza. Se il volo viene riprogrammato puoi essere mandato per un’altra via.</p>`;
        f.forEach((x) => { const c = card(x, () => detail({ out: x, q }), `Biglietto per ${esc(x.ticketTo)}, scendi a ${esc(x.stopAt)} alle ${esc(x.stopArr.slice(11, 16))}`); c.style.background = 'var(--bg)'; w.append(c); });
        return w;
      });
    }
  };
}

// ---------- 7. dettaglio e controllo finale ----------
const sheet = $('#sheet');
function openSheet(title, html) {
  sheet.innerHTML = `<div class="row" style="align-items:center"><h2 id="sheet-title" style="margin:0">${esc(title)}</h2><button type="button" class="close" aria-label="Chiudi">✕</button></div>${html}`;
  $('.close', sheet).onclick = () => sheet.close();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

function detail({ out, ret = null, price = ret ? ret.price : out.price, q, separate = false }) {
  const needReturn = q.ret && !ret && !separate;
  openSheet('Controllo prima di pagare', `<div class="item" style="border:0">${lineOf(out)}</div>${ret ? `<div class="item">${lineOf(ret)}</div>` : ''}
    ${needReturn ? '<div class="msg warn">Il prezzo è il totale con il ritorno più economico. Scegli il ritorno per completare il controllo.</div><button class="second" type="button" id="returns">Mostra i voli di ritorno (1 ricerca)</button><div id="retout"></div>' : ''}
    <div id="audit"></div>
    <div class="grid" style="margin-top:12px"><div class="field"><label for="a-bags">Bagagli, totale (€)</label><input id="a-bags" type="number" inputmode="decimal" min="0" step="any" placeholder="Non noto"></div><div class="field"><label for="a-tr">Treno, taxi, parcheggio (€)</label><input id="a-tr" type="number" inputmode="decimal" min="0" step="any" placeholder="Non noto"></div></div>
    <div id="total" class="row" style="margin:14px 0"></div>
    ${(ret || out).bookingToken && !separate ? '<button class="second" type="button" id="sellers">Venditori e costi bagagli (1 ricerca)</button><div id="sellout"></div>' : ''}
    <div class="stack"><a class="primary" style="text-align:center;text-decoration:none;display:grid;place-items:center" target="_blank" rel="noopener" href="${esc((!separate && live?.url) || L.googleLink({ from: out.legs[0].from, to: out.legs.at(-1).to, out: q.out, ret: q.ret }))}">Apri su Google Flights</a><button class="second" type="button" id="tomiles">Confronta con le miglia</button></div>
    <p class="hint">Prima di pagare ricontrolla prezzo finale, nome come sul documento e condizioni di cambio.</p>`);
  const val = (id) => { const v = $(id, sheet).value; return v === '' ? null : Math.max(0, +v); };
  const draw = () => {
    const a = L.audit({ out, ret, price, separate, insights: separate ? null : live?.insights, bags: val('#a-bags'), transfer: val('#a-tr'), all: ret || separate ? [] : live?.flights || [], mainFrom: q.from.split(',')[0] });
    $('#audit', sheet).innerHTML = a.items.map((i) => `<div class="item"><span class="tag ${i.level}">${{ rischio: 'Rischio', attenzione: 'Attenzione', ok: 'A posto' }[i.level]}</span><b>${esc(i.title)}</b><span class="sub">${esc(i.text)}</span></div>`).join('');
    $('#total', sheet).innerHTML = `<span>${val('#a-bags') == null || val('#a-tr') == null ? 'Totale parziale: mancano dei costi' : 'Costo reale'}<br><span class="sub">${forWho(q)}</span></span><span class="price">${eur(a.total)}</span>`;
  };
  draw();
  $('#a-bags', sheet).oninput = $('#a-tr', sheet).oninput = draw;
  $('#tomiles', sheet).onclick = () => { sheet.close(); if (price != null) $('#m-cash').value = price; go('miglia'); drawMiles(); };
  if (needReturn) $('#returns', sheet).onclick = (e) => {
    if (!out.departureToken) return toast('Google non fornisce i ritorni per questo volo: aprilo su Google Flights.');
    e.target.hidden = true;
    into($('#retout', sheet), 'Carico i ritorni…', async () => {
      const r = await api('flights', { body: { ...q, departureToken: out.departureToken } }); refreshQuota();
      if (!r.flights.length) return '<div class="msg warn">Nessun ritorno trovato.</div>';
      const w = document.createElement('div');
      w.append(...L.rank(r.flights, 'prezzo').slice(0, 6).map((f) => { const c = card(f, () => detail({ out, ret: f, q }), 'Totale con questo ritorno'); c.style.background = 'var(--bg)'; return c; }));
      return w;
    }).then((ok) => { if (!ok) e.target.hidden = false; });
  };
  const sb = $('#sellers', sheet);
  if (sb) sb.onclick = () => {
    sb.hidden = true;
    into($('#sellout', sheet), 'Chiedo venditori e bagagli…', async () => {
      const r = await api('booking', { body: { ...q, bookingToken: (ret || out).bookingToken } }); refreshQuota();
      return `${r.bags.length ? `<div class="item"><b>Bagagli</b><span class="sub">${esc(r.bags.join(' · '))}</span></div>` : ''}${r.options.slice(0, 8).map((o) => `<div class="item">${o.separate ? '<span class="tag attenzione">Biglietti separati</span>' : ''}${o.parts.map((p) => `<div class="row"><b>${esc(p.seller)}${p.title ? `, ${esc(p.title)}` : ''}</b><span>${eur(p.price)}</span></div><span class="sub">${esc([...p.extensions, ...p.bags].join(' · '))}</span>`).join('')}</div>`).join('') || '<div class="msg warn">Nessun venditore indicato da Google.</div>'}`;
    }).then((ok) => { if (!ok) sb.hidden = false; });
  };
}

// ---------- 6. avvisi ----------
function watchSheet(q, best) {
  const liveKind = q.kind === 'live';
  openSheet('Nuovo avviso', `<p class="lead">${esc(q.from)} → ${esc(q.to)}, ${liveKind ? `${esc(fmtDay(q.out))}${q.ret ? ` – ${esc(fmtDay(q.ret))}` : ''}` : esc(monthName(q.month))}</p>
    <form id="wform" class="grid"><div class="field"><label for="w-t">Avvisami sotto (€${liveKind ? ' in totale' : ' a persona'})</label><input id="w-t" type="number" inputmode="numeric" min="1" placeholder="Facoltativo" value="${best ? Math.max(1, Math.floor(best * 0.9)) : ''}"></div>
    <div class="field"><label for="w-e">Controlla ogni</label><select id="w-e"><option value="1" ${liveKind || !status?.tp ? '' : 'selected'}>1 giorno</option><option value="3" ${liveKind || !status?.tp ? 'selected' : ''}>3 giorni</option><option value="7">7 giorni</option></select></div>
    <p class="sub wide" id="w-c"></p><button class="primary wide" type="submit">Crea avviso</button></form>
    <p class="sub">Ti avviso anche se il prezzo cala del 10% dal primo controllo${liveKind ? ' o se Google lo giudica basso per la rotta' : ''}.</p>`);
  const cost = () => { $('#w-c', sheet).textContent = liveKind || !status?.tp ? `Consuma circa ${Math.ceil(30 / $('#w-e', sheet).value)} ricerche al mese.${liveKind || q.trip === 'ow' ? '' : ' Controlla una sola durata, a metà tra le notti minime e massime.'}` : 'Usa i prezzi in cache: non consuma ricerche.'; };
  cost(); $('#w-e', sheet).onchange = cost;
  $('#wform', sheet).onsubmit = (e) => {
    e.preventDefault();
    const body = { ...q, target: $('#w-t', sheet).value, every: $('#w-e', sheet).value };
    if (!liveKind) { body.from = q.from.split(',').slice(0, 2).join(','); body.to = q.to.split(',').slice(0, 2).join(','); }
    busy($('.primary', sheet), async () => { await api('watches', { body }); sheet.close(); toast('Avviso creato.'); go('avvisi'); });
  };
}
async function loadWatches() {
  drawPush();
  await into($('#watches'), 'Carico gli avvisi…', async () => {
    const [{ watches, max }, { alerts }] = await Promise.all([api('watches'), api('alerts')]);
    $('#alerts').innerHTML = alerts.length ? `<h2>Ultime segnalazioni</h2><div class="card">${alerts.map((a) => `<div class="item"><b>${esc(a.title)}</b><span class="sub">${esc(new Date(a.t).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }))}: ${esc(a.text)}</span></div>`).join('')}</div>` : '';
    if (!watches.length) return '<div class="card"><h3>Nessun avviso attivo</h3><p class="sub">Fai una ricerca e tocca “Avvisami se il prezzo scende”.</p><button class="second" data-go="cerca" type="button">Vai alla ricerca</button></div>';
    const w = document.createElement('div');
    for (const x of watches) {
      const c = document.createElement('div'); c.className = 'card';
      const p = x.history.map((h) => h[1]), last = p.at(-1);
      c.innerHTML = `<div class="row"><b>${esc(x.from)} → ${esc(x.to)}</b><span class="price">${last == null ? '' : eur(last)}</span></div>
        <div class="sub">${x.kind === 'mese' ? `${esc(monthName(x.month))}, a persona` : `${esc(fmtDay(x.out))}${x.ret ? ` – ${esc(fmtDay(x.ret))}` : ''}, totale ${x.adults === 1 ? '1 adulto' : `${x.adults} adulti`}`}<br>
        ${x.target ? `Soglia ${eur(x.target)}. ` : ''}Ogni ${x.every === 1 ? 'giorno' : `${x.every} giorni`}. ${x.ended ? 'Concluso: la data è passata.' : x.last ? `Ultimo controllo ${esc(new Date(x.last).toLocaleDateString('it-IT'))}${p.length > 1 ? `, minimo visto ${eur(Math.min(...p))}` : ''}.` : 'Primo controllo domattina.'}</div>
        ${x.error ? `<div class="msg warn">${esc(x.error)}</div>` : ''}<button type="button" class="link">Elimina</button>`;
      $('.link', c).onclick = (e) => busy(e.target, async () => { await api(`watches/${x.id}`, { method: 'DELETE' }); loadWatches(); });
      w.append(c);
    }
    w.insertAdjacentHTML('beforeend', `<p class="sub">Avvisi: ${watches.length} su ${max}.</p>`);
    return w;
  });
}
async function drawPush() {
  const el = $('#pushbox');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { el.innerHTML = '<div class="msg warn">Questo browser non riceve notifiche. Su iPhone installa prima l’app nella schermata Home. Le segnalazioni restano comunque elencate qui.</div>'; return; }
  if (Notification.permission === 'denied') { el.innerHTML = '<div class="msg warn">Le notifiche sono bloccate nelle impostazioni del browser per questo sito.</div>'; return; }
  const reg = await navigator.serviceWorker.getRegistration();
  if (await reg?.pushManager.getSubscription()) { el.innerHTML = ''; return; }
  el.innerHTML = '<button class="primary" type="button" style="margin-bottom:12px">Attiva le notifiche su questo telefono</button>';
  $('button', el).onclick = (e) => busy(e.target, async () => {
    if (await Notification.requestPermission() !== 'granted') throw new Error('Permesso non concesso.');
    const { push } = await api('status');
    const key = Uint8Array.from(atob(push.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    try {
      const r = await api('subscribe', { body: { endpoint: s.endpoint } });
      if (r.status >= 300) throw new Error(`Il servizio di notifica ha risposto ${r.status}.`);
    } catch (err) { await s.unsubscribe(); throw err; }
    toast('Notifiche attive: ne arriva una di prova.'); drawPush();
  });
}

// ---------- 5. miglia ----------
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

// ---------- impostazioni ----------
function drawQuota() { const s = status?.serp, b = $('#quota'); b.hidden = s?.left == null; if (!b.hidden) b.textContent = `${s.left} ricerche rimaste`; }
async function refreshQuota() { try { status = await api('status'); drawQuota(); sync(); } catch { /* il contatore è solo informativo */ } }
function showStatus() {
  $('#password').value = store.get('password') || '';
  if (!store.get('password')) { $('#status').innerHTML = '<p class="sub">È la password APP_PASSWORD scelta durante l’installazione.</p>'; return; }
  into($('#status'), 'Controllo le fonti…', async () => {
    status = await api('status'); drawQuota(); sync();
    const s = status.serp;
    const row = (t, ok, x) => `<div class="item"><span class="tag ${ok ? 'ok' : 'rischio'}">${ok ? 'Collegato' : 'Da configurare'}</span><b>${t}</b><span class="sub">${x}</span></div>`;
    return `<div class="card">${row('Prezzi attuali (SerpApi)', s && !s.error, !s ? 'Manca SERPAPI_KEY sul server.' : s.error ? 'La chiave non risponde: controllala.' : s.left == null ? 'Chiave accettata.' : `${s.left} ricerche rimaste${s.total ? ` su ${s.total} al mese` : ''}.`)}
      ${status.tp ? row('Calendario prezzi (Travelpayouts)', true, 'Token presente sul server.') : row('Calendario prezzi', s && !s.error, 'Usa Google Flights tramite SerpApi: da 1 a 3 ricerche per mese. Travelpayouts è facoltativo.')}</div>`;
  });
}
async function sharePassword(pw) { if ('caches' in window) await (await caches.open('segreto')).put('/_pw', new Response(pw)); }
$('#login').addEventListener('submit', async (e) => { e.preventDefault(); const pw = $('#password').value.trim(); store.set('password', pw); await sharePassword(pw).catch(() => {}); showStatus(); });

// ---------- avvio ----------
const m = store.get('miles'); if (m) for (const [k, v] of Object.entries(m)) { const el = document.getElementById(k); if (el) el.value = v; }
init(); drawMiles();
go(!store.get('password') ? 'impostazioni' : location.hash === '#avvisi' ? 'avvisi' : 'cerca');
if (store.get('password')) refreshQuota();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
