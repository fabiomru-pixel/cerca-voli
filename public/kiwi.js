// Accesso al servizio pubblico di Kiwi.com (nessuna chiave). Lo usano sia la pagina sia il controllo giornaliero.
const URL_KIWI = 'https://mcp.kiwi.com/';
const it = (d) => d.split('-').reverse().join('/'); // AAAA-MM-GG → GG/MM/AAAA

export async function search(args, { signal } = {}) {
  let r;
  try {
    r = await fetch(URL_KIWI, {
      method: 'POST', signal: signal || AbortSignal.timeout(40000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search-flight', arguments: { currency: 'EUR', locale: 'it', ...args } } }),
    });
  } catch { throw new Error('Kiwi.com non risponde. Controlla la connessione e riprova.'); }
  if (r.status === 429) throw new Error('Troppe ricerche ravvicinate: riprova tra qualche minuto.');
  if (!r.ok) throw new Error(`Kiwi.com ha risposto con un errore (${r.status}).`);
  const raw = await r.text();
  const line = raw.trimStart().startsWith('{') ? raw : raw.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5);
  let res;
  try { res = JSON.parse(line).result; } catch { throw new Error('Risposta di Kiwi.com non leggibile.'); }
  let d = res?.structuredContent;
  try { d ??= JSON.parse(res?.content?.[0]?.text); } catch { /* gestito sotto */ }
  if (d?.result && !d.itineraries) d = d.result;
  if (res?.isError || !Array.isArray(d?.itineraries)) throw new Error('Kiwi.com ha rifiutato la ricerca.');
  return d.itineraries.map(normalize).filter(Boolean);
}

const minutes = (a, b) => Math.round((Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 6e4);
function leg(l) {
  if (!l?.segments?.length) return null;
  const legs = l.segments.map((s) => ({
    from: s.from, to: s.to, dep: s.departureTime, arr: s.arrivalTime, airline: s.carrierName || s.carrier, num: s.flightNumber || '',
    fromCity: s.fromCity, toCity: s.toCity, toCountry: s.toCountry,
  }));
  return {
    legs, duration: Math.round(l.durationSeconds / 60),
    layovers: legs.slice(1).map((n, i) => ({ at: legs[i].to, next: n.from, minutes: minutes(legs[i].arr, n.dep), overnight: legs[i].arr.slice(0, 10) !== n.dep.slice(0, 10) })),
  };
}
export function normalize(i) {
  const out = leg(i.outbound), back = leg(i.inbound);
  if (!out || !(i.price > 0)) return null;
  const all = [...out.legs, ...(back?.legs || [])];
  return {
    id: i.id || all.map((l) => l.num + l.dep).join(), price: i.price, out, back, airlines: [...new Set(all.map((l) => l.airline))],
    bags: { cabin: i.baggage?.cabinBag || 0, hold: i.baggage?.checkedBag || 0 },
    url: /^https:\/\/([\w-]+\.)*kiwi\.com\//.test(i.bookingUrl || '') ? i.bookingUrl : null,
    city: out.legs.at(-1).toCity, country: out.legs.at(-1).toCountry,
  };
}

/** Argomenti comuni a tutte le ricerche di una richiesta. */
export function baseArgs(q, from = q.from) {
  return {
    flyFrom: from.join(','), flyTo: q.to === 'ANY' ? 'anywhere' : q.to.join(','), adults: q.adults,
    ...(q.to === 'ANY' && { one_for_city: true }), ...(q.stops != null && { max_sector_stopovers: q.stops }),
  };
}
export function rangeArgs(q, start, end) {
  return { departureDate: it(start), departureDateTo: it(end), ...(q.rt && { nights_in_dst_from: q.minNights, nights_in_dst_to: q.maxNights }) };
}
export function exactArgs(q, flex = 0) {
  return {
    departureDate: it(q.out), ...(flex && { departureDateFlexDays: flex }),
    ...(q.rt && { returnDate: it(q.ret), ...(flex && { returnDateFlexDays: flex }) }),
  };
}
