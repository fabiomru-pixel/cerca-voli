// Seconda fonte: il servizio pubblico di lastminute.com (nessuna chiave). Accetta solo date esatte,
// quindi serve a ricontrollare le soluzioni già trovate. Usiamo soltanto la ricerca, mai carrello o prenotazione.
import { callTool } from './kiwi.js';
import { BY_CODE } from './airports.js';

export const NAMES = { FR: 'Ryanair', U2: 'easyJet', W6: 'Wizz Air', W4: 'Wizz Air Malta', VY: 'Vueling', AZ: 'ITA Airways', LH: 'Lufthansa', EN: 'Air Dolomiti', AF: 'Air France', KL: 'KLM', BA: 'British Airways', IB: 'Iberia', UX: 'Air Europa', TP: 'TAP Air Portugal', LX: 'SWISS', OS: 'Austrian Airlines', SN: 'Brussels Airlines', SK: 'SAS', V7: 'Volotea', HV: 'Transavia', TO: 'Transavia France', EW: 'Eurowings', TK: 'Turkish Airlines', PC: 'Pegasus', EK: 'Emirates', QR: 'Qatar Airways', EY: 'Etihad', NH: 'All Nippon Airways', JL: 'Japan Airlines', A3: 'Aegean', EI: 'Aer Lingus', LO: 'LOT', NO: 'Neos', DY: 'Norwegian', D8: 'Norwegian', AY: 'Finnair', DL: 'Delta', UA: 'United', AA: 'American Airlines', LS: 'Jet2' };
const name = (num) => NAMES[num.slice(0, 2)] || num.slice(0, 2);

function side(l) {
  const nums = l.flights || [], airline = [...new Set(nums.map(name))];
  return {
    legs: [{ from: l.from, to: l.to, dep: l.departure.slice(0, 19), arr: l.arrival.slice(0, 19), airline: airline.join(' + '), num: nums.join(' ') }],
    stops: l.stops || 0, duration: l.duration_minutes, layovers: [],
  };
}
export function normalizeLm(f, adults) {
  if (!(f?.total_price > 0) || !f.legs?.length || f.currency !== 'EUR') return null;
  const [out, back] = f.legs.map(side), a = BY_CODE.get(out.legs[0].to), every = (k) => (f.legs.every((l) => l[k]) ? adults : 0);
  return {
    source: 'lastminute.com', price: f.total_price, out, back: back || null, airlines: [...new Set(f.legs.flatMap((l) => (l.flights || []).map(name)))],
    bags: { cabin: every('cabin_bag_included'), hold: every('checked_bag_included') },
    url: /^https:\/\/([\w-]+\.)*lastminute\.com\//.test(f.website_link || '') ? f.website_link : null,
    city: a?.city || out.legs[0].to, country: a?.country || '',
  };
}
/** c = { from, to, out, ret }. Il sito può proporre aeroporti vicini: tiene solo quelli chiesti. */
export async function lastminute(c, q) {
  const d = await callTool('https://mcp.lastminute.com/mcp', 'lastminute.com', 'search_flights', {
    departure: c.from, arrival: c.to, start_date: c.out, end_date: c.ret || '', adults: q.adults, language: 'it', sort: 'price', max_results: 20,
    ...(q.stops != null && { max_stops: String(q.stops), ...(c.ret && { return_max_stops: String(q.stops) }) }),
  });
  if (!Array.isArray(d.flights)) throw new Error('lastminute.com ha rifiutato la ricerca.');
  return d.flights.map((f) => normalizeLm(f, q.adults)).filter((f) => f && f.out.legs[0].from === c.from && f.out.legs[0].to === c.to
    && (!c.ret || (f.back?.legs[0].from === c.to && f.back.legs[0].to === c.from)));
}
