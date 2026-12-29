// Terza fonte: il servizio pubblico di eDreams. Non risponde ai browser, quindi passa dal nostro server.
import { readTool } from './kiwi.js';
import { BY_CODE } from './airports.js';
import { NAMES } from './lastminute.js';

function side(l, nums) {
  if (!l) return null;
  const airlines = [...new Set([l.carrier_name || l.carrier_code, ...nums.map((n) => NAMES[n.slice(0, 2)]).filter(Boolean)])];
  return { legs: [{ from: l.departure_airport, to: l.arrival_airport, dep: `${l.departure}:00`, arr: `${l.arrival}:00`, airline: airlines.join(' + '), num: nums.join(' ') }], airlines, stops: +l.stops || 0, duration: +l.duration || null, layovers: [] };
}
export function normalizeEd(i) {
  const price = +i.total_booking_price, member = +i.prime_total_booking_price;
  if (!(price > 0) || !i.departure_leg) return null;
  const url = /^https:\/\/([\w-]+\.)*edreams\.(com|it)\//.test(i.clickout_url || '') ? i.clickout_url : null;
  const nums = (k) => (new RegExp(`segmentKey${k}=([^&]*)`).exec(i.clickout_url || '')?.[1] || '').split(',').filter((x) => /^[A-Z0-9]{2}\d+$/.test(x));
  const { airlines, ...out } = side(i.departure_leg, nums(0)), b = side(i.return_leg, nums(1)), a = BY_CODE.get(out.legs[0].to);
  return {
    source: 'eDreams', price, member: member > 0 && member < price ? member : null, out, back: b && { legs: b.legs, stops: b.stops, duration: b.duration, layovers: [] },
    airlines: [...new Set([...airlines, ...(b?.airlines || [])])], bags: { cabin: 0, hold: 0 }, noBagInfo: true, url, city: a?.city || out.legs[0].to, country: a?.country || '',
  };
}
export async function edreams(c, q, device) {
  let r;
  try { r = await fetch('/api/edreams', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { 'Content-Type': 'application/json', 'x-device': device }, body: JSON.stringify({ from: c.from, to: c.to, out: c.out, ret: c.ret, adults: q.adults }) }); } catch { throw new Error('eDreams non risponde.'); }
  const d = await readTool(r, 'eDreams');
  if (!d.itineraries?.length) return [];
  if (d.currency !== 'EUR') throw new Error('eDreams ha risposto in un’altra valuta.');
  return d.itineraries.map(normalizeEd).filter((f) => f && f.out.legs[0].from === c.from && f.out.legs[0].to === c.to && (q.stops == null || (f.out.stops <= q.stops && (f.back?.stops || 0) <= q.stops))
    && (!c.ret || (f.back?.legs[0].from === c.to && f.back.legs[0].to === c.from)));
}
