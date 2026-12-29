# Cerca Voli

Web app per telefono che cerca la soluzione più economica **contando tutto**: biglietto, bagaglio e tragitto fino all'aeroporto. Con un tocco confronta i tuoi aeroporti, tutto il mese e i mesi vicini, anche rientrando in un aeroporto diverso o con compagnie diverse.

Nessuna chiave, nessuna registrazione, nessuna password.

## Tipi di ricerca

- **Andata e ritorno / solo andata**: mese intero o date precise, anche verso *ovunque costi meno*.
- **Weekend**: partenza venerdì o sabato, rientro domenica o lunedì.
- **Più tappe**: 2 o 3 città con le notti minime e massime di ciascuna; può provare anche gli altri ordini. Ogni volo è un biglietto separato.

## Come funziona

- Le ricerche partono dal telefono verso il servizio pubblico di Kiwi.com (`mcp.kiwi.com`). Le soluzioni migliori vengono ricontrollate su lastminute.com (`mcp.lastminute.com`) ed eDreams: lo stesso volo può avere prezzi diversi.
- I voli diretti Ryanair vengono controllati anche sul sito Ryanair; a parità di prezzo l'app consiglia la compagnia. Le altre compagnie, Skyscanner e Google Flights non hanno un accesso pubblico ai prezzi: l'app offre i link per confrontare a mano.
- Il server (Cloudflare Workers) serve agli avvisi e a inoltrare le ricerche a eDreams, che non risponde ai browser. Per gli avvisi ricontrolla i viaggi salvati ogni mattina e manda una notifica se il costo reale scende.
- Le preferenze restano sul telefono; creando un avviso vengono salvati sul server il viaggio, i costi indicati e un codice casuale del dispositivo.

## Installazione

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fabiomru-pixel/cerca-voli)

Poi apri l'indirizzo `….workers.dev` dal telefono e scegli *Aggiungi a schermata Home*.

## Limiti

- Il controllo su Ryanair usa un servizio non documentato, che può cambiare senza preavviso.
- I servizi usati sono gratuiti e oggi non chiedono chiavi, ma non hanno limiti d'uso pubblicati: potrebbero cambiare o essere limitati.
- Kiwi.com, lastminute.com ed eDreams sono agenzie: possono non avere tutte le compagnie e il prezzo può differire da quello del sito ufficiale.
- Ogni ricerca restituisce al massimo 15 voli; per questo l'app ne fa diverse.
- Bagagli e tragitti sono stime inserite da te.
- Massimo 5 avvisi per telefono e 20 in totale. Non disponibili per i viaggi a più tappe.
- Gli avvisi seguono solo i prezzi di Kiwi.com: lastminute.com rifiuta le ricerche fatte dai server.

## Sviluppo

`npm test` esegue i test con dati finti. `node test/serve.mjs` apre un'anteprima con prezzi reali.
