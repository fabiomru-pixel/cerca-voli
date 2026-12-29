# Cerca Voli

Web app per telefono che cerca la soluzione più economica **contando tutto**: biglietto, bagaglio e tragitto fino all'aeroporto. Con un tocco confronta i tuoi aeroporti, tutto il mese e i mesi vicini, anche rientrando in un aeroporto diverso o con compagnie diverse.

Nessuna chiave, nessuna registrazione, nessuna password.

## Come funziona

- Le ricerche partono dal telefono verso il servizio pubblico di Kiwi.com (`mcp.kiwi.com`).
- Il server (Cloudflare Workers) serve solo agli avvisi: ricontrolla i viaggi salvati ogni mattina e manda una notifica se il costo reale scende.
- Le preferenze restano sul telefono; creando un avviso vengono salvati sul server il viaggio, i costi indicati e un codice casuale del dispositivo.

## Installazione

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fabiomru-pixel/cerca-voli)

Poi apri l'indirizzo `….workers.dev` dal telefono e scegli *Aggiungi a schermata Home*.

## Limiti

- Il servizio di Kiwi.com è gratuito e oggi non chiede chiavi, ma non ha limiti d'uso pubblicati: potrebbe cambiare o essere limitato.
- Kiwi.com è un'agenzia: può non avere tutte le compagnie e il prezzo può differire da quello del sito ufficiale.
- Ogni ricerca restituisce al massimo 15 voli; per questo l'app ne fa diverse.
- Bagagli e tragitti sono stime inserite da te.
- Massimo 5 avvisi per telefono e 20 in totale.

## Sviluppo

`npm test` esegue i test con dati finti. `node test/serve.mjs` apre un'anteprima con prezzi reali.
