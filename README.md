# Cerca Voli

Web app per telefono che cerca voli economici: date flessibili, aeroporti vicini, tariffe nascoste, avvisi di prezzo, miglia e controllo finale. App, server e controllo giornaliero stanno in un solo progetto Cloudflare Workers.

## Installazione rapida, anche da telefono

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fabiomru-pixel/cerca-voli)

Cloudflare crea una copia del repository nel tuo account GitHub e chiede la password e le due chiavi. Se non hai ancora le chiavi scrivi `dopo`: potrai aggiungerle più avanti.

## Installazione manuale

1. **SerpApi** (prezzi attuali): registrati su serpapi.com e copia la chiave API.
2. **Travelpayouts** (facoltativo: calendario senza consumo di ricerche e scalo fai-da-te; può chiedere di installare uno script sul sito): registrati su travelpayouts.com, collega il programma Aviasales e copia il token API dal profilo.
3. **Cloudflare**: in *Workers & Pages* crea un progetto importando questo repository da GitHub. Comando di deploy: `npx wrangler deploy`. L'archivio degli avvisi viene creato da solo.
4. Nelle impostazioni del Worker, in *Variables and Secrets*, aggiungi come **Secret**:
   - `SERPAPI_KEY`
   - `TRAVELPAYOUTS_TOKEN`
   - `APP_PASSWORD`: una password lunga scelta da te (minimo 8 caratteri). Impedisce ad altri di consumare le tue ricerche.
5. Apri l'indirizzo `….workers.dev` dal telefono, inserisci la password e scegli *Aggiungi a schermata Home*.

Le chiavi non vanno mai scritte nei file del repository.

## Consumo di ricerche SerpApi

| Azione | Ricerche |
|---|---|
| Calendario | da 1 a 3 (0 con Travelpayouts) |
| Mesi a confronto | 1 (0 con Travelpayouts) |
| Scalo fai-da-te | 0, solo con Travelpayouts |
| Prezzi attuali, voli di ritorno, venditori e bagagli, città nascosta | 1 ciascuna |
| Due biglietti separati | 2 |
| Avviso ogni 3 giorni | circa 10 al mese |

Gli avvisi si fermano quando restano 10 ricerche.

## Limiti

- Il calendario di Google accetta un solo aeroporto per lato. Con Travelpayouts i prezzi sono in cache: possono avere alcuni giorni.
- Lo storico prezzi è quello fornito da Google per la singola ricerca.
- Multi-città significa andata e ritorno su aeroporti diversi; non cerca itinerari a tre o più tappe.
- L'elenco aeroporti è selezionato; per gli altri scrivi il codice IATA.

## Sviluppo

`npm test` esegue i test. `node test/serve.mjs` apre un'anteprima con prezzi **finti**.
