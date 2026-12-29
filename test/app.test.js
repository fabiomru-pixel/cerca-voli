import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { decide, runChecks, normFlight } from '../worker/index.js';
import { AIRPORTS, BY_CODE } from '../public/airports.js';
import * as L from '../public/logic.js';
import { kv, day, fakeFetch, serpBody } from './fake.js';

const setup = (over = {}) => {
  const calls = [];
  globalThis.fetch = fakeFetch(calls);
  return { calls, env: { DB: kv(), APP_PASSWORD: 'prova-12345', SERPAPI_KEY: 'chiave-segreta', TRAVELPAYOUTS_TOKEN: 'tok', ...over } };
};
const call = async (env, path, body, method = body ? 'POST' : 'GET', pw = 'prova-12345') => {
  const r = await worker.fetch(new Request(`https://x.test${path}`, { method, headers: { 'x-password': encodeURIComponent(pw) }, body: body && JSON.stringify(body) }), env);
  return { s: r.status, b: await r.json() };
};
const nextMonth = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 7); };

test('aeroporti: codici unici, coordinate valide, ricerca in italiano', () => {
  assert.equal(BY_CODE.size, AIRPORTS.length);
  for (const a of AIRPORTS) assert.ok(/^[A-Z]{3}$/.test(a.code) && Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180 && a.country, a.code);
  assert.equal(L.searchAirports('londra').length, 5);
  assert.equal(L.searchAirports('malaga')[0].code, 'AGP');
  assert.deepEqual(L.nearby('FLR', 100).map((a) => a.code), ['PSA', 'BLQ']);
  assert.ok(L.nearby('FLR', 200, 9).every((a) => a.km <= 200));
});

test('accesso: chiuso senza password, chiavi mai restituite', async () => {
  const { env, calls } = setup();
  assert.equal((await call(env, '/api/status', null, 'GET', 'sbagliata')).s, 401);
  assert.equal(calls.length, 0);
  assert.equal((await call(setup({ APP_PASSWORD: undefined }).env, '/api/status')).s, 503);
  assert.equal((await call(setup({ APP_PASSWORD: 'corta' }).env, '/api/status', null, 'GET', 'corta')).s, 503);
  const ok = await call(env, '/api/status');
  assert.equal(ok.b.serp.left, 238);
  assert.ok(!JSON.stringify(ok.b).includes('segreta'));
});

test('voli attuali: parametri giusti verso SerpApi', async () => {
  const { env, calls } = setup();
  const r = await call(env, '/api/flights', { from: 'FLR,PSA', to: 'LHR', out: day(30), ret: day(35), stops: 1, maxHours: 8, adults: 2, bags: 5 });
  assert.equal(r.s, 200);
  const q = calls[0].url.searchParams;
  assert.deepEqual(['departure_id', 'type', 'stops', 'max_duration', 'bags', 'return_date'].map((k) => q.get(k)), ['FLR,PSA', '1', '2', '480', '2', day(35)]);
  assert.equal(r.b.flights.length, 3);
  assert.equal(r.b.flights[2].price, null);
  assert.equal(r.b.insights.history.length, 40);
});

test('richieste sbagliate fermate prima di spendere ricerche', async () => {
  const { env, calls } = setup();
  for (const b of [{ from: 'FIRENZE', to: 'LHR', out: day(9) }, { from: 'FLR', to: 'LHR', out: day(-3) }, { from: 'FLR', to: 'LHR', out: day(9), ret: day(5) }, { from: 'FLR', to: 'LHR', out: '2027-13-40' }]) {
    assert.equal((await call(env, '/api/flights', b)).s, 400);
  }
  assert.equal(calls.length, 0);
});

test('errori delle fonti spiegati; nessun risultato non è un errore', async () => {
  const { env } = setup();
  const q = { from: 'FLR', to: 'LHR', out: day(9) };
  const answer = (s, b) => { globalThis.fetch = async () => new Response(JSON.stringify(b), { status: s }); };
  answer(200, { error: "Google Flights hasn't returned any results for this query." });
  assert.deepEqual((await call(env, '/api/flights', q)).b.flights, []);
  answer(429, { error: 'x' }); assert.equal((await call(env, '/api/flights', q)).s, 429);
  answer(401, { error: 'x' }); assert.match((await call(env, '/api/flights', q)).b.error, /chiave/);
  assert.equal((await call(setup({ SERPAPI_KEY: undefined }).env, '/api/flights', q)).s, 503);
});

test('calendario: rispetta le notti, gli aeroporti e il limite di richieste', async () => {
  const { env, calls } = setup();
  const r = await call(env, `/api/calendar?from=FLR,PSA&to=LHR&month=${nextMonth()}&minNights=3&maxNights=5`);
  assert.equal(r.s, 200);
  assert.ok(r.b.top.length && r.b.top.every((t) => { const n = L.nightsBetween(t.dep, t.ret); return n >= 3 && n <= 5; }));
  assert.ok(r.b.top.every((t, i, a) => !i || a[i - 1].price <= t.price));
  assert.equal(r.b.top[0].link, 'https://www.aviasales.com/search/X');
  assert.ok(calls.every((c) => !c.url.search.includes('tok') && c.init.headers['X-Access-Token'] === 'tok'));
  calls.length = 0;
  await call(env, `/api/calendar?from=FLR,PSA,BLQ,FCO&to=LHR,STN,LGW&month=${nextMonth()}&minNights=0&maxNights=30`);
  assert.ok(calls.length <= 45, `${calls.length}`);
});

test('scalo fai-da-te: almeno 3 ore, sotto 50 richieste', async () => {
  const { env, calls } = setup();
  const r = await call(env, `/api/hubs?from=FLR&to=LHR&date=${day(20)}`);
  assert.ok(r.b.combos.length && r.b.combos.every((c) => c.wait >= 180 && c.price === c.first.price + c.second.price));
  assert.ok(calls.length <= 45);
});

test('avvisi: creazione, controllo, notifica, niente ripetizioni', async () => {
  const { env, calls } = setup();
  assert.equal((await call(env, '/api/subscribe', { endpoint: 'https://evil.example/x' })).s, 400);
  assert.equal((await call(env, '/api/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' })).b.status, 201);
  const w = (await call(env, '/api/watches', { from: 'FLR', to: 'LHR', out: day(40), ret: day(45), target: 150, every: 1 })).b;
  const pushes = () => calls.filter((c) => c.url.hostname === 'fcm.googleapis.com').length;
  assert.deepEqual(await runChecks(env), { checked: 1, alerts: 1 });
  assert.equal(pushes(), 2);
  assert.match((await call(env, '/api/alerts')).b.alerts[0].title, /FLR → LHR: € 142/);
  assert.deepEqual(await runChecks(env), { checked: 0, alerts: 0 });
  const saved = JSON.parse(env.DB.m.get(`w:${w.id}`)); saved.last -= 2 * 864e5; env.DB.m.set(`w:${w.id}`, JSON.stringify(saved));
  assert.deepEqual(await runChecks(env), { checked: 1, alerts: 0 });
  await call(env, `/api/watches/${w.id}`, null, 'DELETE');
  assert.equal((await call(env, '/api/watches')).b.watches.length, 0);
});

test('regole di avviso', () => {
  assert.equal(decide({ target: 100, base: 120 }, 115, 'typical'), null);
  assert.equal(decide({ base: 200 }, 185, 'typical'), null);
  assert.equal(decide({ base: 200 }, 170, 'typical').length, 1);
  assert.equal(decide({ target: 100, notified: 98 }, 97, 'low'), null);
  assert.ok(decide({ target: 100, notified: 98 }, 90, 'low'));
});

test('la firma VAPID è verificabile', async () => {
  const { env, calls } = setup();
  await call(env, '/api/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
  const [, t, k] = calls.at(-1).init.headers.Authorization.match(/^vapid t=(\S+), k=(\S+)$/);
  const [h, c, s] = t.split('.');
  const pub = await crypto.subtle.importKey('raw', Buffer.from(k, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(s, 'base64url'), Buffer.from(`${h}.${c}`)));
});

test('audit, miglia, tempismo, combinazioni', () => {
  const q = (type) => new URLSearchParams({ outbound_date: day(9), departure_id: 'FLR,PSA', arrival_id: 'LHR', type });
  const fl = [...serpBody(q('2')).best_flights].map(normFlight);
  const a = L.audit({ out: fl[1], price: 64, all: fl, mainFrom: 'FLR', bags: 30, transfer: 10 });
  assert.equal(a.total, 104);
  assert.equal(a.items[0].level, 'rischio');
  assert.ok(a.items.some((i) => /spesso in ritardo/.test(i.title)) && a.items.some((i) => /compagnie diverse/.test(i.title)));
  assert.ok(L.audit({ out: fl[0], price: 85 }).items.some((i) => /bagagli/.test(i.title)));
  const m = L.miles({ cash: 300, miles: 20000, taxes: 50, ratio: 2, bonus: 25, worth: 1 });
  assert.equal(m.points, 32000); assert.equal(m.perMile, 1.25); assert.equal(m.verdict, 'denaro');
  assert.equal(L.miles({ cash: 0, miles: 1 }), null);
  assert.equal(L.miles({ cash: 40, miles: 5000, taxes: 60 }).verdict, 'denaro');
  assert.equal(L.hiddenCity(fl, ['FRA'])[0].ticketTo, 'LHR');
  assert.equal(L.rank(fl, 'compromesso', 5)[0].price, 64);
  assert.equal(L.rank(fl, 'compromesso')[0].price, 85);
  assert.match(L.timing({ level: 'high', range: [120, 210], history: [] }, 300).advice, /120/);
  const back = structuredClone(fl).map((f) => ({ ...f, legs: f.legs.map((l) => ({ ...l, dep: l.dep.replace(day(9), day(12)), arr: l.arr.replace(day(9), day(12)) })) }));
  const p = L.pairOneWays(fl, back);
  assert.equal(p[0].price, 128); assert.ok(p.every((x, i) => !i || p[i - 1].price <= x.price));
});

test('installazione senza chiavi: "dopo" vale come chiave mancante', async () => {
  const { env, calls } = setup({ SERPAPI_KEY: 'dopo', TRAVELPAYOUTS_TOKEN: ' Dopo ', APP_PASSWORD: 'prova-12345 ' });
  const r = await call(env, '/api/status');
  assert.equal(r.s, 200); assert.equal(r.b.serp, null); assert.equal(r.b.tp, false); assert.equal(calls.length, 0);
});

test('senza Travelpayouts il calendario usa Google: poche ricerche, filtri giusti', async () => {
  const { env, calls } = setup({ TRAVELPAYOUTS_TOKEN: undefined });
  const m = nextMonth();
  const r = (await call(env, `/api/calendar?from=FLR,PSA&to=LHR,STN&month=${m}&minNights=3&maxNights=7&stops=0`)).b;
  assert.equal(r.source, 'google'); assert.deepEqual(r.nights, [3, 5, 7]); assert.equal(calls.length, 3);
  const q = calls[0].url.searchParams;
  assert.deepEqual(['engine', 'departure_id', 'arrival_id', 'stops', 'date_range_start', 'round_trip_days', 'type'].map((k) => q.get(k)), ['google_flights_calendar', 'FLR', 'LHR', '1', `${m}-01`, '3', '1']);
  assert.ok(r.top.every((t, i, a) => [3, 5, 7].includes(L.nightsBetween(t.dep, t.ret)) && (!i || a[i - 1].price <= t.price)));
  calls.length = 0;
  await call(env, `/api/calendar?from=FLR&to=LHR&month=${m}&minNights=4&maxNights=4`); assert.equal(calls.length, 1);
  calls.length = 0;
  await call(env, `/api/calendar?from=FLR&to=LHR&month=${m}&trip=ow`); assert.equal(calls.length, 1); assert.equal(calls[0].url.searchParams.get('type'), '2');
  calls.length = 0;
  const s = (await call(env, '/api/season?from=FLR&to=LHR')).b; assert.equal(calls.length, 1); assert.ok(s.months.every((x) => x.n > 0 || x.k === new Date().toISOString().slice(0, 7)));
});

test('avviso sul mese senza Travelpayouts: 1 ricerca e riserva rispettata', async () => {
  const { env, calls } = setup({ TRAVELPAYOUTS_TOKEN: undefined });
  await call(env, '/api/watches', { from: 'FLR', to: 'LHR', kind: 'mese', month: nextMonth(), minNights: 3, maxNights: 7 });
  const searches = () => calls.filter((c) => c.url.pathname === '/search.json').length;
  await runChecks(env); assert.equal(searches(), 1);
  const k = [...env.DB.m.keys()].find((x) => x.startsWith('w:')); const w = JSON.parse(env.DB.m.get(k)); w.last = null; env.DB.m.set(k, JSON.stringify(w));
  globalThis.fetch = async (u) => { calls.push({ url: new URL(u) }); return new Response(JSON.stringify({ total_searches_left: 5 })); };
  await runChecks(env); assert.equal(searches(), 1); assert.match(JSON.parse(env.DB.m.get(k)).error, /restano solo 5/);
});
