import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'src', 'data', 'intercape-data', 'public', 'data')
const destination = path.join(root, 'public', 'data')

await mkdir(path.dirname(destination), { recursive: true })
await rm(destination, { recursive: true, force: true })
await cp(source, destination, { recursive: true })
console.log('Synced Intercape route data to public/data.')
