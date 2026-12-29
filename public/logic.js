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
  for (let a = start; a <= end; a = addDays(a, 8)) {
    const b = addDays(a, 7) > end ? end : addDays(a, 7);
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

/** Unisce i risultati, calcola il costo reale e prepara il verdetto. */
export function judge(results, q, p) {
  const byId = new Map();
  const weeks = [];
  for (const { job, flights } of results) {
    const mine = flights.map((f) => ({ ...f, cost: realCost(f, p, q.adults), group: job.group }));
    if (job.week) weeks.push({ from: job.week, to: job.weekEnd, best: mine.length ? Math.min(...mine.map((f) => f.cost.total)) : null });
    for (const f of mine) if (byId.get(f.id)?.group !== 'richiesta') byId.set(f.id, f);
  }
  const order = (a, b) => a.cost.total - b.cost.total || a.out.duration + (a.back?.duration || 0) - b.out.duration - (b.back?.duration || 0);
  const all = [...byId.values()].sort(order);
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

const hm = (s) => +s.slice(11, 13) * 60 + +s.slice(14, 16);
export const dur = (m) => (m == null ? 'n.d.' : [m >= 60 && `${Math.floor(m / 60)}h`, (m % 60 || m < 60) && `${m % 60}m`].filter(Boolean).join(' '));

/** Controllo prima di pagare. Segnala come ignoto quello che non si sa. */
export function audit(f, q, p) {
  const items = [];
  const add = (level, title, text) => items.push({ level, title, text });
  const side = (l, name) => {
    l.layovers.forEach((x) => {
      if (x.at !== x.next) add('rischio', `${name}: cambio aeroporto`, `Arrivi a ${x.at} e riparti da ${x.next}: il trasferimento è a tuo carico.`);
      if (x.minutes < 60) add('rischio', `${name}: scalo cortissimo a ${x.at}`, `${dur(x.minutes)}: basta poco ritardo per perdere la coincidenza.`);
      else if (x.minutes < 90) add('attenzione', `${name}: scalo stretto a ${x.at}`, `${dur(x.minutes)} per cambiare volo.`);
      else if (x.minutes > 300) add('attenzione', `${name}: scalo lungo a ${x.at}`, `${dur(x.minutes)}${x.overnight ? ', con la notte in mezzo' : ''}: conta pasti ed eventuale hotel.`);
    });
    if (new Set(l.legs.map((x) => x.airline)).size > 1) add('rischio', `${name}: scalo tra compagnie diverse`, 'Potrebbe non essere un biglietto unico: verifica chi ti protegge se perdi la coincidenza e se devi ritirare il bagaglio.');
    if (hm(l.legs[0].dep) < 390) add('attenzione', `${name}: partenza alle ${l.legs[0].dep.slice(11, 16)}`, 'Controlla se ci sono mezzi per l’aeroporto a quell’ora.');
    const a = hm(l.legs.at(-1).arr);
    if (a >= 1350 || a < 300) add('attenzione', `${name}: arrivo alle ${l.legs.at(-1).arr.slice(11, 16)}`, 'I mezzi pubblici potrebbero essere finiti.');
  };
  side(f.out, f.back ? 'Andata' : 'Volo');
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
  if (f.airlines.length === 1) add('ok', `Tutto con ${f.airlines[0]}`, 'Prima di comprare confronta il prezzo sul suo sito: può costare meno e l’assistenza è diretta.');
  const order = { rischio: 0, attenzione: 1, ok: 2 };
  return items.sort((a, b) => order[a.level] - order[b.level]);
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
