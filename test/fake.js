// Fonti finte per i test: nessuna chiamata esterna e nessun prezzo reale.
export function kv() {
  const m = new Map();
  return {
    m, get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null),
    put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k),
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
  };
}
export const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const seg = (from, to, d, h1, h2, carrierName = 'Test Air', num = 'TA1') => ({ from, to, fromCity: from, toCity: to, toCountry: 'X', departureTime: `${d}T${h1}:00`, arrivalTime: `${d}T${h2}:00`, carrierName, flightNumber: num });
export const side = (...segments) => ({ durationSeconds: 7200, segments });
export function itin(price, from, to, d, ret, over = {}) {
  return { id: `${from}${to}${d}${ret}${price}`, price, bookingUrl: 'https://kiwi.com/u/abc', baggage: { personalItem: 1, cabinBag: 0, checkedBag: 0 }, outbound: side(seg(from, to, d, '09:00', '11:00')), ...(ret && { inbound: side(seg(to, from, ret, '12:00', '14:00', 'Test Air', 'TA2')) }), ...over };
}
export const rpc = (itineraries) => `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { itineraries } } })}\n\n`;
/** Sostituisce fetch: `reply` riceve gli argomenti della ricerca e restituisce gli itinerari. */
export function fakeFetch(reply, calls = []) {
  return async (u, init) => {
    const url = new URL(u);
    if (url.hostname === 'fcm.googleapis.com') { calls.push({ push: true }); return new Response('', { status: 201 }); }
    if (url.hostname === 'mcp.lastminute.com') return new Response('', { status: 503 }); // la seconda fonte può mancare
    if (url.hostname !== 'mcp.kiwi.com') throw new Error(`chiamata inattesa: ${u}`);
    const args = JSON.parse(init.body).params.arguments;
    calls.push(args);
    const r = reply(args);
    return r instanceof Response ? r : new Response(rpc(r));
  };
}
