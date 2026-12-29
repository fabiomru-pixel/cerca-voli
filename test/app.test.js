import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { decide, runChecks, cleanQuery } from '../worker/index.js';
import { AIRPORTS, BY_CODE } from '../public/airports.js';
import * as L from '../public/logic.js';
import { search, normalize } from '../public/kiwi.js';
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

test('soglia e miglia', () => {
  assert.equal(decide({ target: 50, base: 100, notified: null }, 95), null);
  assert.ok(decide({ target: null, base: 100, notified: null }, 90));
  assert.equal(decide({ target: 95, base: 100, notified: 90 }, 89), null);
  assert.equal(L.miles({ cash: 200, miles: 10000, taxes: 50, worth: 1 }).verdict, 'miglia');
  assert.equal(L.miles({ cash: 0, miles: 1 }), null);
});
