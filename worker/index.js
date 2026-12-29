// Server di Cerca Voli: serve solo agli avvisi. Le ricerche partono direttamente dal telefono verso Kiwi.com e lastminute.com.
import { vapidPublicKey, sendPush, validEndpoint } from './push.js';
import { search, baseArgs, rangeArgs, exactArgs } from '../public/kiwi.js';
import { merge, monthEnd } from '../public/logic.js';

const PER_DEVICE = 5, TOTAL = 20, PER_RUN = 5;
class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const today = () => new Date().toISOString().slice(0, 10);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const num = (v, def, min, max) => {
  if (v == null || v === '') return def;
  if (typeof v !== 'number' || !(v >= min && v <= max)) throw new Bad('Valore non valido.');
  return v;
};
const int = (v, def, min, max) => { const n = num(v, def, min, max); if (n != null && !Number.isInteger(n)) throw new Bad('Valore non valido.'); return n; };
const codes = (l, max) => { if (!Array.isArray(l) || !l.length || l.length > max || !l.every((c) => /^[A-Z]{3}$/.test(c))) throw new Bad('Aeroporti non validi.'); return [...l]; };
const date = (d) => { if (!/^\d{4}-\d\d-\d\d$/.test(d || '') || Number.isNaN(Date.parse(d))) throw new Bad('Data non valida.'); return d; };

export function cleanQuery(b) {
  const q = { from: codes(b.from, 5), to: b.to === 'ANY' ? 'ANY' : codes(b.to, 8), rt: b.rt !== false, adults: int(b.adults, 1, 1, 9), stops: int(b.stops, null, 0, 3) };
  if (b.month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)) throw new Bad('Mese non valido.');
    q.month = b.month; q.weekend = b.weekend === true && q.rt;
    q.minNights = int(b.minNights, 3, 0, 30); q.maxNights = int(b.maxNights, 7, 0, 30);
    if (q.minNights > q.maxNights) throw new Bad('Le notti minime superano le massime.');
  } else {
    q.out = date(b.out); q.ret = q.rt ? date(b.ret) : null;
    if (q.rt && q.ret < q.out) throw new Bad('Il ritorno è prima dell’andata.');
  }
  if (lastDay(q) < today()) throw new Bad('La data è già passata.');
  return q;
}
function cleanPrefs(b = {}, from) {
  return {
    bag: ['cabina', 'stiva'].includes(b.bag) ? b.bag : 'zaino', cabinCost: num(b.cabinCost, 0, 0, 1000), holdCost: num(b.holdCost, 0, 0, 1000),
    ground: Object.fromEntries(from.map((c) => [c, num(b.ground?.[c], 0, 0, 2000)])),
  };
}
const lastDay = (q) => (q.month ? monthEnd(q.month) : q.out);

/** Avvisa sotto la soglia o con un calo del 10%, e non ripete finché non scende di un altro 3%. */
export function decide(w, total) {
  const why = [];
  if (w.target && total <= w.target) why.push(`sotto la tua soglia di € ${w.target}`);
  if (w.base && total <= w.base * 0.9) why.push(`-${Math.round((1 - total / w.base) * 100)}% rispetto al primo controllo`);
  return why.length && (w.notified == null || total < w.notified * 0.97) ? why : null;
}

async function check(w) {
  const { q, p } = w;
  const start = q.month && `${q.month}-01` < today() ? today() : `${q.month}-01`;
  // Una ricerca per aeroporto, come nell'app: insieme, i 15 risultati ne nasconderebbero alcuni.
  // Se una fallisce fallisce tutto, così un prezzo parziale non altera lo storico.
  const flights = (await Promise.all(q.from.map((f) => search({ ...baseArgs(q, [f]), ...(q.month ? rangeArgs(q, start, monthEnd(q.month)) : exactArgs(q)) })))).flat();
  w.last = Date.now();
  if (!flights.length) { w.error = 'Nessun volo trovato'; return null; }
  // Solo Kiwi.com: lastminute.com accetta le ricerche dal telefono ma rifiuta quelle dai server (403).
  const f = merge(flights, p, q.adults).sort((a, b) => a.cost.total - b.cost.total)[0];
  const best = { f, total: f.cost.total };
  w.error = null; w.base ??= best.total;
  w.history = [...w.history, [w.last, best.total]].slice(-90);
  w.found = { total: best.total, from: best.f.out.legs[0].from, city: best.f.city, out: best.f.out.legs[0].dep.slice(0, 10), ret: best.f.back?.legs[0].dep.slice(0, 10) || null, url: best.f.url };
  return best.total;
}

const all = async (env, prefix) => (await Promise.all((await env.DB.list({ prefix })).keys.map(async (k) => ({ key: k.name, v: await env.DB.get(k.name, 'json') })))).filter((x) => x.v);

export async function runChecks(env) {
  const due = (await all(env, 'd:')).filter(({ v }) => !v.ended && Date.now() - (v.last || 0) > 20 * 36e5)
    .sort((a, b) => (a.v.last || 0) - (b.v.last || 0)).slice(0, PER_RUN);
  let alerts = 0;
  for (const { key, v: w } of due) {
    let why = null;
    if (lastDay(w.q) < today()) w.ended = true;
    else try { const t = await check(w); why = t != null && decide(w, t); if (why) w.notified = t; } catch (e) { w.error = e.message; w.last = Date.now(); }
    if (!(await env.DB.get(key))) continue; // eliminato nel frattempo
    // Un avviso concluso resta visibile 30 giorni, poi libera il posto.
    await env.DB.put(key, JSON.stringify(w), w.ended ? { expirationTtl: 30 * 86400 } : undefined);
    if (!why) continue;
    alerts++;
    const dev = key.split(':')[1];
    const old = (await env.DB.get(`al:${dev}`, 'json')) || [];
    await env.DB.put(`al:${dev}`, JSON.stringify([{ t: w.last, title: `${w.found.from} → ${w.found.city}: € ${w.found.total}`, text: why.join(', '), url: w.found.url }, ...old].slice(0, 15)));
    const s = await env.DB.get(`push:${dev}`, 'json');
    try { if (s && [404, 410].includes(await sendPush(env, s.endpoint))) await env.DB.delete(`push:${dev}`); } catch (e) { console.error('push', e.message); }
  }
  return { checked: due.length, alerts };
}

/** eDreams non accetta richieste dai browser: il server inoltra solo questa ricerca, con dati controllati. */
async function edreams(req, b) {
  if (req.headers.get('sec-fetch-site') !== 'same-origin') throw new Bad('Richiesta non consentita.', 403);
  const [origin] = codes([b.from], 1), [destination] = codes([b.to], 1), departure_date = date(b.out), return_date = b.ret ? date(b.ret) : null;
  if (departure_date < today() || (return_date && return_date < departure_date)) throw new Bad('Date non valide.');
  let r;
  try {
    r = await fetch('https://www.edreams.com/ai-travel-assistant/claude/v1/mcp', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'cerca-voli/2.0' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_flights', arguments: { origin, destination, departure_date, return_date, adults: int(b.adults, 1, 1, 9), market: 'it-IT' } } }),
    });
  } catch { throw new Bad('eDreams non risponde.', 502); }
  if (!r.ok) throw new Bad(`eDreams ha risposto con un errore (${r.status}).`, 502);
  return new Response(r.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

async function route(req, env) {
  const path = new URL(req.url).pathname;
  // Codice casuale creato dal telefono: separa gli avvisi di ciascuno senza registrazione.
  const dev = req.headers.get('x-device') || '';
  if (!UUID.test(dev)) throw new Bad('Dispositivo non riconosciuto.', 401);
  const body = async () => { try { return (await req.json()) || {}; } catch { throw new Bad('Richiesta non valida.'); } };
  const id = path.match(/^\/api\/watches\/([0-9a-f-]{36})$/)?.[1];
  if (id && req.method === 'DELETE') { await env.DB.delete(`d:${dev}:${id}`); return { ok: true }; }
  switch (`${req.method} ${path}`) {
    case 'GET /api/watches': return {
      watches: (await all(env, `d:${dev}:`)).map((x) => x.v).sort((a, b) => a.created - b.created), max: PER_DEVICE,
      alerts: (await env.DB.get(`al:${dev}`, 'json')) || [],
    };
    case 'POST /api/watches': {
      const b = await body(), q = cleanQuery(b.q || {});
      const { keys } = await env.DB.list({ prefix: 'd:' });
      if (keys.filter((k) => k.name.startsWith(`d:${dev}:`)).length >= PER_DEVICE) throw new Bad(`Hai già ${PER_DEVICE} avvisi: eliminane uno.`);
      if (keys.length >= TOTAL) throw new Bad('Non ci sono più posti per nuovi avvisi.');
      const w = { id: crypto.randomUUID(), created: Date.now(), q, p: cleanPrefs(b.p, q.from), target: int(b.target, null, 1, 100000), history: [], base: null, notified: null, last: null, error: null, ended: false };
      try { await check(w); } catch (e) { w.error = e.message; }
      // Il prezzo di adesso lo stai già vedendo: avvisa solo se scende ancora.
      const now = w.history[0]?.[1];
      if (now != null && decide(w, now)) w.notified = now;
      await env.DB.put(`d:${dev}:${w.id}`, JSON.stringify(w));
      return w;
    }
    case 'POST /api/edreams': return edreams(req, await body());
    case 'GET /api/push': return { key: await vapidPublicKey(env) };
    case 'POST /api/push': {
      const { endpoint } = await body();
      if (!validEndpoint(endpoint)) throw new Bad('Servizio di notifica non riconosciuto.');
      await env.DB.put(`push:${dev}`, JSON.stringify({ endpoint }));
      return { status: await sendPush(env, endpoint) };
    }
    default: throw new Bad('Indirizzo inesistente.', 404);
  }
}

export default {
  async fetch(req, env) {
    try { const r = await route(req, env); return r instanceof Response ? r : json(r); } catch (e) {
      if (!(e instanceof Bad)) console.error(e.stack || e);
      return json({ error: e instanceof Bad ? e.message : 'Errore del server. Riprova.' }, e.status || 500);
    }
  },
  async scheduled(_e, env, ctx) { ctx.waitUntil(runChecks(env)); },
};
