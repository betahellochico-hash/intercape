# Intercape route data

The app reads two JSON files from `public/data`:

- `routes.json` contains cities, stops, operators, fare classes, route lines, and gaps where no timetable is available.
- `trips.json` contains dated trips. Every trip has a `pairId`, `originId`, and `destinationId` that link it to a route and city in `routes.json`.

## Updating a route

1. Add or edit the route line in `routes.json`.
2. Add or edit the dated trips in `trips.json`, using the route's ID and the matching city IDs. Set `pairId` to `originId__destinationId`.
3. Give both files the same `dataVersion`. The loader builds the searchable pairs and destination list from trip records automatically, and rejects mismatched versions.

Each trip's `routeId` must match a route in `routes.json`. Its `fares` use whole ZAR values for `fullFlexi`, `flexi`, and `saver`; a trip with only `fromPriceOnly` can omit the fare-class prices.

Use `fareCalendarOverrides` in `routes.json` only when a supplied date-strip price has no matching dated departure record yet. Keys are route pair IDs (`originId__destinationId`) and dates (`YYYY-MM-DD`); values are whole ZAR prices. A complete dated trip remains the source for displayed departures and fare classes.

The app loads the catalog and schedule once, then groups the schedule by `pairId` for searches. No spreadsheet, manually maintained search index, or per-route data files are needed at runtime.
