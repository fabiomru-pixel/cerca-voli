// Logica pura (niente rete, niente DOM): la usano la pagina e i test.
import { AIRPORTS, BY_CODE } from './airports.js';

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function searchAirports(q, limit = 7) {
  const t = norm(q.trim());
  if (!t) return [];
  const score = (a) => {
    if (a.code.toLowerCase() === t) return 0;
    if (norm(a.city).startsWith(t)) return 1;
    if (norm(a.name).startsWith(t)) return 2;
    if (norm(a.country).startsWith(t)) return 3;
    return norm(`${a.city} ${a.name}`).includes(t) ? 4 : 9;
  };
  return AIRPORTS.map((a) => [score(a), a]).filter(([s]) => s < 9)
    .sort((x, y) => x[0] - y[0]).slice(0, limit).map(([, a]) => a);
}

export function nearby(code, radius, limit = 4) {
  const c = BY_CODE.get(code);
  if (!c || !radius) return [];
  return AIRPORTS.filter((a) => a.code !== code).map((a) => ({ ...a, km: Math.round(km(c, a)) }))
    .filter((a) => a.km <= radius).sort((a, b) => a.km - b.km).slice(0, limit);
}

// Date come 'AAAA-MM-GG'
export const addDays = (d, n) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const nightsBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);

export function googleLink({ from, to, out, ret }) {
  const q = `Flights from ${from} to ${to} on ${out}${ret ? ` through ${ret}` : ' one way'}`;
  return `https://www.google.com/travel/flights?hl=it&curr=EUR&q=${encodeURIComponent(q)}`;
}

/** Costo "vero": prezzo + valore che dai a ogni ora in più rispetto al volo più veloce. */
export function rank(flights, mode, hourValue = 10) {
  const priced = flights.filter((f) => f.price != null);
  const none = flights.filter((f) => f.price == null);
  const fastest = Math.min(...priced.map((f) => f.duration || Infinity));
  const key = {
    prezzo: (f) => f.price + (f.duration || 0) / 1e5,
    durata: (f) => (f.duration || 1e6) + f.price / 1e5,
    compromesso: (f) => f.price + (((f.duration || fastest) - fastest) / 60) * hourValue,
  }[mode];
  return [...priced].sort((a, b) => key(a) - key(b)).concat(none);
}

/** Andata e ritorno comprati come due biglietti: ordina le coppie per prezzo totale. */
export function pairOneWays(outs, rets, limit = 5) {
  const cheap = (l) => rank(l, 'prezzo').filter((f) => f.price != null).slice(0, 12);
  const res = [];
  for (const o of cheap(outs)) for (const r of cheap(rets)) {
    const a = o.legs[0], b = o.legs.at(-1), c = r.legs[0], d = r.legs.at(-1);
    if (c.dep <= b.arr) continue;
    res.push({ out: o, ret: r, price: o.price + r.price, openJaw: b.to !== c.from || a.from !== d.to });
  }
  return res.sort((x, y) => x.price - y.price).slice(0, limit);
}

/** Voli per una città "oltre" che fanno scalo nella destinazione voluta. */
export function hiddenCity(flights, wanted) {
  const w = new Set(wanted);
  return rank(flights.filter((f) => f.price != null && f.legs.slice(0, -1).some((l) => w.has(l.to))), 'prezzo')
    .map((f) => {
      const i = f.legs.findIndex((l) => w.has(l.to));
      return { ...f, stopAt: f.legs[i].to, stopArr: f.legs[i].arr, ticketTo: f.legs.at(-1).to };
    });
}

const hm = (s) => +s.slice(11, 13) * 60 + +s.slice(14, 16);
export const dur = (m) => (m == null ? 'n.d.' : [m >= 60 && `${Math.floor(m / 60)}h`, (m % 60 || m < 60) && `${m % 60}m`].filter(Boolean).join(' '));

function auditLeg(f, name, add) {
  f.legs.forEach((l, i) => {
    const next = f.legs[i + 1];
    if (next) {
      const lay = f.layovers[i];
      const min = lay?.duration ?? null;
      if (l.to !== next.from) add('rischio', `${name}: cambio aeroporto`, `Arrivi a ${l.to} e riparti da ${next.from}: trasferimento e nuovi controlli a tuo carico.`);
      if (min != null && min < 60) add('rischio', `${name}: scalo cortissimo a ${l.to}`, `${dur(min)}: basta poco ritardo per perdere la coincidenza.`);
      else if (min != null && min < 90) add('attenzione', `${name}: scalo stretto a ${l.to}`, `${dur(min)}. Accettabile solo con biglietto unico.`);
      else if (min != null && min > 300) add('attenzione', `${name}: scalo lungo a ${l.to}`, `${dur(min)}: considera pasti e attesa.`);
      if (lay?.overnight) add('attenzione', `${name}: notte in scalo a ${l.to}`, 'Metti in conto un hotel e verifica se l’aeroporto resta aperto.');
    }
    if (l.delayed) add('attenzione', `${name}: ${l.num} è spesso in ritardo`, 'Google segnala ritardi frequenti oltre 30 minuti su questo volo.');
  });
  const a = f.legs[0], z = f.legs.at(-1);
  if (hm(a.dep) < 390) add('attenzione', `${name}: partenza alle ${a.dep.slice(11, 16)}`, 'Controlla se ci sono mezzi per l’aeroporto a quell’ora: taxi o hotel cambiano il costo.');
  if (hm(z.arr) >= 1350 || hm(z.arr) < 300) add('attenzione', `${name}: arrivo alle ${z.arr.slice(11, 16)}`, 'I mezzi pubblici potrebbero essere finiti.');
  if (new Set(f.legs.map((l) => l.airline)).size > 1) add('attenzione', `${name}: compagnie diverse`, 'Verifica che sia un biglietto unico e che il bagaglio arrivi a destinazione.');
}

/** Controllo finale (punto 7). Non inventa costi: quelli ignoti li segnala come tali. */
export function audit({ out, ret = null, price, insights = null, bags = null, transfer = null, all = [], mainFrom, separate = false }) {
  const items = [];
  const add = (level, title, text) => items.push({ level, title, text });
  if (price == null) add('rischio', 'Prezzo non disponibile', 'Google non mostra una tariffa per questo volo: controllala sul sito del venditore.');
  if (separate) add('rischio', 'Biglietti separati', 'Se cambia o salta un volo, l’altro non è protetto e non viene rimborsato.');
  auditLeg(out, ret ? 'Andata' : 'Volo', add);
  if (ret) auditLeg(ret, 'Ritorno', add);
  if (insights?.level === 'high') add('attenzione', 'Prezzo alto per questa rotta', range(insights));
  if (insights?.level === 'low') add('ok', 'Prezzo basso per questa rotta', range(insights));
  if (insights?.level === 'typical') add('ok', 'Prezzo nella norma', range(insights));
  if (bags == null) add('attenzione', 'Costo dei bagagli non inserito', 'Controllalo dal venditore e scrivilo qui sotto: può ribaltare il confronto.');
  if (mainFrom && out.legs[0].from !== mainFrom && transfer == null) add('attenzione', `Parti da ${out.legs[0].from}, non da ${mainFrom}`, 'Aggiungi treno, parcheggio o carburante al totale.');
  const alt = price == null ? null : all.filter((f) => f !== out && f.price != null && f.price <= price * 0.95 && (f.duration || 0) <= (out.duration || 0) + 120)
    .sort((a, b) => a.price - b.price)[0];
  if (alt) add('attenzione', 'C’è un’alternativa più economica', `${alt.airlines.join(' + ')} da ${alt.legs[0].from}: € ${alt.price}, durata ${dur(alt.duration)}.`);
  else if (price != null && all.length > 1) add('ok', 'Nessuna alternativa nettamente migliore', 'Tra i voli trovati nessuno costa almeno il 5% in meno con durata simile.');
  const order = { rischio: 0, attenzione: 1, ok: 2 };
  items.sort((a, b) => order[a.level] - order[b.level]);
  return { items, total: price == null ? null : price + (bags || 0) + (transfer || 0) };
}
const range = (i) => (i.range ? `Fascia tipica secondo Google: € ${i.range[0]}–${i.range[1]}.` : 'Valutazione di Google Flights.');

/** Miglia o denaro (punto 5). Restituisce null se mancano i dati di base. */
export function miles({ cash, miles: m, taxes = 0, ratio = 1, bonus = 0, worth = null, buy = null }) {
  if (!(cash > 0) || !(m > 0) || !(ratio > 0)) return null;
  const saved = cash - taxes;
  const points = Math.ceil((m * ratio) / (1 + bonus / 100));
  const perPoint = (saved * 100) / points;
  const buyTotal = buy > 0 ? (m * buy) / 100 + taxes : null;
  let verdict = 'soglia';
  if (saved <= 0) verdict = 'denaro';
  else if (worth > 0) verdict = perPoint >= worth ? 'miglia' : 'denaro';
  return { perMile: (saved * 100) / m, perPoint, points, saved, buyTotal, verdict };
}

/** Quando comprare (punto 2), solo dai dati di Google: nessuna previsione inventata. */
export function timing(insights, bestPrice) {
  if (!insights) return null;
  const h = insights.history || [];
  const res = { level: insights.level, range: insights.range };
  if (h.length >= 2) {
    const p = h.map((x) => x[1]);
    res.min = Math.min(...p); res.max = Math.max(...p);
    res.days = Math.round((h.at(-1)[0] - h[0][0]) / 86400);
    const cut = h.at(-1)[0] - 14 * 86400;
    const base = h.findLast((x) => x[0] <= cut) || h[0];
    res.trend = Math.round(((p.at(-1) - base[1]) / base[1]) * 100);
  }
  if (insights.range) res.target = Math.round(insights.range[0]);
  const now = bestPrice ?? insights.lowest;
  if (insights.level === 'low') res.advice = 'Compra: è sotto la fascia tipica della rotta.';
  else if (insights.level === 'high') res.advice = res.target ? `Se puoi, aspetta e crea un avviso a € ${res.target}.` : 'Se puoi, aspetta e crea un avviso.';
  else if (res.trend >= 10) res.advice = 'Nella norma ma in salita: se le date sono fisse, non rimandare troppo.';
  else res.advice = res.target && now > res.target ? `Nella norma. Un avviso a € ${res.target} intercetta un vero ribasso.` : 'Nella norma.';
  return res;
}
