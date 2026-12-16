# Intercape data store

Static JSON, no backend. Copy `public/data/` into your app's `public/` folder and
`src/dataStore.js` into `src/`. Everything the UI needs comes through `dataStore.js`.

```
public/data/
  manifest.json        counts, coverage, dataVersion (cache-buster), caveats
  cities.json          source cities plus the supplied searchable place catalog
  stations.json        55 source stops: id, cityId, address (the text shown on the card)
  operators.json       brands + logo paths (Mainliner, Mainliner Express, Big Sky Intercity, Intercape)
  fares.json           Full Flexi / Flexi / Saver: colours + the rules shown in the dialog
  routes.json          121 route lines: name, lineName, serviceTier, via[], operatorId
  search-index.json    112 searchable pairs: trip counts, lowest fare per day (date strip)
  gaps.json            12 pairs that returned no trips in the source query
  trips/<from>__<to>.json   one file per pair, e.g. trips/johannesburg__durban.json
  store.bundle.json    everything above in a single file (2 MB), for tools or offline use
scripts/build_store.py rebuilds all of it from the spreadsheets and reference places
src/dataStore.js       loader, search, and the adapter that feeds <TripCard />
```

## Trip record

```json
{
  "id": "johannesburg__durban__202612171930-0630__pretoria-to-durban-via-ermelo",
  "routeId": "pretoria-to-durban-via-ermelo",
  "departureAt": "2026-12-17T19:30",
  "arrivalAt": "2026-12-18T06:30",
  "durationMin": 660,
  "direct": true,
  "status": "priced",
  "fares": { "fullFlexi": 680, "flexi": 600, "saver": 540 },
  "lowestFare": 540,
  "asOf": "2026-12-17"
}
```

| Field | Meaning |
|---|---|
| `departureAt` / `arrivalAt` | Local SA time (UTC+2), `YYYY-MM-DDTHH:MM`, no offset |
| `status` | `priced`, or `unpriced` (`fares` and `lowestFare` are `null` in the source record) |
| `fares` | Whole rand (ZAR) |
| `asOf` | Date of the scrape the fares come from |
| `id` | `pair__departure-arrivalClock__route`; a second coach with the same times ends in `__2` |

Each trips file starts with `pairId`, `originId`, `destinationId`, `departureStationId`
and `arrivalStationId`, so a trip never repeats its stations.

## Using it

```js
import { searchCities, getDayStrip, searchTrips } from './dataStore'

const cities = await searchCities('gqe')                 // finds Port Elizabeth via its alias
const strip  = await getDayStrip('johannesburg', 'durban', '2026-12-16', 7)
const trips  = await searchTrips({ originId: 'johannesburg', destinationId: 'durban',
                                   date: '2026-12-17', sort: 'cheapest' })
// trips[i] already has the props <TripCard /> expects
```

## Rebuilding

```
pip install pandas openpyxl
python scripts/build_store.py --in a.xlsx b.xlsx --out public/data
```

The build also reads `reference/places.txt` (348 submitted location names). Known
aliases and station variants are grouped under a canonical city; places without a
source timetable remain searchable and receive a generated, estimated itinerary
and fare in the app. These estimates are planning values, not operator-confirmed
quotes or live seat availability.

The script de-duplicates, validates (ids unique, routes and cities exist, arrival minus
departure equals duration, fares ordered) and exits non-zero if anything is wrong.

## What the numbers mean

| | |
|---|---|
| Source rows | 8,642 (5,076 + 3,566) |
| Repeat sightings dropped | 4,346: the same departure came back for several query dates; the latest scrape is kept |
| Trips | 4,396 (4,390 priced, 6 unpriced) |
| Indirect trips | 126 |
| Cities | 331 canonical search locations, including 348 submitted names and aliases |
| Cities with source trips / without | 55 / 276 |
| Pairs with trips / without | 112 / 12 |
| Departure dates | 16-21 Dec 2026, about 708-751 trips per day |

## Known gaps (read before trusting the UI)

1. **Operator is inferred.** The sheets have no brand column (`bus_type` is empty).
   Routes starting with "Express" map to Mainliner Express, everything else to Mainliner.
   Big Sky Intercity is never assigned. Correct this in `OPERATOR_OVERRIDES` in
   `build_store.py`, keyed by `routeId`, then rebuild.
2. **No bus features and no legs.** The card hides "Bus Features" until data exists.
3. **"Select From" price** uses the lowest fare. Switch `FROM_PRICE` in `dataStore.js`
   to `'fullFlexi'` if the real site shows the top fare.
4. **Fare rules** (12/24/48 h, 10/15/25 %, bag weights) come from the dialog screenshots,
   not the spreadsheets.
5. **City renames:** Gqeberha = Port Elizabeth, Makhanda = Grahamstown, Mbombela = Nelspruit.
   Trips are stored under the old names the scraper returned; the new names are aliases.
6. **Four queried cities returned nothing** (Heidelberg, Kimberley, Phalaborwa, Storms River);
   they exist with `hasTrips: false`.
7. **Unpriced rows are not shown as fare cards.** The search uses priced departures,
   or a generated estimate when no priced departure exists, so customers are not left
   with an `N/A` fare.
