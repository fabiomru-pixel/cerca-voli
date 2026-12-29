// Logica pura: piano di ricerca, costo reale, verdetto, controllo finale, miglia.
import { AIRPORTS, BY_CODE } from './airports.js';
import { baseArgs, rangeArgs, exactArgs } from './kiwi.js';

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function searchAirports(q, limit = 7) {
  const t = norm(q.trim());
  if (!t) return [];
  const score = (a) => (a.code.toLowerCase() === t ? 0 : norm(a.city).startsWith(t) ? 1 : norm(a.name).startsWith(t) ? 2 : norm(a.country).startsWith(t) ? 3 : norm(`${a.city} ${a.name}`).includes(t) ? 4 : 9);
  return AIRPORTS.map((a) => [score(a), a]).filter(([s]) => s < 9).sort((x, y) => x[0] - y[0]).slice(0, limit).map(([, a]) => a);
}
/** Destinazioni: prima la città intera (tutti i suoi aeroporti), poi i singoli aeroporti. */
export function searchPlaces(q) {
  const list = searchAirports(q, 8), res = [], seen = new Set();
  for (const a of list) {
    const city = AIRPORTS.filter((x) => x.city === a.city && x.country === a.country).map((x) => x.code);
    if (city.length > 1 && !seen.has(a.city) && a.code.toLowerCase() !== q.trim().toLowerCase()) { seen.add(a.city); res.push({ label: `${a.city}, tutti gli aeroporti`, sub: city.join(', '), codes: city }); }
  }
  return [...res, ...list.map((a) => ({ label: `${a.city}, ${a.name}`, sub: `${a.code}, ${a.country}`, codes: [a.code] }))].slice(0, 8);
}
export function nearby(code, radius, limit = 4) {
  const c = BY_CODE.get(code);
  return !c ? [] : AIRPORTS.filter((a) => a.code !== code).map((a) => ({ ...a, km: Math.round(km(c, a)) })).filter((a) => a.km <= radius).sort((a, b) => a.km - b.km).slice(0, limit);
}

export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
export const monthEnd = (m) => { const [y, n] = m.split('-').map(Number); return new Date(Date.UTC(y, n, 0)).toISOString().slice(0, 10); };
export const shiftMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };

export function chunks(start, end, size) {
  const r = [];
  for (let a = start; a <= end; a = addDays(a, size)) r.push([a, addDays(a, size - 1) > end ? end : addDays(a, size - 1)]);
  return r;
}
/** Coppie venerdì-sabato; se il periodo comincia di sabato, quel sabato da solo. */
export function weekends(start, end) {
  const r = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (w === 5) r.push([d, addDays(d, 1)]); else if (w === 6 && d === start) r.push([d, d]);
  }
  return r;
}

/**
 * Le ricerche di una "caccia". group 'richiesta' = quello che hai chiesto; 'alternativa' = altre date.
 * Un giro per aeroporto evita che il più economico nasconda gli altri (ogni risposta ha al massimo 15 voli).
 */
export function plan(q, today) {
  const later = (d) => (d < today ? today : d);
  const jobs = [];
  if (!q.month) {
    for (const f of q.from) jobs.push({ group: 'richiesta', args: { ...baseArgs(q, [f]), ...exactArgs(q) } });
    if (q.to !== 'ANY') jobs.push({ group: 'alternativa', args: { ...baseArgs(q), ...exactArgs(q, 3) } });
    return jobs;
  }
  const start = later(`${q.month}-01`), end = monthEnd(q.month);
  for (const f of q.from) jobs.push({ group: 'richiesta', args: { ...baseArgs(q, [f]), ...rangeArgs(q, start, end) } });
  for (const [a, b] of q.weekend ? weekends(start, end) : chunks(start, end, 8)) {
    jobs.push({ group: 'richiesta', week: a, weekEnd: b, args: { ...baseArgs(q), ...rangeArgs(q, a, b) } });
  }
  if (q.to !== 'ANY') for (const n of [-1, 1]) {
    const m = shiftMonth(q.month, n);
    if (monthEnd(m) >= today) jobs.push({ group: 'alternativa', args: { ...baseArgs(q), ...rangeArgs(q, later(`${m}-01`), monthEnd(m)) } });
  }
  return jobs;
}

/** Costo reale: biglietto + bagaglio non incluso (stima tua) + tragitto casa-aeroporto. */
export function realCost(f, p, adults) {
  const share = f.back ? 1 : 0.5;
  const need = p.bag === 'stiva' ? ['hold', p.holdCost] : p.bag === 'cabina' ? ['cabin', p.cabinCost] : null;
  const missing = need ? Math.max(0, adults - f.bags[need[0]]) : 0;
  const bag = missing * (need?.[1] || 0) * share;
  const g = (c) => p.ground?.[c] || 0;
  const ground = g(f.out.legs[0].from) / 2 + (f.back ? g(f.back.legs.at(-1).to) / 2 : 0);
  return { ticket: f.price, bag, missing, ground, total: Math.round(f.price + bag + ground) };
}

const flightKey = (f) => [f.out, f.back].filter(Boolean).map((l) => `${l.legs[0].from}${l.legs[0].dep}${l.legs.at(-1).to}${l.legs.at(-1).arr}`).join('|');
/** Stesso volo su più siti = una sola voce, con tutte le offerte; vale quella col costo reale più basso. */
export function merge(flights, p, adults) {
  const m = new Map();
  for (const f of flights) {
    const k = flightKey(f), o = { source: f.source, official: !!f.official, member: f.member || null, noBagInfo: !!f.noBagInfo, price: f.price, bags: f.bags, url: f.url, cost: realCost(f, p, adults) };
    let e = m.get(k);
    if (!e) m.set(k, (e = { ...f, id: k, offers: [] }));
    else {
      if (f.source === 'Kiwi.com' && e.source !== 'Kiwi.com') Object.assign(e, { source: f.source, out: f.out, back: f.back, airlines: f.airlines, city: f.city, country: f.country }); // dettaglio scali
      if (f.group === 'richiesta') e.group = 'richiesta';
    }
    const i = e.offers.findIndex((x) => x.source === o.source);
    if (i < 0) e.offers.push(o); else if (o.cost.total < e.offers[i].cost.total) e.offers[i] = o;
  }
  for (const e of m.values()) {
    // A parità di costo vince il sito della compagnia: assistenza diretta e nessun intermediario.
    e.offers.sort((a, b) => a.cost.total - b.cost.total || b.official - a.official || a.price - b.price);
    const { price, bags, url, cost } = e.offers[0];
    Object.assign(e, { price, bags, url, cost });
  }
  return [...m.values()];
}

/** Unisce i risultati, calcola il costo reale e prepara il verdetto. */
export function judge(results, q, p) {
  const weeks = [], raw = [];
  for (const { job, flights } of results) {
    if (job.week) weeks.push({ from: job.week, to: job.weekEnd, best: flights.length ? Math.min(...flights.map((f) => realCost(f, p, q.adults).total)) : null });
    raw.push(...flights.map((f) => ({ ...f, group: job.group })));
  }
  const order = (a, b) => a.cost.total - b.cost.total || a.out.duration + (a.back?.duration || 0) - b.out.duration - (b.back?.duration || 0);
  const all = merge(raw, p, q.adults).sort(order);
  const asked = all.filter((f) => f.group === 'richiesta');
  const home = q.from[0];
  const usual = q.to === 'ANY' ? null : asked.find((f) => f.out.legs[0].from === home && (!f.back || f.back.legs.at(-1).to === home)) || null;
  const best = asked[0] || null;
  const alt = all.find((f) => f.group === 'alternativa' && (!best || f.cost.total < best.cost.total)) || null;
  // Lista varia: non più di 2 opzioni con lo stesso volo di andata, una sola per città se cerchi ovunque.
  const seen = new Map(), list = [];
  for (const f of asked) {
    const k = q.to === 'ANY' ? f.city : f.out.legs.map((l) => l.num + l.dep).join();
    const n = seen.get(k) || 0;
    if (n >= (q.to === 'ANY' ? 1 : 2)) continue;
    seen.set(k, n + 1); list.push(f);
  }
  return { best, usual, alt, saving: best && usual ? usual.cost.total - best.cost.total : null, list, weeks: weeks.sort((a, b) => (a.from < b.from ? -1 : 1)) };
}

/** Le combinazioni migliori da ricontrollare su un secondo sito (che accetta solo date esatte e rientro nello stesso aeroporto). */
export function toCheck(r, limit = 5) {
  const seen = new Set(), res = [];
  for (const f of [r.best, r.usual, r.alt, ...r.list]) {
    if (!f) continue;
    const from = f.out.legs[0].from, to = f.out.legs.at(-1).to;
    if (f.back && f.back.legs.at(-1).to !== from) continue;
    const c = { group: f.group, from, to, out: f.out.legs[0].dep.slice(0, 10), ret: f.back?.legs[0].dep.slice(0, 10) || null };
    const k = [from, to, c.out, c.ret].join();
    if (!seen.has(k) && res.length < limit) { seen.add(k); res.push(c); }
  }
  return res;
}

// ---------- viaggi a più tappe ----------
const permutations = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => permutations([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
export const tourOrders = (q) => { const id = q.tour.map((_, i) => i); return q.free ? permutations(id) : [id]; };
const tourWindow = (q, today) => (q.month ? [`${q.month}-01` < today ? today : `${q.month}-01`, monthEnd(q.month)] : [q.out, q.out]);

/** Una ricerca di sola andata per ogni tratta possibile, divisa in periodi. 'H' è casa, i numeri sono le tappe. */
export function tourPlan(q, today, budget = 40) {
  const [start, end] = tourWindow(q, today), edges = new Map();
  for (const o of tourOrders(q)) {
    let a = start, b = end;
    ['H', ...o].forEach((x, k) => {
      const y = k < o.length ? o[k] : 'H', key = `${x}>${y}`, e = edges.get(key);
      edges.set(key, e ? [a < e[0] ? a : e[0], b > e[1] ? b : e[1]] : [a, b]);
      if (y !== 'H') { a = addDays(a, q.tour[y].min); b = addDays(b, q.tour[y].max + 1); } // +1: si può arrivare il giorno dopo
    });
  }
  const make = (size) => [...edges].flatMap(([edge, [a, b]]) => chunks(a, b, size).map(([s, e]) => ({ edge, s, e })));
  let size = 3, l = make(size);
  while (l.length > budget && size < 40) l = make(++size);
  const codes = (x) => (x === 'H' ? q.from : q.tour[x].codes);
  return l.map(({ edge, s, e }) => {
    const [x, y] = edge.split('>');
    return { edge, args: { ...baseArgs({ ...q, from: codes(x), to: codes(y) }), ...rangeArgs({ rt: false }, s, e) } };
  });
}

/** Combina le tratte rispettando le notti di ogni tappa e trova il totale più basso, per ogni ordine possibile. */
export function solveTour(results, q, p, today) {
  const [start, end] = tourWindow(q, today), pools = new Map(), g = Object.fromEntries(q.from.map((c) => [c, p.ground?.[c] || 0]));
  for (const { job, flights } of results) pools.set(job.edge, [...(pools.get(job.edge) || []), ...flights]);
  for (const [k, v] of pools) pools.set(k, merge(v, { ...p, ground: g }, q.adults));
  const pool = (x, y) => pools.get(`${x}>${y}`) || [];
  const exact = (f) => f.cost.ticket + f.cost.bag + f.cost.ground;
  const trips = [];
  for (const o of tourOrders(q)) {
    let layer = pool('H', o[0]).filter((f) => { const d = f.out.legs[0].dep.slice(0, 10); return d >= start && d <= end; }).map((f) => ({ legs: [f], sum: exact(f) }));
    o.forEach((x, k) => {
      const t = q.tour[x], next = [];
      for (const f of pool(x, k + 1 < o.length ? o[k + 1] : 'H')) {
        let best = null;
        for (const prev of layer) {
          const arr = prev.legs.at(-1).out.legs.at(-1).arr, n = nightsBetween(arr, f.out.legs[0].dep);
          if (n >= t.min && n <= t.max && (n > 0 || minutesApart(arr, f.out.legs[0].dep) >= 180) && (!best || prev.sum < best.sum)) best = prev;
        }
        if (best) next.push({ legs: [...best.legs, f], sum: best.sum + exact(f) });
      }
      layer = next;
    });
    const fixed = o.every((x, i) => x === i);
    for (const t of layer) {
      const last = t.legs.at(-1).out.legs.at(-1).to, ground = t.legs[0].cost.ground + (g[last] || 0) / 2;
      const ticket = t.legs.reduce((s, f) => s + f.cost.ticket, 0), bag = t.legs.reduce((s, f) => s + f.cost.bag, 0);
      trips.push({ legs: t.legs, order: o, fixed, cost: { ticket, bag, ground, missing: t.legs.some((f) => f.cost.missing) ? 1 : 0, total: Math.round(ticket + bag + ground) } });
    }
  }
  trips.sort((a, b) => a.cost.total - b.cost.total);
  const seen = new Map(), list = trips.filter((t) => { const k = t.legs[0].id, n = seen.get(k) || 0; seen.set(k, n + 1); return n < 2; }).slice(0, 12);
  return { best: trips[0] || null, fixed: trips.find((t) => t.fixed) || null, list };
}
/** Ricalcola il totale dopo che il prezzo di una tratta è cambiato (il tragitto resta uguale). */
export function retotal(t) {
  const ticket = t.legs.reduce((s, f) => s + f.cost.ticket, 0), bag = t.legs.reduce((s, f) => s + f.cost.bag, 0);
  t.cost = { ...t.cost, ticket, bag, total: Math.round(ticket + bag + t.cost.ground) };
  return t;
}
/** Tappe in cui si arriva in un aeroporto e si riparte da un altro. */
export const airportChanges = (t) => t.legs.slice(1).map((f, i) => [t.legs[i].out.legs.at(-1).to, f.out.legs[0].from]).filter(([a, b]) => a !== b)
  .map(([a, b]) => ({ level: 'attenzione', title: `Arrivi a ${a} ma riparti da ${b}`, text: 'Metti in conto tempo e costo dello spostamento: non sono nel totale.' }));
const minutesApart = (a, b) => Math.round((Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 6e4);

const hm = (s) => +s.slice(11, 13) * 60 + +s.slice(14, 16);
export const dur = (m) => (m == null ? 'n.d.' : [m >= 60 && `${Math.floor(m / 60)}h`, (m % 60 || m < 60) && `${m % 60}m`].filter(Boolean).join(' '));

/** Controllo prima di pagare. Segnala come ignoto quello che non si sa. */
export function audit(f, q, p, name = 'Volo') {
  const items = [];
  const add = (level, title, text) => items.push({ level, title, text });
  const side = (l, name) => {
    l.layovers.forEach((x) => {
      if (x.at !== x.next) add('rischio', `${name}: cambio aeroporto`, `Arrivi a ${x.at} e riparti da ${x.next}: il trasferimento è a tuo carico.`);
      if (x.minutes < 60) add('rischio', `${name}: scalo cortissimo a ${x.at}`, `${dur(x.minutes)}: basta poco ritardo per perdere la coincidenza.`);
      else if (x.minutes < 90) add('attenzione', `${name}: scalo stretto a ${x.at}`, `${dur(x.minutes)} per cambiare volo.`);
      else if (x.minutes > 300) add('attenzione', `${name}: scalo lungo a ${x.at}`, `${dur(x.minutes)}${x.overnight ? ', con la notte in mezzo' : ''}: conta pasti ed eventuale hotel.`);
    });
    if (l.stops > l.layovers.length) add('attenzione', `${name}: ${l.stops === 1 ? 'uno scalo' : `${l.stops} scali`} da verificare`, 'Il sito non comunica aeroporto e durata dello scalo: controllali prima di pagare.');
    if (new Set(l.legs.map((x) => x.airline)).size > 1) add('rischio', `${name}: scalo tra compagnie diverse`, 'Potrebbe non essere un biglietto unico: verifica chi ti protegge se perdi la coincidenza e se devi ritirare il bagaglio.');
    if (hm(l.legs[0].dep) < 390) add('attenzione', `${name}: partenza alle ${l.legs[0].dep.slice(11, 16)}`, 'Controlla se ci sono mezzi per l’aeroporto a quell’ora.');
    const a = hm(l.legs.at(-1).arr);
    if (a >= 1350 || a < 300) add('attenzione', `${name}: arrivo alle ${l.legs.at(-1).arr.slice(11, 16)}`, 'I mezzi pubblici potrebbero essere finiti.');
  };
  side(f.out, f.back ? 'Andata' : name);
  if (f.back) {
    side(f.back, 'Ritorno');
    const a = f.out.legs[0].from, b = f.back.legs.at(-1).to;
    if (a !== b) add('attenzione', `Parti da ${a} e rientri a ${b}`, 'Non lasciare l’auto in aeroporto: servono treno, bus o un passaggio.');
    const x = f.out.legs.at(-1).to, y = f.back.legs[0].from;
    if (x !== y) add('attenzione', `Arrivi a ${x} ma riparti da ${y}`, 'Metti in conto lo spostamento a destinazione.');
    const set = (l) => [...new Set(l.legs.map((s) => s.airline))].join();
    if (set(f.out) !== set(f.back)) add('attenzione', 'Compagnie diverse tra andata e ritorno', 'Probabilmente sono due biglietti separati: se salta uno, l’altro non viene rimborsato.');
  }
  const c = realCost(f, p, q.adults);
  if (c.missing) add('attenzione', 'Bagaglio non incluso', `Nel totale ho aggiunto la tua stima di € ${Math.round(c.bag)}: il costo vero lo vedi prima di pagare.`);
  else if (p.bag !== 'zaino') add('ok', 'Il bagaglio che ti serve risulta incluso', 'Ricontrolla dimensioni e peso prima di pagare.');
  const off = f.offers?.find((o) => o.official), ag = f.offers?.find((o) => !o.official);
  if (off && ag && off.price < ag.price - 0.5) add('ok', 'Conviene comprare dalla compagnia', `Sul sito ufficiale risparmi € ${Math.round(ag.price - off.price)} rispetto a ${ag.source}, con assistenza diretta.`);
  else if (off && ag && off.price <= ag.price + 0.5) add('ok', 'Sul sito della compagnia costa uguale', 'Meglio comprare lì: l’assistenza è diretta e non c’è un intermediario.');
  else if (off && ag) add('attenzione', `Dalla compagnia costa € ${Math.round(off.price - ag.price)} in più`, `${ag.source} è più economico, ma per cambi e rimborsi dovrai passare dall’agenzia.`);
  else if (f.airlines.length === 1) add('attenzione', `Controlla anche il sito di ${f.airlines[0]}`, 'Non posso leggere il suo prezzo in automatico: può costare meno e l’assistenza è diretta.');
  const order = { rischio: 0, attenzione: 1, ok: 2 };
  return items.sort((a, b) => order[a.level] - order[b.level]);
}

const compact = (d) => d.slice(2).replaceAll('-', '');
/** Skyscanner non ha un accesso pubblico ai prezzi: si apre la sua ricerca già compilata. */
export function skyscannerLink({ from, to, out, ret, adults = 1 }) {
  return `https://www.skyscanner.it/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${compact(out)}/${ret ? `${compact(ret)}/` : ''}?adultsv2=${adults}&cabinclass=economy&rtn=${ret ? 1 : 0}`;
}
export function googleLink({ from, to, out, ret }) {
  return `https://www.google.com/travel/flights?hl=it&curr=EUR&q=${encodeURIComponent(`Flights from ${from} to ${to} on ${out}${ret ? ` through ${ret}` : ' one way'}`)}`;
}

/** Miglia o denaro. Restituisce null se mancano i dati di base. */
export function miles({ cash, miles: m, taxes = 0, ratio = 1, bonus = 0, worth = null, buy = null }) {
  if (!(cash > 0) || !(m > 0) || !(ratio > 0)) return null;
  const saved = cash - taxes, points = Math.ceil((m * ratio) / (1 + bonus / 100)), perPoint = (saved * 100) / points;
  const verdict = saved <= 0 ? 'denaro' : worth > 0 ? (perPoint >= worth ? 'miglia' : 'denaro') : 'soglia';
  return { perMile: (saved * 100) / m, perPoint, points, saved, buyTotal: buy > 0 ? (m * buy) / 100 + taxes : null, verdict };
}
