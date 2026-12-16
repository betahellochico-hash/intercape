import { create } from 'zustand'
import {
  getDayStrip,
  searchCities,
  searchTrips,
} from './intercape-data/src/dataStore'

let latestTripsRequest = 0

export const useRouteStore = create((set) => ({
  cities: [],
  trips: [],
  dayStrip: [],
  loading: false,
  tripLoading: false,
  loaded: false,
  error: null,

  loadCatalog: async () => {
    set({ loading: true, error: null })
    try {
      const cities = await searchCities('', { includeUnavailable: true })
      set({ cities, loading: false, loaded: true })
    } catch (error) {
      set({ loading: false, error })
      throw error
    }
  },

  loadTrips: async (originId, destinationId, date, sort = 'earliest') => {
    const requestId = ++latestTripsRequest
    if (!originId || !destinationId || !date) {
      set({ trips: [], dayStrip: [], tripLoading: false, error: null })
      return []
    }
    set({ tripLoading: true, error: null })
    try {
      const [trips, dayStrip] = await Promise.all([
        searchTrips({ originId, destinationId, date, sort }),
        getDayStrip(originId, destinationId, startOfWeek(date), 7),
      ])
      if (!trips.length) {
        console.error('Route data returned no trips for a selected pair and date.', { originId, destinationId, date })
      }
      if (requestId === latestTripsRequest) set({ trips, dayStrip, tripLoading: false, error: null })
      return trips
    } catch (error) {
      if (requestId === latestTripsRequest) set({ trips: [], dayStrip: [], error, tripLoading: false })
      throw error
    }
  },
}))

function startOfWeek(date) {
  const [year, month, day] = date.split('-').map(Number)
  const utcDate = new Date(Date.UTC(year, month - 1, day))
  const mondayOffset = (utcDate.getUTCDay() + 6) % 7
  utcDate.setUTCDate(utcDate.getUTCDate() - mondayOffset)
  return utcDate.toISOString().slice(0, 10)
}
