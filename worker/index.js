// Server di Cerca Voli: tiene segrete le chiavi, interroga le due fonti prezzi e controlla gli avvisi.
import { vapidPublicKey, sendPush, validEndpoint } from './push.js';

const SERP = 'https://serpapi.com';
const TP = 'https://api.travelpayouts.com';
const HUBS = ['STN', 'BGY', 'BCN', 'MAD', 'VIE', 'BUD', 'CRL', 'DUB', 'LIS', 'IST', 'ATH', 'BER'];
const MAX_WATCHES = 8;
const RESERVE = 10; // ricerche SerpApi lasciate sempre a te: gli avvisi non le toccano

class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const json = (b, status = 200) => new Response(JSON.stringify(b), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

// ---------- validazione ----------
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const codes = (v, max = 5) => {
  const l = [...new Set(String(v || '').toUpperCase().split(',').filter(Boolean))];
  if (!l.length || l.length > max || !l.every((c) => /^[A-Z]{3}$/.test(c))) throw new Bad(`Aeroporti non validi (da 1 a ${max} codici).`);
  return l;
};
const date = (v, name) => { if (!DATE.test(v || '')) throw new Bad(`${name} non valida.`); return v; };
const month = (v) => { if (!MONTH.test(v || '')) throw new Bad('Mese non valido.'); return v; };
const int = (v, def, min, max) => {
  if (v == null || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Bad(`Valore non valido: ${v}.`);
  return n;
};
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const nights = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
const today = () => new Date().toISOString().slice(0, 10);

// ---------- SerpApi (Google Flights, prezzi attuali) ----------
async function serp(env, params) {
  if (!env.SERPAPI_KEY) throw new Bad('Manca la chiave SERPAPI_KEY: i prezzi attuali non sono disponibili.', 503);
  const q = new URLSearchParams({ engine: 'google_flights', currency: 'EUR', hl: 'it', gl: 'it', ...params, api_key: env.SERPAPI_KEY });
  const r = await fetch(`${SERP}/search.json?${q}`);
  const b = await r.json().catch(() => ({}));
  if (b.error && /returned any results/i.test(b.error)) return {};
  if (!r.ok || b.error) {
    if (r.status === 401) throw new Bad('SerpApi rifiuta la chiave: controlla SERPAPI_KEY.', 502);
    if (r.status === 429) throw new Bad('Ricerche SerpApi esaurite (mese o ora).', 429);
    throw new Bad(`SerpApi: ${String(b.error || `errore ${r.status}`).slice(0, 200)}`, 502);
  }
  return b;
}

export function normFlight(f) {
  const legs = (f.flights || []).map((l) => ({
    from: l.departure_airport?.id, dep: l.departure_airport?.time || '',
    to: l.arrival_airport?.id, arr: l.arrival_airport?.time || '',
    airline: l.airline || '?', num: l.flight_number || '', duration: l.duration ?? null,
    plane: l.airplane || '', delayed: !!l.often_delayed_by_over_30_min, overnight: !!l.overnight,
  }));
  return {
    price: typeof f.price === 'number' ? f.price : null,
    duration: f.total_duration ?? null, legs,
    layovers: (f.layovers || []).map((x) => ({ id: x.id, name: x.name, duration: x.duration ?? null, overnight: !!x.overnight })),
    airlines: [...new Set(legs.map((l) => l.airline))],
    departureToken: f.departure_token || null, bookingToken: f.booking_token || null,
  };
}

function flightParams(p) {
  const adults = int(p.adults, 1, 1, 9);
  const stops = int(p.stops, null, 0, 2);
  const maxH = int(p.maxHours, null, 1, 60);
  const bags = int(p.bags, 0, 0, 9);
  const out = date(p.out, 'Data di andata');
  if (out < today()) throw new Bad('La data di andata è già passata.');
  const o = {
    departure_id: codes(p.from).join(','), arrival_id: codes(p.to).join(','),
    outbound_date: out, type: p.ret ? '1' : '2', adults: String(adults), sort_by: '2',
  };
  if (p.ret) {
    o.return_date = date(p.ret, 'Data di ritorno');
    if (o.return_date < out) throw new Bad('Il ritorno è prima dell’andata.');
  }
  if (stops != null) o.stops = String(stops + 1);
  if (maxH) o.max_duration = String(maxH * 60);
  if (bags) o.bags = String(Math.min(bags, adults));
  return o;
}

async function flights(env, p) {
  const params = flightParams(p);
  if (p.departureToken) params.departure_token = String(p.departureToken).slice(0, 6000);
  const b = await serp(env, params);
  const i = b.price_insights;
  return {
    flights: [...(b.best_flights || []), ...(b.other_flights || [])].map(normFlight).filter((f) => f.legs.length),
    insights: i ? {
      lowest: i.lowest_price ?? null, level: i.price_level ?? null,
      range: Array.isArray(i.typical_price_range) ? i.typical_price_range : null,
      history: Array.isArray(i.price_history) ? i.price_history : [],
    } : null,
    url: b.search_metadata?.google_flights_url || null, at: Date.now(),
  };
}

async function booking(env, p) {
  if (!p.bookingToken) throw new Bad('Manca il volo da controllare.');
  const params = flightParams(p);
  delete params.sort_by;
  const b = await serp(env, { ...params, booking_token: String(p.bookingToken).slice(0, 6000) });
  const part = (x) => x && {
    seller: x.book_with || '?', price: x.price ?? null, title: x.option_title || '',
    extensions: (x.extensions || []).map(String), bags: (x.baggage_prices || []).map(String),
  };
  const bp = b.baggage_prices || {};
  return {
    options: (b.booking_options || []).map((o) => ({
      separate: !!o.separate_tickets, parts: [part(o.together), part(o.departing), part(o.returning)].filter(Boolean),
    })),
    bags: Array.isArray(bp) ? bp.map(String) : [...new Set(Object.values(bp).flat().map(String))],
    url: b.search_metadata?.google_flights_url || null,
  };
}

async function account(env) {
  if (!env.SERPAPI_KEY) return null;
  try {
    const r = await fetch(`${SERP}/account.json?api_key=${encodeURIComponent(env.SERPAPI_KEY)}`);
    const b = await r.json();
    if (!r.ok || b.error) return { error: true };
    return { left: b.total_searches_left ?? b.plan_searches_left ?? null, total: b.searches_per_month ?? null };
  } catch { return { error: true }; }
}

// ---------- Travelpayouts (prezzi in cache, utili per confrontare molti giorni) ----------
async function tp(env, params) {
  if (!env.TRAVELPAYOUTS_TOKEN) throw new Bad('Manca il token TRAVELPAYOUTS_TOKEN: il calendario prezzi non è disponibile.', 503);
  const q = new URLSearchParams({ currency: 'eur', sorting: 'price', direct: 'false', unique: 'false', page: '1', ...params });
  const r = await fetch(`${TP}/aviasales/v3/prices_for_dates?${q}`, { headers: { 'X-Access-Token': env.TRAVELPAYOUTS_TOKEN } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.success === false) {
    if (r.status === 401 || r.status === 403) throw new Bad('Travelpayouts rifiuta il token: controlla TRAVELPAYOUTS_TOKEN.', 502);
    if (r.status === 429) throw new Bad('Troppe richieste a Travelpayouts: riprova tra un minuto.', 429);
    throw new Bad(`Travelpayouts: ${String(b.error || `errore ${r.status}`).slice(0, 200)}`, 502);
  }
  return (Array.isArray(b.data) ? b.data : []).filter((t) => t.price > 0 && t.departure_at).map((t) => ({
    from: t.origin_airport || t.origin, to: t.destination_airport || t.destination,
    price: Number(t.price), airline: t.airline || '', dep: t.departure_at, ret: t.return_at || null,
    stops: t.transfers ?? null, retStops: t.return_transfers ?? null,
    outMin: t.duration_to || (t.return_at ? null : t.duration) || null, backMin: t.duration_back || null,
    link: typeof t.link === 'string' && t.link.startsWith('/') ? `https://www.aviasales.com${t.link}` : null,
  }));
}

/** Esegue tutto; fallisce solo se falliscono tutte le richieste, altrimenti segnala quante mancano. */
async function gather(jobs) {
  const r = await Promise.allSettled(jobs);
  const ok = r.filter((x) => x.status === 'fulfilled');
  if (!ok.length) throw r[0].reason;
  return { rows: ok.flatMap((x) => x.value), failed: r.length - ok.length };
}

/** Notti da interrogare: Google vuole una durata esatta, quindi al massimo tre ricerche (minimo, metà, massimo). */
export const nightsToTry = (min, max) => [...new Set([min, Math.round((min + max) / 2), max])];

/** Calendario di Google Flights tramite SerpApi: prezzi attuali, 1 ricerca per ogni durata, un aeroporto per lato. */
async function googleDays(env, { from, to, start, end, stops, stay }) {
  const b = await serp(env, {
    engine: 'google_flights_calendar', departure_id: from, arrival_id: to, date_range_start: start, date_range_end: end,
    ...(stay == null ? { type: '2' } : { type: '1', round_trip_days: String(stay) }), ...(stops != null && { stops: String(stops + 1) }),
  });
  return (b.prices || []).filter((x) => x.price > 0 && x.outbound_date).map((x) => ({
    from, to, price: x.price, airline: '', dep: x.outbound_date, ret: stay == null ? null : x.return_date || addDays(x.outbound_date, stay),
    stops: null, retStops: null, outMin: null, backMin: null, link: null,
  }));
}

async function googleCalendar(env, p) {
  const [from] = codes(p.from), [to] = codes(p.to), m = month(p.month), rt = p.trip !== 'ow';
  if (from === to) throw new Bad('Partenza e destinazione coincidono.');
  // Google calcola almeno una notte.
  const min = Math.max(1, int(p.minNights, 3, 0, 30)), max = Math.max(1, int(p.maxNights, 7, 0, 30));
  if (rt && min > max) throw new Bad('Le notti minime superano le massime.');
  const stops = int(p.stops, null, 0, 2);
  const [y, mo] = m.split('-').map(Number);
  const end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const start = `${m}-01` < today() ? today() : `${m}-01`;
  if (end < start) throw new Bad('Il mese è già passato.');
  const all = nightsToTry(min, max);
  const stays = !rt ? [null] : p.quick ? [all[all.length >> 1]] : all;
  const { rows, failed } = await gather(stays.map((stay) => googleDays(env, { from, to, start, end, stops, stay })));
  const list = rows.filter((t) => t.dep.startsWith(m)).sort((a, b) => a.price - b.price);
  const days = {};
  for (const t of list) days[t.dep] ??= t;
  return { source: 'google', days, top: list.slice(0, 30), count: list.length, failed, nights: rt ? stays : null };
}

async function calendar(env, p) {
  if (!env.TRAVELPAYOUTS_TOKEN) return googleCalendar(env, p);
  const from = codes(p.from, 4), to = codes(p.to, 3), m = month(p.month);
  const rt = p.trip !== 'ow';
  const min = int(p.minNights, 3, 0, 30), max = int(p.maxNights, 7, 0, 30);
  if (rt && min > max) throw new Bad('Le notti minime superano le massime.');
  const stops = int(p.stops, null, 0, 2), maxH = int(p.maxHours, null, 1, 60);
  const [y, mo] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const rets = rt ? [...new Set([addDays(`${m}-01`, min).slice(0, 7), addDays(last, max).slice(0, 7), m])].filter((x) => x >= m) : [null];
  const jobs = [];
  for (const o of from) for (const d of to) for (const r of rets) {
    if (o !== d) jobs.push(tp(env, { origin: o, destination: d, departure_at: m, limit: '300', one_way: String(!rt), ...(r && { return_at: r }) }));
  }
  if (!jobs.length) throw new Bad('Partenza e destinazione coincidono.');
  const { rows, failed } = await gather(jobs);
  const seen = new Set();
  // La fonte ragiona per città: scarta gli aeroporti che non hai scelto e i doppioni.
  const list = rows.filter((t) => {
    if (!from.includes(t.from) || !to.includes(t.to) || t.dep.slice(0, 10) < today()) return false;
    if (rt) {
      if (!t.ret) return false;
      const n = nights(t.dep, t.ret);
      if (n < min || n > max) return false;
    }
    if (stops != null && ((t.stops ?? 0) > stops || (t.retStops ?? 0) > stops)) return false;
    if (maxH && ((t.outMin ?? 0) > maxH * 60 || (t.backMin ?? 0) > maxH * 60)) return false;
    const k = [t.from, t.to, t.dep, t.ret, t.airline, t.price].join();
    return !seen.has(k) && seen.add(k);
  }).sort((a, b) => a.price - b.price);
  const days = {};
  for (const t of list) days[t.dep.slice(0, 10)] ??= t;
  return { source: 'cache', days, top: list.slice(0, 30), count: list.length, failed };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

async function season(env, p) {
  const [from] = codes(p.from, 1), [to] = codes(p.to, 1);
  const now = new Date();
  const list = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
  const google = !env.TRAVELPAYOUTS_TOKEN;
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 10, 0)).toISOString().slice(0, 10);
  const { rows, failed } = await gather(google ? [googleDays(env, { from, to, start: today(), end, stops: null, stay: null })]
    : list.map((m) => tp(env, { origin: from, destination: to, departure_at: m, one_way: 'true', limit: '200' })));
  const group = (keys, key) => keys.map((k) => {
    const v = rows.filter((t) => key(t) === k).map((t) => t.price);
    return { k, n: v.length, min: v.length ? Math.min(...v) : null, median: v.length ? Math.round(median(v)) : null };
  });
  return {
    source: google ? 'google' : 'cache', months: group(list, (t) => t.dep.slice(0, 7)),
    weekdays: group([1, 2, 3, 4, 5, 6, 0], (t) => new Date(`${t.dep.slice(0, 10)}T00:00:00Z`).getUTCDay()), failed,
  };
}

async function hubs(env, p) {
  const [from] = codes(p.from, 1), [to] = codes(p.to, 1);
  const d = date(p.date, 'Data');
  const list = HUBS.filter((h) => h !== from && h !== to).slice(0, 10);
  const next = addDays(d, 1);
  const res = await Promise.allSettled(list.map(async (h) => {
    const [a, b, c] = await Promise.all([
      tp(env, { origin: from, destination: h, departure_at: d, one_way: 'true', limit: '30' }),
      tp(env, { origin: h, destination: to, departure_at: d, one_way: 'true', limit: '30' }),
      tp(env, { origin: h, destination: to, departure_at: next, one_way: 'true', limit: '30' }),
    ]);
    let best = null;
    for (const x of a) for (const y of [...b, ...c]) {
      if (!x.outMin) continue;
      const wait = (Date.parse(y.dep) - Date.parse(x.dep)) / 6e4 - x.outMin;
      if (wait < 180 || wait > 1440) continue;
      const price = x.price + y.price;
      if (!best || price < best.price) best = { hub: h, first: x, second: y, wait: Math.round(wait), price, change: x.to !== y.from };
    }
    return best;
  }));
  if (res.every((r) => r.status === 'rejected')) throw res[0].reason;
  return {
    combos: res.map((r) => r.value).filter(Boolean).sort((a, b) => a.price - b.price).slice(0, 5),
    tried: list, failed: res.filter((r) => r.status === 'rejected').length,
  };
}

// ---------- avvisi ----------
const listWatches = async (env) => {
  const { keys } = await env.DB.list({ prefix: 'w:' });
  return (await Promise.all(keys.map((k) => env.DB.get(k.name, 'json')))).filter(Boolean).sort((a, b) => a.created - b.created);
};

function newWatch(b) {
  const w = {
    id: crypto.randomUUID(), created: Date.now(), kind: b.kind === 'mese' ? 'mese' : 'live',
    from: codes(b.from, b.kind === 'mese' ? 2 : 5).join(','), to: codes(b.to, b.kind === 'mese' ? 2 : 5).join(','),
    adults: int(b.adults, 1, 1, 9), stops: int(b.stops, null, 0, 2), maxHours: int(b.maxHours, null, 1, 60),
    target: int(b.target, null, 1, 100000), every: int(b.every, 3, 1, 14),
    history: [], last: null, base: null, notified: null, error: null, ended: false,
  };
  if (w.kind === 'mese') {
    w.month = month(b.month); w.trip = b.trip === 'ow' ? 'ow' : 'rt';
    w.minNights = int(b.minNights, 3, 0, 30); w.maxNights = int(b.maxNights, 7, 0, 30);
    if (w.month < today().slice(0, 7)) throw new Bad('Il mese è già passato.');
  } else {
    w.out = date(b.out, 'Data di andata'); w.ret = b.ret ? date(b.ret, 'Data di ritorno') : null;
    w.bags = int(b.bags, 0, 0, 9);
    flightParams(w);
  }
  return w;
}

/** Decide se avvisare. Non ripete l'avviso finché il prezzo non scende di almeno un altro 3%. */
export function decide(w, price, level) {
  const reasons = [];
  if (w.target && price <= w.target) reasons.push(`sotto la tua soglia di € ${w.target}`);
  if (w.base && price <= w.base * 0.9) reasons.push(`-${Math.round((1 - price / w.base) * 100)}% rispetto al primo controllo`);
  if (level === 'low') reasons.push('prezzo basso per la rotta secondo Google');
  return reasons.length && (w.notified == null || price < w.notified * 0.97) ? reasons : null;
}

async function checkWatch(env, w) {
  let price, level = null;
  if (w.kind === 'mese') price = (await calendar(env, { ...w, quick: true })).top[0]?.price;
  else {
    const r = await flights(env, w);
    const p = r.flights.map((f) => f.price).filter((x) => x != null);
    price = p.length ? Math.min(...p) : undefined; level = r.insights?.level;
  }
  w.last = Date.now(); w.error = price == null ? 'Nessun prezzo trovato' : null;
  if (price == null) return null;
  w.base ??= price;
  w.history = [...w.history, [w.last, price]].slice(-120);
  const reasons = decide(w, price, level);
  if (!reasons) return null;
  w.notified = price;
  return { t: w.last, id: w.id, title: `${w.from.split(',')[0]} → ${w.to.split(',')[0]}: € ${price}`, text: reasons.join(', ') };
}

async function notify(env, alerts) {
  if (!alerts.length) return;
  const old = (await env.DB.get('alerts', 'json')) || [];
  await env.DB.put('alerts', JSON.stringify([...alerts, ...old].slice(0, 20)));
  const { keys } = await env.DB.list({ prefix: 'sub:' });
  await Promise.all(keys.map(async ({ name }) => {
    const s = await env.DB.get(name, 'json');
    try { if (s && [404, 410].includes(await sendPush(env, s.endpoint))) await env.DB.delete(name); } catch (e) { console.error('push', e.message); }
  }));
}

export async function runChecks(env) {
  const due = (await listWatches(env)).filter((w) => !w.ended && (!w.last || Date.now() - w.last > w.every * 864e5 - 36e5 * 2))
    .sort((a, b) => (a.last || 0) - (b.last || 0));
  let budget = 40; // Cloudflare gratuito: 50 richieste esterne per esecuzione
  const paid = (w) => w.kind === 'live' || !env.TRAVELPAYOUTS_TOKEN; // consuma ricerche SerpApi
  let left = due.some(paid) ? (await account(env))?.left ?? null : null;
  const alerts = [];
  for (const w of due) {
    if (w.kind === 'mese' ? w.month < today().slice(0, 7) : w.out < today()) w.ended = true;
    else {
      const cost = paid(w) ? 1 : w.from.split(',').length * w.to.split(',').length * 3;
      if (cost > budget) continue;
      if (paid(w) && left != null && left <= RESERVE) w.error = `Controllo saltato: restano solo ${left} ricerche SerpApi`;
      else {
        budget -= cost;
        if (paid(w) && left != null) left--;
        try { const a = await checkWatch(env, w); if (a) alerts.push(a); } catch (e) { w.error = e.message; w.last = Date.now(); }
      }
    }
    // Se nel frattempo l'hai eliminato, non farlo ricomparire.
    if (await env.DB.get(`w:${w.id}`)) await env.DB.put(`w:${w.id}`, JSON.stringify(w));
  }
  await notify(env, alerts);
  return { checked: due.length, alerts: alerts.length };
}

// ---------- accesso e rotte ----------
const sha = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function auth(req, env) {
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 8) throw new Bad('Server da completare: imposta APP_PASSWORD (almeno 8 caratteri).', 503);
  let given = '';
  try { given = decodeURIComponent(req.headers.get('x-password') || ''); } catch { /* resta vuota */ }
  const [a, b] = await Promise.all([sha(given), sha(env.APP_PASSWORD)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (diff) throw new Bad('Password errata.', 401);
}

async function route(req, env) {
  const url = new URL(req.url);
  const p = Object.fromEntries(url.searchParams);
  const body = async () => { try { return (await req.json()) || {}; } catch { throw new Bad('Richiesta non valida.'); } };
  await auth(req, env);
  const id = url.pathname.match(/^\/api\/watches\/([0-9a-f-]{36})$/)?.[1];
  if (id && req.method === 'DELETE') { await env.DB.delete(`w:${id}`); return { ok: true }; }
  switch (`${req.method} ${url.pathname}`) {
    case 'GET /api/status': return { serp: await account(env), tp: !!env.TRAVELPAYOUTS_TOKEN, push: await vapidPublicKey(env) };
    case 'GET /api/calendar': return calendar(env, p);
    case 'GET /api/season': return season(env, p);
    case 'GET /api/hubs': return hubs(env, p);
    case 'POST /api/flights': return flights(env, await body());
    case 'POST /api/booking': return booking(env, await body());
    case 'GET /api/watches': return { watches: await listWatches(env), max: MAX_WATCHES };
    case 'POST /api/watches': {
      const w = newWatch(await body());
      if ((await listWatches(env)).length >= MAX_WATCHES) throw new Bad(`Hai già ${MAX_WATCHES} avvisi: eliminane uno.`);
      await env.DB.put(`w:${w.id}`, JSON.stringify(w));
      return w;
    }
    case 'GET /api/alerts': return { alerts: (await env.DB.get('alerts', 'json')) || [] };
    case 'POST /api/subscribe': {
      const { endpoint } = await body();
      if (!validEndpoint(endpoint)) throw new Bad('Servizio di notifica non riconosciuto.');
      const key = [...(await sha(endpoint))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('');
      await env.DB.put(`sub:${key}`, JSON.stringify({ endpoint }));
      return { status: await sendPush(env, endpoint) };
    }
    default: throw new Bad('Indirizzo inesistente.', 404);
  }
}

/** Chi installa senza le chiavi scrive "dopo": vale come chiave mancante. */
const clean = (env) => {
  const key = (v) => { const t = (v || '').trim(); return t && t.toLowerCase() !== 'dopo' ? t : undefined; };
  return { ...env, APP_PASSWORD: env.APP_PASSWORD?.trim(), SERPAPI_KEY: key(env.SERPAPI_KEY), TRAVELPAYOUTS_TOKEN: key(env.TRAVELPAYOUTS_TOKEN) };
};

export default {
  async fetch(req, env) {
    try { return json(await route(req, clean(env))); } catch (e) {
      if (!(e instanceof Bad)) console.error(e.stack || e);
      return json({ error: e instanceof Bad ? e.message : 'Errore del server. Riprova.' }, e.status || 500);
    }
  },
  async scheduled(_e, env, ctx) { ctx.waitUntil(runChecks(clean(env))); },
};
