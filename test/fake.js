// Fonti finte per i test: nessuna chiamata esterna e nessun dato reale.
export function kv() {
  const m = new Map();
  return {
    m, get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null),
    put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k),
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
  };
}
export const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const leg = (from, to, d, h1, h2, airline, num, extra = {}) => ({
  departure_airport: { id: from, name: from, time: `${d} ${h1}` }, arrival_airport: { id: to, name: to, time: `${d} ${h2}` },
  duration: 120, airline, flight_number: num, ...extra,
});
export function calendarBody(q) {
  const prices = [], stay = q.get('round_trip_days');
  for (let t = Date.parse(q.get('date_range_start')); t <= Date.parse(q.get('date_range_end')); t += 864e5) {
    const d = new Date(t), o = d.toISOString().slice(0, 10);
    prices.push({ outbound_date: o, ...(q.get('type') === '1' && { return_date: new Date(t + stay * 864e5).toISOString().slice(0, 10) }), price: 60 + ((d.getUTCDate() * 37 + d.getUTCMonth() * 11 + +(stay || 0) * 5) % 90) });
  }
  return { search_metadata: {}, prices };
}
export function serpBody(q) {
  const d = q.get('outbound_date'), from = q.get('departure_id').split(','), to = q.get('arrival_id').split(',');
  if (q.get('booking_token')) return { booking_options: [{ together: { book_with: 'Compagnia Test', price: 142, option_title: 'Basic', extensions: ['Bagaglio a mano a pagamento'], baggage_prices: ['1 bagaglio a mano da 30 €'] } }, { separate_tickets: true, departing: { book_with: 'A', price: 60 }, returning: { book_with: 'B', price: 70 } }], baggage_prices: { together: ['1 bagaglio a mano da 30 €'] } };
  const tok = q.get('type') === '1' && !q.get('departure_token') ? { departure_token: 'dt' } : { booking_token: 'bt' };
  const k = q.get('type') === '2' ? 0.45 : 1;
  return {
    search_metadata: { google_flights_url: 'https://www.google.com/travel/flights?x=1' },
    best_flights: [
      { flights: [leg(from[0], to[0], d, '09:10', '11:10', 'Test Air', 'TA 1')], total_duration: 120, price: Math.round(189 * k), ...tok },
      { flights: [leg(from.at(-1), 'FRA', d, '06:00', '07:40', 'Test Air', 'TA 7', { often_delayed_by_over_30_min: true }), leg('FRA', to[0], d, '08:30', '10:10', 'Altra Air', 'AA 9')], layovers: [{ id: 'FRA', name: 'Francoforte', duration: 50 }], total_duration: 250, price: Math.round(142 * k), ...tok },
    ],
    other_flights: [{ flights: [leg(from[0], to.at(-1), d, '20:40', '22:50', 'Test Air', 'TA 5')], total_duration: 130, ...tok }],
    price_insights: { lowest_price: 142, price_level: 'typical', typical_price_range: [120, 210], price_history: Array.from({ length: 40 }, (_, i) => [Math.floor(Date.now() / 1000) - (39 - i) * 86400, 150 + ((i * 7) % 40)]) },
  };
}
export function tpBody(q) {
  const o = q.get('origin'), d = q.get('destination'), at = q.get('departure_at'), ow = q.get('one_way') === 'true';
  const data = [];
  for (let i = 1; i <= (at.length === 7 ? 28 : 1); i++) {
    const dd = at.length === 7 ? `${at}-${String(i).padStart(2, '0')}` : at;
    const late = ['STN', 'BGY', 'BCN', 'MAD', 'VIE', 'BUD'].includes(o) && at.length === 10;
    const n = 2 + (i % 8);
    const ret = new Date(Date.parse(dd) + n * 864e5).toISOString().slice(0, 10);
    data.push({ origin: o, destination: d, origin_airport: o, destination_airport: d, price: 40 + ((i * 37 + o.charCodeAt(0)) % 90), airline: 'TA', departure_at: `${dd}T${late ? '15' : '08'}:00:00+01:00`, ...(ow ? {} : { return_at: `${ret}T18:00:00+01:00` }), transfers: i % 3 ? 0 : 1, return_transfers: 0, duration: 240, duration_to: 120, duration_back: 120, link: '/search/X' });
  }
  return { success: true, data };
}
export function fakeFetch(calls = []) {
  return async (u, init) => {
    const url = new URL(u);
    calls.push({ url, init });
    const j = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
    if (url.pathname === '/account.json') return j({ total_searches_left: 238, searches_per_month: 250 });
    if (url.searchParams.get('engine') === 'google_flights_calendar') return j(calendarBody(url.searchParams));
    if (url.hostname === 'serpapi.com') return j(serpBody(url.searchParams));
    if (url.hostname === 'api.travelpayouts.com') return j(tpBody(url.searchParams));
    if (url.hostname === 'fcm.googleapis.com') return new Response('', { status: 201 });
    throw new Error(`chiamata inattesa: ${u}`);
  };
}
