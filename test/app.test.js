import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { decide, runChecks, cleanQuery } from '../worker/index.js';
import { AIRPORTS, BY_CODE } from '../public/airports.js';
import * as L from '../public/logic.js';
import { search, normalize } from '../public/kiwi.js';
import { lastminute, normalizeLm } from '../public/lastminute.js';
import { edreams, normalizeEd } from '../public/edreams.js';
import { ryanair, onRyanair, officialSites } from '../public/compagnie.js';
import { kv, day, seg, side, itin, fakeFetch } from './fake.js';

const DEV = '11111111-2222-4333-8444-555555555555', DEV2 = '21111111-2222-4333-8444-555555555555';
const P = { bag: 'zaino', cabinCost: 50, holdCost: 80, ground: {} };
const call = async (env, method, path, body, dev = DEV) => {
  const r = await worker.fetch(new Request(`https://x.test${path}`, { method, headers: { 'x-device': dev }, body: body && JSON.stringify(body) }), env);
  return { s: r.status, b: await r.json() };
};
const q0 = () => ({ from: ['PSA', 'BLQ'], to: ['STN'], rt: true, adults: 1, stops: 1, out: day(40), ret: day(45) });

test('aeroporti: codici unici, ricerca in italiano, città intera', () => {
  assert.equal(BY_CODE.size, AIRPORTS.length);
  assert.deepEqual(L.nearby('FLR', 100).map((a) => a.code), ['PSA', 'BLQ']);
  const p = L.searchPlaces('londra')[0];
  assert.ok(p.codes.length === 5 && p.codes.includes('STN'));
  assert.deepEqual(L.searchPlaces('fco')[0].codes, ['FCO']);
});

test('Kiwi: argomenti, date italiane, errori leggibili', async () => {
  const calls = [];
  globalThis.fetch = fakeFetch(() => [itin(50, 'PSA', 'STN', day(40), day(45))], calls);
  const [job] = L.plan({ ...q0(), out: '2027-02-10', ret: '2027-02-15' }, '2027-01-01');
  const [f] = await search(job.args);
  assert.equal(calls[0].departureDate, '10/02/2027'); assert.equal(calls[0].returnDate, '15/02/2027');
  assert.equal(calls[0].max_sector_stopovers, 1); assert.equal(calls[0].flyFrom, 'PSA');
  assert.equal(f.price, 50); assert.equal(f.out.duration, 120);
  globalThis.fetch = fakeFetch(() => new Response('', { status: 429 }));
  await assert.rejects(search({}), /Troppe ricerche/);
  globalThis.fetch = fakeFetch(() => new Response('<html>'));
  await assert.rejects(search({}), /non leggibile/);
  globalThis.fetch = fakeFetch(() => new Response('data: {"result":{"isError":true,"content":[{"text":"no"}]}}'));
  await assert.rejects(search({}), /rifiutato/);
});

test('Kiwi: link estranei e prezzi mancanti scartati', () => {
  assert.equal(normalize(itin(50, 'A', 'B', day(1), null, { bookingUrl: 'https://kiwi.com.male.it/x' })).url, null);
  assert.equal(normalize(itin(50, 'A', 'B', day(1), null, { bookingUrl: 'javascript:alert(1)' })).url, null);
  assert.equal(normalize(itin(0, 'A', 'B', day(1), null)), null);
});

test('piano: tutto il mese coperto senza buchi, mesi vicini come alternativa', () => {
  const q = { from: ['PSA', 'BLQ'], to: ['STN'], rt: true, adults: 1, stops: null, month: '2027-02', minNights: 3, maxNights: 5 };
  const j = L.plan(q, '2026-12-29'), w = j.filter((x) => x.week);
  assert.equal(j.length, 2 + 4 + 2);
  assert.equal(w[0].week, '2027-02-01'); assert.equal(w.at(-1).weekEnd, '2027-02-28');
  w.slice(1).forEach((x, i) => assert.equal(x.week, L.addDays(w[i].weekEnd, 1)));
  const now = L.plan({ ...q, month: '2026-12' }, '2026-12-29');
  assert.ok(now.every((x) => x.args.departureDate >= '29/12/2026' || x.args.departureDate === '01/01/2027'));
  assert.equal(now.filter((x) => x.group === 'alternativa').length, 1);
  assert.equal(L.plan({ ...q, to: 'ANY' }, '2026-12-29')[0].args.one_for_city, true);
});

test('costo reale: bagaglio solo se manca, tragitto per metà a ogni aeroporto', () => {
  const f = normalize(itin(100, 'PSA', 'STN', day(40), day(45)));
  const p = { ...P, bag: 'cabina', ground: { PSA: 40, BLQ: 60 } };
  assert.equal(L.realCost(f, p, 2).total, 100 + 100 + 40);
  f.bags.cabin = 1; assert.equal(L.realCost(f, p, 2).total, 100 + 50 + 40);
  f.back.legs[0].to = 'BLQ'; assert.equal(L.realCost(f, p, 2).ground, 50);
  const ow = normalize(itin(100, 'PSA', 'STN', day(40), null));
  assert.equal(L.realCost(ow, p, 1).total, 100 + 25 + 20);
});

test('verdetto: il biglietto più economico può perdere sul costo reale', () => {
  const q = q0(), mk = (...a) => normalize(itin(...a));
  const r = L.judge([
    { job: { group: 'richiesta' }, flights: [mk(90, 'PSA', 'STN', q.out, q.ret)] },
    { job: { group: 'richiesta' }, flights: [mk(60, 'BLQ', 'STN', q.out, q.ret)] },
    { job: { group: 'alternativa' }, flights: [mk(40, 'PSA', 'STN', day(42), day(46)), mk(90, 'PSA', 'STN', q.out, q.ret)] },
  ], q, { ...P, ground: { PSA: 10, BLQ: 60 } });
  assert.equal(r.best.out.legs[0].from, 'PSA'); assert.equal(r.best.cost.total, 100); assert.equal(r.saving, 0);
  assert.equal(r.alt.cost.total, 50); assert.equal(r.list.length, 2);
  const free = L.judge([{ job: { group: 'richiesta' }, flights: [mk(90, 'PSA', 'STN', q.out, q.ret), mk(60, 'BLQ', 'STN', q.out, q.ret)] }], q, P);
  assert.equal(free.saving, 30);
  assert.equal(L.judge([], q, P).best, null);
});

test('controllo finale: scali, compagnie diverse, rientro altrove, bagaglio', () => {
  const d = day(40), f = normalize(itin(80, 'PSA', 'STN', d, day(45), {
    outbound: side(seg('PSA', 'STN', d, '05:50', '07:00', 'A'), seg('LTN', 'DUB', d, '07:40', '09:00', 'B')),
    inbound: side(seg('DUB', 'BLQ', day(45), '20:00', '23:30', 'B')),
  }));
  const a = L.audit(f, q0(), { ...P, bag: 'cabina' }), has = (t) => assert.ok(a.some((x) => x.title.includes(t)), t);
  ['cambio aeroporto', 'scalo cortissimo', 'compagnie diverse', 'partenza alle 05:50', 'arrivo alle 23:30', 'rientri a BLQ', 'Bagaglio non incluso'].forEach(has);
  assert.equal(a[0].level, 'rischio');
});

test('server: dati controllati e avvisi separati per telefono', async () => {
  globalThis.fetch = fakeFetch(() => [itin(80, 'PSA', 'STN', day(40), day(45))]);
  const env = { DB: kv() };
  assert.equal((await call(env, 'GET', '/api/watches', null, 'x')).s, 401);
  for (const bad of [{ from: ['../x'] }, { to: [] }, { out: day(-3), ret: day(2) }, { ret: day(1) }, { adults: 1.5 }]) assert.equal((await call(env, 'POST', '/api/watches', { q: { ...q0(), ...bad } })).s, 400, JSON.stringify(bad));
  const w = await call(env, 'POST', '/api/watches', { q: q0(), p: { ...P, ground: { PSA: 20 } }, target: 90 });
  assert.equal(w.b.found.total, 100);
  assert.equal((await call(env, 'GET', '/api/watches')).b.watches.length, 1);
  assert.equal((await call(env, 'GET', '/api/watches', null, DEV2)).b.watches.length, 0);
  await call(env, 'DELETE', `/api/watches/${w.b.id}`, null, DEV2);
  assert.equal((await call(env, 'GET', '/api/watches')).b.watches.length, 1);
  for (let i = 0; i < 4; i++) await call(env, 'POST', '/api/watches', { q: q0() });
  assert.equal((await call(env, 'POST', '/api/watches', { q: q0() })).s, 400);
  assert.equal((await call(env, 'POST', '/api/push', { endpoint: 'https://male.it/x' })).s, 400);
  assert.equal(cleanQuery({ ...q0(), to: 'ANY' }).to, 'ANY');
});

test('controllo giornaliero: avvisa al calo, una volta sola, e chiude i viaggi passati', async () => {
  let price = 100; const calls = [];
  globalThis.fetch = fakeFetch(() => [itin(price, 'PSA', 'STN', day(40), day(45))], calls);
  const env = { DB: kv() };
  const { b: w } = await call(env, 'POST', '/api/watches', { q: q0(), p: P, target: 85 });
  await call(env, 'POST', '/api/push', { endpoint: 'https://fcm.googleapis.com/x' });
  const key = `d:${DEV}:${w.id}`;
  const later = async (f = {}) => { const x = await env.DB.get(key, 'json'); await env.DB.put(key, JSON.stringify({ ...x, last: 1, ...f })); return runChecks(env); };
  assert.deepEqual(await runChecks(env), { checked: 0, alerts: 0 });
  price = 80; const n = calls.length;
  assert.equal((await later()).alerts, 1);
  assert.ok(calls.slice(n).some((c) => c.push));
  assert.equal((await later()).alerts, 0);
  price = 70; assert.equal((await later()).alerts, 1);
  assert.match((await call(env, 'GET', '/api/watches')).b.alerts[0].title, /€ 70/);
  await later({ q: { ...q0(), out: day(-1) } });
  assert.equal((await env.DB.get(key, 'json')).ended, true);
});

test('avvisi: una ricerca per aeroporto e al massimo 5 controlli per turno', async () => {
  const calls = [];
  globalThis.fetch = fakeFetch((a) => [itin(a.flyFrom === 'BLQ' ? 60 : 80, a.flyFrom, 'STN', day(40), day(45))], calls);
  const env = { DB: kv() };
  const { b: w } = await call(env, 'POST', '/api/watches', { q: q0(), p: P });
  assert.deepEqual(calls.map((c) => c.flyFrom).sort(), ['BLQ', 'PSA']); assert.equal(w.found.from, 'BLQ');
  for (let i = 0; i < 7; i++) await env.DB.put(`d:${DEV2}:${i}`, JSON.stringify({ ...w, last: 1 }));
  assert.equal((await runChecks(env)).checked, 5); assert.equal((await runChecks(env)).checked, 2);
});

test('soglia e miglia', () => {
  assert.equal(decide({ target: 50, base: 100, notified: null }, 95), null);
  assert.ok(decide({ target: null, base: 100, notified: null }, 90));
  assert.equal(decide({ target: 95, base: 100, notified: 90 }, 89), null);
  assert.equal(L.miles({ cash: 200, miles: 10000, taxes: 50, worth: 1 }).verdict, 'miglia');
  assert.equal(L.miles({ cash: 0, miles: 1 }), null);
});

const lm = (price, from, to, d, ret, over = {}) => ({ total_price: price, currency: 'EUR', website_link: 'https://www.it.lastminute.com/x', legs: [{ from, to, departure: `${d}T09:00:00+01:00`, arrival: `${d}T11:00:00Z`, duration_minutes: 120, stops: 0, flights: ['FR1'], cabin_bag_included: false, checked_bag_included: false }, ...(ret ? [{ from: to, to: from, departure: `${ret}T12:00:00Z`, arrival: `${ret}T14:00:00+01:00`, duration_minutes: 120, stops: 0, flights: ['FR2'], cabin_bag_included: false, checked_bag_included: false }] : [])], ...over });

test('weekend: giorni giusti e una ricerca per fine settimana', () => {
  const q = { from: ['PSA'], to: ['STN'], rt: true, adults: 1, stops: 1, month: '2027-05', weekend: true, minNights: 2, maxNights: 3 };
  const w = L.plan(q, '2026-12-29').filter((x) => x.week);
  assert.deepEqual(w.map((x) => x.week), ['2027-05-01', '2027-05-07', '2027-05-14', '2027-05-21', '2027-05-28']);
  assert.ok(w.every((x) => x.args.fly_days === '5,6' && x.args.ret_fly_days === '0,1' && x.args.nights_in_dst_from === 2));
  const month = day(40).slice(0, 7), base = { from: ['PSA'], to: ['STN'], month, minNights: 2, maxNights: 3 };
  assert.equal(cleanQuery({ ...base, weekend: true }).weekend, true);
  assert.equal(cleanQuery(base).weekend, false);
});

test('due siti: stesso volo unito, vince il costo reale e non il biglietto', () => {
  const q = q0(), k = normalize(itin(50, 'PSA', 'STN', q.out, q.ret)), l = normalizeLm(lm(40, 'PSA', 'STN', q.out, q.ret), 1);
  let [f, ...rest] = L.merge([l, k], P, 1);
  assert.equal(rest.length, 0); assert.equal(f.price, 40); assert.equal(f.offers.length, 2); assert.equal(f.airlines[0], 'Test Air');
  assert.match(f.url, /lastminute/);
  k.bags.cabin = 1; [f] = L.merge([l, k], { ...P, bag: 'cabina' }, 1);
  assert.equal(f.price, 50); assert.equal(f.offers[0].source, 'Kiwi.com');
  assert.equal(normalizeLm(lm(40, 'A', 'B', q.out, null, { website_link: 'https://lastminute.com.male.it/' }), 1).url, null);
});

test('lastminute: scarta gli aeroporti non chiesti', async () => {
  const body = { flights: [lm(20, 'FLR', 'STN', day(40), day(45)), lm(40, 'PSA', 'STN', day(40), day(45))] };
  globalThis.fetch = async () => new Response(`data: ${JSON.stringify({ result: { structuredContent: body } })}`);
  const r = await lastminute({ from: 'PSA', to: 'STN', out: day(40), ret: day(45) }, q0());
  assert.deepEqual(r.map((f) => f.price), [40]);
});

test('più tappe: ordine inverso più economico, notti rispettate, confronto con la forza bruta', () => {
  const q = { from: ['PSA'], tour: [{ label: 'Barcellona', codes: ['BCN'], min: 2, max: 3 }, { label: 'Lisbona', codes: ['LIS'], min: 2, max: 2 }], free: true, adults: 1, stops: 1, rt: false, month: '2027-03' };
  const jobs = L.tourPlan(q, '2026-12-29');
  assert.ok(jobs.length <= 40); assert.deepEqual([...new Set(jobs.map((j) => j.edge))].sort(), ['0>1', '0>H', '1>0', '1>H', 'H>0', 'H>1']);
  const c = { H: 'PSA', 0: 'BCN', 1: 'LIS' }, pool = {}; let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const results = [...new Set(jobs.map((j) => j.edge))].map((edge) => {
    const [x, y] = edge.split('>');
    pool[edge] = Array.from({ length: 25 }, () => ({ d: 1 + Math.floor(rnd() * 28), p: 20 + Math.floor(rnd() * 200) }));
    return { job: { edge }, flights: pool[edge].map((f) => normalize(itin(f.p, c[x], c[y], `2027-03-${String(f.d).padStart(2, '0')}`, null))) };
  });
  const brute = (a, b, ta, tb) => { let m = Infinity; for (const f of pool[`H>${a}`]) for (const g of pool[`${a}>${b}`]) for (const h of pool[`${b}>H`]) { const n = g.d - f.d, k = h.d - g.d; if (n >= ta.min && n <= ta.max && k >= tb.min && k <= tb.max) m = Math.min(m, f.p + g.p + h.p); } return m; };
  const [A, B] = q.tour, one = brute(0, 1, A, B), two = brute(1, 0, B, A), r = L.solveTour(results, q, P, '2026-12-29');
  assert.equal(r.best.cost.total, Math.min(one, two)); assert.equal(r.fixed?.cost.total ?? Infinity, one);
  assert.equal(L.solveTour(results, { ...q, free: false }, P, '2026-12-29').best?.cost.total ?? Infinity, one);
  assert.equal(L.solveTour([], q, P, '2026-12-29').best, null);
  const f = (a, b) => normalize(itin(1, a, b, '2027-03-01', null));
  assert.equal(L.airportChanges({ legs: [f('PSA', 'GRO'), f('BCN', 'LIS'), f('LIS', 'PSA')] }).length, 1);
});

const edItin = (price, prime, from, to, d, ret) => ({ total_booking_price: String(price), prime_total_booking_price: String(prime), clickout_url: 'https://www.edreams.com/travel/?segmentKey0=0,FR1&segmentKey1=0,FR2&prime=true', departure_leg: { departure: `${d}T09:00`, arrival: `${d}T11:00`, duration: '120', stops: '0', departure_airport: from, arrival_airport: to, carrier_code: 'FR', carrier_name: 'Ryanair' }, return_leg: ret && { departure: `${ret}T12:00`, arrival: `${ret}T14:00`, duration: '120', stops: '0', departure_airport: to, arrival_airport: from, carrier_code: 'FR', carrier_name: 'Ryanair' } });

test('eDreams: prezzo normale in classifica, Prime solo come nota, valuta e aeroporti controllati', async () => {
  const q = q0(), c = { from: 'PSA', to: 'STN', out: q.out, ret: q.ret }, reply = (currency) => { globalThis.fetch = async () => new Response(`data: ${JSON.stringify({ result: { structuredContent: { currency, itineraries: [edItin(87, 58, 'PSA', 'STN', q.out, q.ret), edItin(30, 20, 'FLR', 'STN', q.out, q.ret)] } } })}`); };
  reply('EUR'); const l = await edreams(c, q, DEV);
  assert.equal(l.length, 1); assert.equal(l[0].price, 87); assert.equal(l[0].member, 58); assert.equal(l[0].out.legs[0].num, 'FR1');
  const [f, ...rest] = L.merge([normalize(itin(75, 'PSA', 'STN', q.out, q.ret)), ...l], P, 1);
  assert.equal(rest.length, 0); assert.equal(f.price, 75); assert.equal(f.offers[1].member, 58);
  reply('GBP'); await assert.rejects(edreams(c, q, DEV), /valuta/);
  assert.equal(normalizeEd({ ...edItin(1, 1, 'A', 'B', q.out), clickout_url: 'https://edreams.com.male.it/' }).url, null);
});

test('sito della compagnia: solo voli Ryanair diretti, stesso orario, a parità vince', async () => {
  const q = q0(), f = L.merge([normalizeLm(lm(64, 'PSA', 'STN', q.out, q.ret), 1)], P, 1)[0], asked = [];
  assert.ok(onRyanair(f)); assert.ok(!onRyanair(normalize(itin(1, 'PSA', 'STN', q.out, q.ret))));
  const reply = (shift = 0) => { globalThis.fetch = async (u) => { const p = new URL(u).searchParams; asked.push(p); return new Response(JSON.stringify({ fares: [{ outbound: { departureDate: `${p.get('outboundDepartureDateFrom')}T${shift ? '23:00' : p.get('outboundDepartureTimeFrom')}:00`, departureAirport: { iataCode: p.get('departureAirportIataCode') }, arrivalAirport: { iataCode: p.get('arrivalAirportIataCode') }, price: { value: 32, currencyCode: 'EUR' } } }] })); }; };
  reply(); const [o] = await ryanair(f, 2);
  assert.equal(o.price, 64); assert.equal(asked[0].get('adultPaxCount'), '2'); assert.match(o.url, /originIata=PSA&destinationIata=STN/); assert.match(o.url, /isReturn=true/);
  const m = L.merge([...f.offers.map((x) => ({ ...f, ...x })), o], P, 1)[0];
  assert.equal(m.offers.length, 2); assert.equal(m.offers[0].official, true);
  assert.ok(L.audit(m, q, P).some((x) => x.title.includes('costa uguale')));
  reply(1); assert.deepEqual(await ryanair(f, 1), []);
  assert.deepEqual(officialSites({ airlines: ['Vueling', 'Sconosciuta'] }).map((x) => x[0]), ['Vueling']);
  assert.equal(L.skyscannerLink({ from: 'PSA', to: 'STN', out: '2027-02-20', ret: '2027-02-22', adults: 2 }), 'https://www.skyscanner.it/transport/flights/psa/stn/270220/270222/?adultsv2=2&cabinclass=economy&rtn=1');
});

test('server: inoltro eDreams solo dalla nostra pagina e con dati validi', async () => {
  let sent; globalThis.fetch = async (u, i) => { sent = JSON.parse(i.body).params; return new Response('data: {}'); };
  const go = async (b, site = 'same-origin') => (await worker.fetch(new Request('https://x.test/api/edreams', { method: 'POST', headers: { 'x-device': DEV, 'sec-fetch-site': site }, body: JSON.stringify(b) }), { DB: kv() })).status;
  const ok = { from: 'PSA', to: 'STN', out: day(5), ret: day(8), adults: 1 };
  assert.equal(await go(ok, 'cross-site'), 403); assert.equal(await go({ ...ok, from: 'x' }), 400); assert.equal(await go({ ...ok, ret: day(1) }), 400); assert.equal(sent, undefined);
  assert.equal(await go(ok), 200); assert.equal(sent.name, 'search_flights');
});
