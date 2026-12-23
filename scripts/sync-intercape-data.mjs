import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDirectory = path.join(root, 'public', 'data')
const [routes, trips] = await Promise.all([
  readJson(path.join(dataDirectory, 'routes.json')),
  readJson(path.join(dataDirectory, 'trips.json')),
])

if (!routes.dataVersion || routes.dataVersion !== trips.dataVersion) {
  throw new Error('public/data/routes.json and trips.json must have the same dataVersion.')
}
if (!Array.isArray(routes.cities) || !Array.isArray(routes.routes) || !Array.isArray(trips.trips)) {
  throw new Error('Intercape data files are missing required arrays.')
}
console.log(`Validated ${routes.routes.length} routes and ${trips.trips.length} trips (${routes.dataVersion}).`)

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`Could not read valid JSON at ${path.relative(root, filePath)}: ${error.message}`)
  }
}
