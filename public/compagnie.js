// Prezzo sul sito della compagnia. Oggi solo Ryanair risponde senza chiave; il servizio non è documentato e può cambiare.
// Lo usiamo per controllare i singoli voli già scelti, non per cercare.
const sides = (f) => [f.out, f.back].filter(Boolean);
/** Solo voli diretti operati da Ryanair in tutte le tratte: gli altri non hanno un prezzo confrontabile. */
export const onRyanair = (f) => sides(f).every((l) => l.stops === 0 && l.legs.length === 1 && /^FR ?\d/.test(l.legs[0].num));

async function legPrice(l, adults) {
  const d = l.dep.slice(0, 10), t = l.dep.slice(11, 16);
  const p = new URLSearchParams({ departureAirportIataCode: l.from, arrivalAirportIataCode: l.to, outboundDepartureDateFrom: d, outboundDepartureDateTo: d, outboundDepartureTimeFrom: t, outboundDepartureTimeTo: t, adultPaxCount: adults, currency: 'EUR' });
  const r = await fetch(`https://services-api.ryanair.com/farfnd/v4/oneWayFares?${p}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Ryanair ha risposto con un errore (${r.status}).`);
  const o = (await r.json()).fares?.map((x) => x.outbound).find((x) => x.departureDate === l.dep && x.departureAirport.iataCode === l.from && x.arrivalAirport.iataCode === l.to);
  return o?.price.currencyCode === 'EUR' && o.price.value > 0 ? o.price.value : null;
}
export async function ryanair(f, adults) {
  const legs = sides(f).map((l) => l.legs[0]), prices = await Promise.all(legs.map((l) => legPrice(l, adults)));
  if (prices.some((x) => x == null)) return [];
  const [a, b] = legs, round = !b || (b.from === a.to && b.to === a.from);
  const u = new URLSearchParams({ adults, teens: 0, children: 0, infants: 0, dateOut: a.dep.slice(0, 10), dateIn: b && round ? b.dep.slice(0, 10) : '', isConnectedFlight: false, discount: 0, isReturn: !!b && round, promoCode: '', originIata: a.from, destinationIata: a.to });
  // Con rientro da o verso un altro aeroporto servono due prenotazioni: il link generico è l'unico corretto.
  const url = round ? `https://www.ryanair.com/it/it/trip/flights/select?${u}` : 'https://www.ryanair.com/it/it';
  return [{ source: 'Ryanair (sito ufficiale)', official: true, price: Math.round(prices.reduce((s, x) => s + x, 0) * 100) / 100, out: f.out, back: f.back, airlines: f.airlines, bags: { cabin: 0, hold: 0 }, url, city: f.city, country: f.country }];
}

const SITES = { Ryanair: 'https://www.ryanair.com/it/it', easyJet: 'https://www.easyjet.com/it', Vueling: 'https://www.vueling.com/it', 'Wizz Air': 'https://www.wizzair.com/it-it', 'Wizz Air Malta': 'https://www.wizzair.com/it-it', 'ITA Airways': 'https://www.ita-airways.com/it_it', Lufthansa: 'https://www.lufthansa.com/it/it', 'Air Dolomiti': 'https://www.airdolomiti.it', 'Air France': 'https://www.airfrance.it', KLM: 'https://www.klm.it', 'British Airways': 'https://www.britishairways.com', Iberia: 'https://www.iberia.com/it', 'Air Europa': 'https://www.aireuropa.com', 'TAP Air Portugal': 'https://www.flytap.com', SWISS: 'https://www.swiss.com', 'Austrian Airlines': 'https://www.austrian.com', Volotea: 'https://www.volotea.com/it', Transavia: 'https://www.transavia.com', Eurowings: 'https://www.eurowings.com', 'Turkish Airlines': 'https://www.turkishairlines.com', Pegasus: 'https://www.flypgs.com', Emirates: 'https://www.emirates.com/it', 'Qatar Airways': 'https://www.qatarairways.com', Etihad: 'https://www.etihad.com', 'All Nippon Airways': 'https://www.ana.co.jp', 'Japan Airlines': 'https://www.jal.co.jp', Aegean: 'https://it.aegeanair.com', 'Aer Lingus': 'https://www.aerlingus.com', Norwegian: 'https://www.norwegian.com', Finnair: 'https://www.finnair.com', SAS: 'https://www.flysas.com', LOT: 'https://www.lot.com', Neos: 'https://www.neosair.it' };
export const officialSites = (f) => f.airlines.filter((a) => SITES[a]).map((a) => [a, SITES[a]]);
