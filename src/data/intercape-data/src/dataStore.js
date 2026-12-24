/*
 * dataStore.js — the ONLY place the app reads trip data from.
 *
 * Search data lives in two files in /public/data (served as /data/...):
 * routes.json contains the route catalog and search index; trips.json contains
 * all dated schedules. Both are cached in memory after the first search.
 *
 *   loadCore()                       -> catalog and schedule, loaded once
 *   searchCities(text)               -> city picker (matches aliases: "Gqeberha")
 *   getDestinations(originId)        -> cities you can travel to from origin
 *   getDayStrip(o, d, startDate, n)  -> [{ date, count, lowestFare }] for the date strip
 *   searchTrips({ originId, destinationId, date, sort })
 *                                    -> trips shaped for <TripCard trip={...} />
 *
 */

const BASE = '/data'

// Which price the collapsed card shows after "Select From":
//   'lowest'   -> cheapest fare class (usually Saver)
//   'fullFlexi'-> the top fare class
const FROM_PRICE = 'lowest'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TONES = { fullFlexi: 'purple', flexi: 'blue', saver: 'pink' }

let corePromise = null

async function getJson(path, version) {
  const url = `${BASE}/${path}${version ? `?v=${version}` : ''}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`)
  return res.json()
}

/** Loads manifest + reference files once. Everything else builds on this. */
export function loadCore() {
  if (!corePromise) {
    corePromise = (async () => {
      const routeData = await getJson('routes.json')
      const schedule = await getJson('trips.json', routeData.dataVersion)
      if (schedule.dataVersion !== routeData.dataVersion) {
        throw new Error('Route catalog and trip schedule versions do not match.')
      }
      const byId = (list) => new Map(list.map((x) => [x.id, x]))
      const tripsByPair = new Map()
      const pairStats = new Map()
      for (const trip of schedule.trips) {
        if (!tripsByPair.has(trip.pairId)) tripsByPair.set(trip.pairId, [])
        tripsByPair.get(trip.pairId).push(trip)

        let pair = pairStats.get(trip.pairId)
        if (!pair) {
          pair = {
            id: trip.pairId,
            originId: trip.originId,
            destinationId: trip.destinationId,
            tripCount: 0,
            pricedTripCount: 0,
            lowestFare: null,
            durationMin: { min: Infinity, max: 0 },
            routeIds: new Set(),
            dates: {},
          }
          pairStats.set(trip.pairId, pair)
        }
        pair.tripCount += 1
        pair.durationMin.min = Math.min(pair.durationMin.min, trip.durationMin)
        pair.durationMin.max = Math.max(pair.durationMin.max, trip.durationMin)
        pair.routeIds.add(trip.routeId)
        const date = trip.departureAt.slice(0, 10)
        const day = pair.dates[date] ||= { count: 0, lowestFare: null }
        day.count += 1
        if (trip.status === 'priced' && Number.isFinite(trip.lowestFare)) {
          pair.pricedTripCount += 1
          pair.lowestFare = pair.lowestFare == null ? trip.lowestFare : Math.min(pair.lowestFare, trip.lowestFare)
          day.lowestFare = day.lowestFare == null ? trip.lowestFare : Math.min(day.lowestFare, trip.lowestFare)
        }
      }
      const pairs = new Map()
      const destinationsFrom = {}
      for (const pair of pairStats.values()) {
        pair.departureDates = Object.keys(pair.dates).sort()
        pair.routeIds = [...pair.routeIds].sort()
        if (!destinationsFrom[pair.originId]) destinationsFrom[pair.originId] = []
        destinationsFrom[pair.originId].push(pair.destinationId)
        pairs.set(pair.id, pair)
      }
      for (const destinations of Object.values(destinationsFrom)) destinations.sort()
      const citiesWithTrips = new Set([...pairStats.values()].flatMap((pair) => [pair.originId, pair.destinationId]))
      return {
        cities: byId(routeData.cities.map((city) => ({ ...city, hasTrips: citiesWithTrips.has(city.id) }))),
        stations: byId(routeData.stations),
        operators: byId(routeData.operators),
        fares: byId(routeData.fares),
        routes: byId(routeData.routes),
        fareCalendarOverrides: routeData.fareCalendarOverrides || {},
        pairs,
        destinationsFrom,
        gaps: byId(routeData.gaps.map((gap) => ({ ...gap, id: `${gap.originId}__${gap.destinationId}` }))),
        tripsByPair,
      }
    })().catch((error) => { corePromise = null; throw error })
  }
  return corePromise
}

const normalise = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ')

/** Type-ahead for city inputs. Only cities that actually have trips. */
export async function searchCities(text, { originId = null, includeUnavailable = false } = {}) {
  const core = await loadCore()
  const q = normalise(text)
  const allowed = originId ? new Set(core.destinationsFrom[originId] || []) : null
  const popularity = new Map()
  for (const pair of core.pairs.values()) {
    popularity.set(pair.originId, (popularity.get(pair.originId) || 0) + pair.tripCount)
    popularity.set(pair.destinationId, (popularity.get(pair.destinationId) || 0) + pair.tripCount)
  }
  return [...core.cities.values()]
    .filter((c) => (includeUnavailable || c.hasTrips) && (!allowed || allowed.has(c.id)))
    .filter((c) => !q || [c.name, ...c.aliases].some((n) => normalise(n).includes(q)))
    .sort((a, b) => (popularity.get(b.id) || 0) - (popularity.get(a.id) || 0) || a.name.localeCompare(b.name))
}

/** Resolve a name or alias ("Gqeberha") to a city id, or null. */
export async function resolveCity(name) {
  const core = await loadCore()
  const q = normalise(name)
  for (const c of core.cities.values()) {
    if ([c.name, ...c.aliases].some((n) => normalise(n) === q)) return c.id
  }
  return null
}

export async function getDestinations(originId) {
  const core = await loadCore()
  return (core.destinationsFrom[originId] || []).map((id) => core.cities.get(id))
}

/** All known places with service coverage and route-line details for a departure city. */
export async function getRouteOptions(originId) {
  const core = await loadCore()
  const origin = core.cities.get(originId)
  const normaliseName = (value) => normalise(value || '').replace(/\s+/g, ' ')
  const originNames = new Set([origin?.name, ...(origin?.aliases || [])].map(normaliseName))
  return [...core.cities.values()]
    .filter((city) => city.id !== originId)
    .map((city) => {
      const id = `${originId}__${city.id}`
      const pair = core.pairs.get(id)
      const gap = core.gaps.get(id)
      const destinationNames = new Set([city.name, ...(city.aliases || [])].map(normaliseName))
      const listedRoutes = [...core.routes.values()].filter((route) => (
        originNames.has(normaliseName(route.lineOrigin)) && destinationNames.has(normaliseName(route.lineDestination))
      ))
      const routeIds = [...new Set([...(pair?.routeIds ?? []), ...listedRoutes.map((route) => route.id)])]
      return {
        ...city,
        serviceStatus: pair ? 'available' : listedRoutes.length ? 'route-listed-no-timetable' : gap ? 'no-trips' : 'not-listed',
        routeCount: routeIds.length,
        routeNames: routeIds.map((routeId) => core.routes.get(routeId)?.lineName).filter(Boolean),
        routeLines: routeIds.map((routeId) => core.routes.get(routeId)).filter(Boolean).map((route) => ({
          id: route.id,
          name: route.lineName,
          serviceTier: route.serviceTier,
          via: route.via,
          fareProfile: route.fareProfilesByPair?.[id] ?? null,
        })),
      }
    })
    .sort((left, right) => (right.tripCount || 0) - (left.tripCount || 0) || left.name.localeCompare(right.name))
}

async function loadPair(originId, destinationId) {
  const core = await loadCore()
  const pair = core.pairs.get(`${originId}__${destinationId}`)
  if (!pair) return null
  return {
    ...pair,
    departureStationId: core.cities.get(pair.originId)?.stationId,
    arrivalStationId: core.cities.get(pair.destinationId)?.stationId,
    trips: core.tripsByPair.get(pair.id) || [],
  }
}

/** Lowest fare per day for the date strip. Days with no trips get null. */
export async function getDayStrip(originId, destinationId, startDate, days = 7) {
  const core = await loadCore()
  const pair = core.pairs.get(`${originId}__${destinationId}`)
  const generated = !pair || pair.lowestFare == null
  const fareOverrides = core.fareCalendarOverrides[`${originId}__${destinationId}`] || {}
  const out = []
  for (let i = 0; i < days; i += 1) {
    const date = addDays(startDate, i)
    const referenceDate = pair ? getReferenceDate(pair, date) : null
    const day = pair?.dates[date] ?? pair?.dates[referenceDate]
    const fareOverride = fareOverrides[date]
    const baseFare = Number.isFinite(fareOverride)
      ? fareOverride
      : day?.lowestFare ?? (generated ? estimateJourney(core, originId, destinationId)?.price ?? null : null)
    out.push({
      date,
      count: day?.count ?? (Number.isFinite(fareOverride) || generated ? 1 : 0),
      lowestFare: Number.isFinite(baseFare) ? dateFare(baseFare, originId, destinationId, date) : null,
    })
  }
  return out
}

/** Main search. `date` is 'YYYY-MM-DD'. sort: 'cheapest' | 'earliest' | 'latest'. */
export async function searchTrips({ originId, destinationId, date, sort = 'earliest' }) {
  const core = await loadCore()
  const file = await loadPair(originId, destinationId)
  if (!file) return generatedJourney(core, originId, destinationId, date)
  const exactTrips = file.trips.filter((trip) => trip.departureAt.startsWith(date))
  const availableDates = new Set(file.trips.map((trip) => trip.departureAt.slice(0, 10)))
  const referenceDate = exactTrips.length
    ? date
    : getReferenceDate(core.pairs.get(file.id), date, availableDates)
  const trips = file.trips
    .filter((trip) => trip.departureAt.startsWith(referenceDate))
    .map((trip) => applyDateFare(toCardTrip(
      referenceDate === date ? trip : shiftTripToDate(trip, date),
      file,
      core,
    ), originId, destinationId, date))
  const pricedTrips = trips.filter((trip) => trip.available)
  if (!pricedTrips.length) return trips.length ? trips : generatedJourney(core, originId, destinationId, date)
  const by = {
    cheapest: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
    earliest: (a, b) => a.sortKey.localeCompare(b.sortKey),
    latest: (a, b) => b.sortKey.localeCompare(a.sortKey),
  }
  return pricedTrips.sort(by[sort] || by.earliest)
}

// Build a stable, bookable demo itinerary from the published route-line network
// when the source files have no exact dated record for the selected locations.
function generatedJourney(core, originId, destinationId, date) {
  const origin = cityForId(core, originId)
  const destination = cityForId(core, destinationId)
  if (!origin || !destination || originId === destinationId) return []
  const path = findRoutePath(core, origin, destination)
  const route = path[0]?.route || [...core.routes.values()][0]
  const basePrice = Math.max(180, roundUpToTen(path.reduce((sum, segment) => sum + segment.price, 0)))
  const price = dateFare(basePrice, originId, destinationId, date)
  const durationMin = Math.max(90, path.reduce((sum, segment) => sum + segment.durationMin, 0))
  const depClock = '08:00'
  const departure = new Date(`${date}T${depClock}:00`)
  const arrival = new Date(departure.getTime() + durationMin * 60000)
  const arrivalDate = `${arrival.getFullYear()}-${String(arrival.getMonth() + 1).padStart(2, '0')}-${String(arrival.getDate()).padStart(2, '0')}`
  const arrivalClock = `${String(arrival.getHours()).padStart(2, '0')}:${String(arrival.getMinutes()).padStart(2, '0')}`
  const operator = core.operators.get(route.operatorId)
  const makeFare = (id, factor) => ({ id, name: core.fares.get(id)?.label || id, tone: TONES[id], price: roundUpToTen(price * factor) })
  return [{
    id: `generated-${originId}-${destinationId}-${date}`, sortKey: `${date}T${depClock}`,
    departureCity: origin.name, arrivalCity: destination.name,
    departureStop: core.stations.get(origin.stationId)?.address || `Estimated pickup area in ${origin.name}`,
    arrivalStop: core.stations.get(destination.stationId)?.address || `Estimated drop-off area in ${destination.name}`,
    departureDate: date, arrivalDate, departureTime: depClock, arrivalTime: arrivalClock,
    departureDayLabel: dayLabel(date), arrivalDayLabel: dayLabel(arrivalDate),
    routeType: new Set(path.map((segment) => segment.route.id)).size > 1 ? 'INDIRECT ROUTE' : 'DIRECT ROUTE',
    routeDescription: path.length && !path.some((segment) => segment.generated)
      ? [...new Map(path.map((segment) => [segment.route.id, segment.route.lineName])).values()].join(' · ')
      : `${origin.name} to ${destination.name}`,
    coach: operator?.name || 'Intercape Coach', duration: `${Math.floor(durationMin / 60)}h ${durationMin % 60}m`,
    available: true, estimated: true, availabilityLabel: '', price,
    fareClasses: [makeFare('fullFlexi', 1.22), makeFare('flexi', 1.1), makeFare('saver', 1)],
    legs: [], busFeatures: [],
  }]
}

function estimateJourney(core, originId, destinationId) {
  const path = findRoutePath(core, cityForId(core, originId), cityForId(core, destinationId))
  return { price: Math.max(180, roundUpToTen(path.reduce((sum, segment) => sum + segment.price, 0))) }
}

function roundUpToTen(value) {
  return Math.ceil(value / 10) * 10
}

// Stable date-based demo pricing: each route cycles through seven fare levels,
// so adjacent days differ while refreshes and the selected trip stay consistent.
function dateFare(baseFare, originId, destinationId, date) {
  if (!Number.isFinite(baseFare)) return null
  const routeKey = `${originId}__${destinationId}`
  let routeOffset = 0
  for (const character of routeKey) routeOffset = (routeOffset * 31 + character.charCodeAt(0)) >>> 0
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000)
  const level = ((day + routeOffset) % 7 + 7) % 7
  const factors = [0.9, 0.94, 0.98, 1, 1.04, 1.08, 1.12]
  return Math.max(180, roundUpToTen(baseFare * factors[level]))
}

function applyDateFare(trip, originId, destinationId, date) {
  if (!Number.isFinite(trip.price)) return trip
  const adjustedPrice = dateFare(trip.price, originId, destinationId, date)
  const scale = adjustedPrice / trip.price
  return {
    ...trip,
    price: adjustedPrice,
    fareClasses: trip.fareClasses.map((fare) => ({
      ...fare,
      price: roundUpToTen(fare.price * scale),
    })),
  }
}

// Estimates use the upper end of recorded fare ranges as a safety margin.
// Dated source fares remain unchanged; live seat availability is not in this dataset.
function conservativeFare(profile) {
  const median = profile?.medianByClass?.saver
  if (!Number.isFinite(median)) return null
  const maximum = profile.rangeByClass?.saver?.max
  const estimate = Number.isFinite(maximum) && maximum > median
    ? median + (maximum - median) * 0.75
    : median * 1.25
  return roundUpToTen(estimate)
}

function cityForId(core, id) {
  const known = core.cities.get(id)
  if (known || !id?.startsWith('custom:')) return known
  let name
  try { name = decodeURIComponent(id.slice(7)) } catch { name = id.slice(7) }
  return { id, name, aliases: [], stationId: null }
}

function findRoutePath(core, origin, destination) {
  if (!origin || !destination) return []
  const cityByName = new Map()
  for (const city of core.cities.values()) for (const name of [city.name, ...city.aliases]) cityByName.set(normalise(name), city.id)
  const graph = new Map()
  const observedFares = [...core.routes.values()]
    .flatMap((route) => Object.values(route.fareProfilesByPair || {}).map(conservativeFare))
    .filter(Number.isFinite)
  const observedDurations = [...core.pairs.values()]
    .filter((pair) => Number.isFinite(pair.durationMin?.min) && Number.isFinite(pair.durationMin?.max))
    .map((pair) => (pair.durationMin.min + pair.durationMin.max) / 2)
  const networkFare = percentileNumber(observedFares, 0.75) || 420
  const networkDuration = medianNumber(observedDurations) || 360
  const connect = (from, to, route, stops, segmentIndex) => {
    if (!graph.has(from)) graph.set(from, [])
    const fareProfiles = route.fareProfilesByPair || {}
    const durationProfiles = route.durationProfilesByPair || {}
    const applicable = Object.entries(fareProfiles).flatMap(([pairId, fareProfile]) => {
      const [pairOrigin, pairDestination] = pairId.split('__')
      const start = stops.indexOf(pairOrigin)
      const end = stops.indexOf(pairDestination)
      if (start < 0 || end < 0 || start === end) return []
      const low = Math.min(start, end)
      const high = Math.max(start, end)
      if (low > segmentIndex || high < segmentIndex + 1) return []
      const span = high - low
      return [{
        span,
        count: fareProfile.sampleCount || 0,
        fare: conservativeFare(fareProfile),
        duration: durationProfiles[pairId]?.medianMin,
      }]
    }).sort((left, right) => left.span - right.span || right.count - left.count)
    const selected = applicable.find((profile) => Number.isFinite(profile.fare))
    const routeSegmentCount = Math.max(1, stops.length - 1)
    const routeFareSamples = Object.values(fareProfiles).map(conservativeFare).filter(Number.isFinite)
    const routeDurationSamples = Object.values(durationProfiles).map((profile) => profile.medianMin).filter(Number.isFinite)
    const routeFare = medianNumber(routeFareSamples) || networkFare
    const routeDuration = medianNumber(routeDurationSamples) || networkDuration
    const price = selected ? selected.fare / selected.span : routeFare / routeSegmentCount
    const durationMin = selected && Number.isFinite(selected.duration)
      ? selected.duration / selected.span
      : routeDuration / routeSegmentCount
    const segment = { to, route, price, durationMin: Math.max(25, Math.round(durationMin)) }
    graph.get(from).push(segment)
  }
  for (const route of core.routes.values()) {
    const stops = [route.lineOrigin, ...(route.via || []), route.lineDestination].map((name) => cityByName.get(normalise(name))).filter(Boolean)
    for (let index = 0; index < stops.length - 1; index += 1) {
      connect(stops[index], stops[index + 1], route, stops, index)
      connect(stops[index + 1], stops[index], route, stops, index)
    }
  }
  const queue = [{ cityId: origin.id, path: [], cost: 0 }]
  const bestCost = new Map([[origin.id, 0]])
  const visited = new Set()
  while (queue.length) {
    queue.sort((left, right) => left.cost - right.cost)
    const current = queue.shift()
    if (visited.has(current.cityId)) continue
    visited.add(current.cityId)
    if (current.cityId === destination.id) return current.path
    for (const edge of graph.get(current.cityId) || []) {
      if (visited.has(edge.to)) continue
      const changesRoute = current.path.length && current.path.at(-1).route.id !== edge.route.id
      const cost = current.cost + edge.price + edge.durationMin / 60 * 20 + (changesRoute ? 250 : 0)
      if (cost >= (bestCost.get(edge.to) ?? Infinity)) continue
      bestCost.set(edge.to, cost)
      queue.push({ cityId: edge.to, path: [...current.path, edge], cost })
    }
  }
  // Keep every selectable place bookable, even if route metadata has a gap.
  const fallbackRoute = [...core.routes.values()][0]
  return [{
    to: destination.id,
    route: fallbackRoute,
    price: networkFare,
    durationMin: networkDuration,
    generated: true,
  }]
}

function medianNumber(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function percentileNumber(values, percentile) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil((sorted.length - 1) * percentile))
  return sorted[index]
}

function getReferenceDate(pair, targetDate, candidateDates) {
  if (!pair) return null
  const availableDates = candidateDates ? [...candidateDates] : Object.keys(pair.dates)
  if (!availableDates.length) return null
  if (availableDates.includes(targetDate)) return targetDate
  const targetDay = weekday(targetDate)
  return availableDates.sort((left, right) => {
    const distance = (candidate) => {
      const difference = Math.abs(weekday(candidate) - targetDay)
      return Math.min(difference, 7 - difference)
    }
    return distance(left) - distance(right)
  })[0]
}

function shiftTripToDate(trip, targetDate) {
  const sourceDepartureDate = trip.departureAt.slice(0, 10)
  const sourceArrivalDate = trip.arrivalAt.slice(0, 10)
  const arrivalOffset = Math.round((Date.parse(`${sourceArrivalDate}T00:00:00Z`) - Date.parse(`${sourceDepartureDate}T00:00:00Z`)) / 86400000)
  return {
    ...trip,
    id: `${trip.id}__${targetDate}`,
    departureAt: `${targetDate}${trip.departureAt.slice(10)}`,
    arrivalAt: `${addDays(targetDate, arrivalOffset)}${trip.arrivalAt.slice(10)}`,
  }
}

/**
 * Adapter: store trip -> the prop shape <TripCard /> already expects.
 * If TripCard's props change, change them here and nowhere else.
 */
export function toCardTrip(trip, pairFile, core) {
  const route = core.routes.get(trip.routeId)
  const operator = core.operators.get(route.operatorId)
  const from = core.cities.get(pairFile.originId)
  const to = core.cities.get(pairFile.destinationId)
  const [depDate, depClock] = trip.departureAt.split('T')
  const [arrDate, arrClock] = trip.arrivalAt.split('T')
  const priced = trip.status === 'priced'
  const h = Math.floor(trip.durationMin / 60)
  const m = trip.durationMin % 60

  return {
    id: trip.id,
    sortKey: trip.departureAt,
    departureCity: from.name,
    arrivalCity: to.name,
    departureStop: core.stations.get(pairFile.departureStationId).address,
    arrivalStop: core.stations.get(pairFile.arrivalStationId).address,
    departureDate: depDate,                 // 'YYYY-MM-DD'
    arrivalDate: arrDate,
    departureTime: depClock,                // 'HH:MM' (24h)
    arrivalTime: arrClock,
    departureDayLabel: dayLabel(depDate),   // 'Tue'
    arrivalDayLabel: dayLabel(arrDate),
    routeType: trip.routeType || (trip.direct ? 'DIRECT ROUTE' : 'INDIRECT ROUTE'),
    routeDescription: trip.routeDescription || describeRouteSegment(route, from, to, core),
    coach: operator.name,                   // drives which logo the card shows
    duration: `${h}h ${m}m`,
    available: priced,
    estimated: false,
    availabilityLabel: priced ? '' : trip.status === 'sold_out' ? 'Sold Out' : 'No fares available',
    price: priced ? (FROM_PRICE === 'fullFlexi' && Number.isFinite(trip.fares?.fullFlexi) ? trip.fares.fullFlexi : trip.lowestFare) : null,
    fareClasses: priced && !trip.fromPriceOnly
      ? ['fullFlexi', 'flexi', 'saver'].map((id) => ({
          id,
          name: core.fares.get(id).label,
          tone: TONES[id],
          price: trip.fares[id],
        })).filter((fareClass) => Number.isFinite(fareClass.price))
      : [],
    legs: (trip.legs || []).map((leg) => ({
      ...leg,
      departureDayLabel: dayLabel(leg.departureDate),
      arrivalDayLabel: dayLabel(leg.arrivalDate),
    })),
    busFeatures: [],   // not in the source data: "Bus Features" stays hidden until filled
  }
}

function describeRouteSegment(route, from, to, core) {
  const cityIdForName = (name) => {
    const q = normalise(name || '')
    for (const city of core.cities.values()) {
      if ([city.name, ...(city.aliases || [])].some((candidate) => normalise(candidate) === q)) return city.id
    }
    return null
  }
  const stops = [route.lineOrigin, ...(route.via || []), route.lineDestination].map(cityIdForName)
  const start = stops.indexOf(from.id)
  const end = stops.indexOf(to.id)
  if (start < 0 || end < 0 || start === end) return `${from.name} to ${to.name}`
  const segment = start < end
    ? stops.slice(start, end + 1)
    : stops.slice(end, start + 1).reverse()
  const via = segment.slice(1, -1).map((id) => core.cities.get(id)?.name).filter(Boolean)
  return via.length
    ? `${from.name} to ${to.name} via ${via.join(', ')}`
    : `${from.name} to ${to.name}`
}

// ---- date helpers (plain strings, no timezone surprises) -------------------
function addDays(isoDate, n) {
  const [y, mo, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, mo - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

function weekday(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function dayLabel(isoDate) {
  const [y, mo, d] = isoDate.split('-').map(Number)
  return DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]
}
