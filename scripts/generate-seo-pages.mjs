import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataRoot = path.join(root, 'public', 'data')
const outputRoot = path.join(root, 'public')
const siteUrl = 'https://www.intercapebusticket.co.za'

const loadJson = async (file) => JSON.parse(await readFile(path.join(dataRoot, file), 'utf8'))
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]))
const xmlEscape = (value) => escapeHtml(value)
const money = (value) => `R ${new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 0 }).format(value)}`
const slugFor = (pair) => `${pair.originId}-to-${pair.destinationId}`

const [routesFile, schedule] = await Promise.all([
  loadJson('routes.json'), loadJson('trips.json'),
])
if (!routesFile.dataVersion || routesFile.dataVersion !== schedule.dataVersion) {
  throw new Error('Route catalog and trip schedule versions do not match.')
}
const cities = new Map(routesFile.cities.map((city) => [city.id, city]))
const routes = new Map(routesFile.routes.map((route) => [route.id, route]))
const tripsByPair = new Map()
for (const trip of schedule.trips) {
  if (!tripsByPair.has(trip.pairId)) tripsByPair.set(trip.pairId, [])
  tripsByPair.get(trip.pairId).push(trip)
}
const pairs = [...tripsByPair.entries()]
  .map(([id, trips]) => {
    const [originId, destinationId] = id.split('__')
    return { id, originId, destinationId, trips }
  })
  .filter((pair) => pair.trips.some((trip) => trip.status === 'priced'))
  .sort((left, right) => {
    const leftOrigin = cities.get(left.originId)?.name || left.originId
    const rightOrigin = cities.get(right.originId)?.name || right.originId
    return leftOrigin.localeCompare(rightOrigin)
      || (cities.get(left.destinationId)?.name || left.destinationId).localeCompare(cities.get(right.destinationId)?.name || right.destinationId)
  })
const lastmod = (routesFile.generatedAt || new Date().toISOString()).slice(0, 10)
const referenceDate = lastmod
const routeUrls = []
const directoryItems = []

for (const pair of pairs) {
  const origin = cities.get(pair.originId)
  const destination = cities.get(pair.destinationId)
  if (!origin || !destination) continue

  const originName = origin.name
  const destinationName = destination.name
  const routeName = `${originName} to ${destinationName}`
  const slug = slugFor(pair)
  const url = `${siteUrl}/routes/${slug}/`
  const title = `Intercape Bus Tickets: ${routeName} | Book Online`
  const description = `Find Intercape bus tickets from ${originName} to ${destinationName}. Book bus tickets online and check available travel dates and departures.`
  const pairTrips = pair.trips
  const routesForPair = [...new Set(pairTrips.map((trip) => trip.routeId))]
    .map((id) => routes.get(id))
    .filter(Boolean)
  const routeNames = [...new Set(routesForPair.map((route) => route.lineName))].slice(0, 8)
  const routeList = routeNames.length
    ? `<ul>${routeNames.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>`
    : `<p>Use the journey search to check available services for your date.</p>`
  const examples = pairTrips
    .filter((trip) => trip.status === 'priced' && trip.departureAt.slice(0, 10) >= referenceDate)
    .sort((a, b) => a.departureAt.localeCompare(b.departureAt))
    .slice(0, 4)
  const departureList = examples.length
    ? `<div class="departures"><h2>Departures in the available timetable</h2><ul>${examples.map((trip) => {
      const route = routes.get(trip.routeId)
      const date = trip.departureAt.slice(0, 10)
      const time = trip.departureAt.slice(11)
      const durationHours = Math.floor(trip.durationMin / 60)
      const durationMinutes = trip.durationMin % 60
      const duration = `${durationHours}h ${durationMinutes}m`
      return `<li><strong>${escapeHtml(date)} at ${escapeHtml(time)}</strong><span>${escapeHtml(route?.lineName || routeName)} · ${duration} · from ${money(trip.lowestFare)}</span></li>`
    }).join('')}</ul><p class="note">Timetable and fares can change. Confirm the selected travel date in search.</p></div>`
    : ''
  const searchUrl = `/?from=${encodeURIComponent(originName)}&to=${encodeURIComponent(destinationName)}`
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
      { '@type': 'ListItem', position: 2, name: 'Bus routes', item: `${siteUrl}/routes/` },
      { '@type': 'ListItem', position: 3, name: routeName, item: url },
    ],
  }
  const html = `<!doctype html>
<html lang="en-ZA">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta name="robots" content="index,follow,max-image-preview:large">
    <link rel="canonical" href="${url}">
    <meta name="theme-color" content="#fa7620">
    <meta property="og:type" content="website">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <script type="application/ld+json">${JSON.stringify(breadcrumb).replaceAll('<', '\\u003c')}</script>
    <script src="/analytics.js" defer></script>
    <style>
      :root { color-scheme: light; font-family: Arial, Helvetica, sans-serif; color: #292832; background: #f6f5f3; }
      * { box-sizing: border-box; }
      body { margin: 0; line-height: 1.55; }
      a { color: #a9430b; }
      header { padding: 16px max(20px, calc((100% - 980px) / 2)); background: #fff; border-bottom: 1px solid #e9e5e1; }
      header a { color: #302d2e; font-weight: 800; text-decoration: none; }
      main { width: min(100% - 32px, 820px); margin: 0 auto; padding: 48px 0 72px; }
      nav { margin-bottom: 30px; font-size: 14px; }
      .eyebrow { color: #bd5011; font-size: 12px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
      h1 { margin: 8px 0 12px; font-size: clamp(30px, 5vw, 46px); line-height: 1.1; }
      h2 { margin: 32px 0 12px; font-size: 22px; }
      .intro { max-width: 680px; color: #57545b; font-size: 18px; }
      .search { display: inline-flex; margin: 18px 0 10px; padding: 13px 20px; border-radius: 9px; background: #ed711e; color: white; font-weight: 800; text-decoration: none; }
      .note { color: #65616a; font-size: 14px; }
      .departures, .route-lines { margin-top: 28px; padding: 22px; border: 1px solid #e4ded8; border-radius: 12px; background: white; }
      .departures h2, .route-lines h2 { margin: 0 0 14px; }
      ul { padding-left: 22px; }
      .departures li { margin: 0 0 12px; }
      .departures li span { display: block; color: #65616a; font-size: 14px; }
      footer { margin-top: 40px; padding-top: 18px; border-top: 1px solid #e4ded8; font-size: 14px; }
    </style>
  </head>
  <body>
    <header><a href="/">Intercape Bus Ticket Search</a></header>
    <main>
      <nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/routes/">Bus routes</a> / ${escapeHtml(routeName)}</nav>
      <span class="eyebrow">Intercape routes and tickets</span>
      <h1>Bus tickets from ${escapeHtml(originName)} to ${escapeHtml(destinationName)}</h1>
      <p class="intro">Search Intercape bus tickets for ${escapeHtml(routeName)}. Review the route options and available timetable details, then choose your travel date to see fares and departures.</p>
      <a class="search" href="${escapeHtml(searchUrl)}">Book Bus Tickets Online</a>
      <p class="note">Availability and prices depend on your travel date and can change. Confirm the details in the journey search before booking.</p>
      <section class="route-lines"><h2>Route options</h2>${routeList}</section>
      ${departureList}
      <footer><a href="/routes/">Browse all bus routes</a> · <a href="/for-sale/">Trailers and canopies for sale</a></footer>
    </main>
  </body>
</html>
`
  const routeDir = path.join(outputRoot, 'routes', slug)
  await mkdir(routeDir, { recursive: true })
  await writeFile(path.join(routeDir, 'index.html'), html)
  routeUrls.push({ url, lastmod })
  directoryItems.push({ originName, destinationName, url })
}

const groupMap = new Map()
for (const item of directoryItems) {
  const group = groupMap.get(item.originName) || []
  group.push(item)
  groupMap.set(item.originName, group)
}
const routeDirectoryHtml = `<!doctype html>
<html lang="en-ZA"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Intercape Bus Routes | Southern Africa</title>
<meta name="description" content="Browse Intercape bus routes by departure city and destination across Southern Africa.">
<meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${siteUrl}/routes/">
<meta property="og:type" content="website"><meta property="og:url" content="${siteUrl}/routes/"><meta property="og:title" content="Intercape Bus Routes | Southern Africa"><meta property="og:description" content="Browse Intercape bus routes by departure city and destination across Southern Africa.">
<script src="/analytics.js" defer></script>
<style>:root{font-family:Arial,Helvetica,sans-serif;color:#292832;background:#f6f5f3}*{box-sizing:border-box}body{margin:0;line-height:1.5}a{color:#a9430b}header{padding:16px max(20px,calc((100% - 980px)/2));background:white;border-bottom:1px solid #e9e5e1}header a{color:#302d2e;font-weight:800;text-decoration:none}main{width:min(100% - 32px,980px);margin:auto;padding:44px 0 72px}h1{font-size:clamp(30px,5vw,44px);margin:8px 0}.intro{font-size:18px;color:#57545b;max-width:680px}.routes{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:20px;margin-top:30px}.routes section{padding:18px;border:1px solid #e4ded8;border-radius:12px;background:white}.routes h2{margin:0 0 10px;font-size:18px}.routes ul{margin:0;padding-left:20px}.routes li{margin:7px 0}footer{margin-top:36px;padding-top:18px;border-top:1px solid #e4ded8}</style>
</head><body><header><a href="/">Intercape</a></header><main><span>ROUTE DIRECTORY</span><h1>Bus routes across Southern Africa</h1><p class="intro">Choose a departure city to see the destinations and route details available from there.</p><a href="/">Search departures</a><div class="routes">${[...groupMap.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([origin, items])=>`<section><h2>From ${escapeHtml(origin)}</h2><ul>${items.map((item)=>`<li><a href="${item.url}">${escapeHtml(item.originName)} to ${escapeHtml(item.destinationName)} bus tickets</a></li>`).join('')}</ul></section>`).join('')}</div><footer><a href="/for-sale/">Trailers and canopies for sale</a> · <a href="/">Home</a></footer></main></body></html>`
await mkdir(path.join(outputRoot, 'routes'), { recursive: true })
await writeFile(path.join(outputRoot, 'routes', 'index.html'), routeDirectoryHtml)

const fixedPages = ['/', '/routes/', '/for-sale/']
const urls = [...fixedPages.map((pathname) => ({ url: `${siteUrl}${pathname}`, lastmod })), ...routeUrls]
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(({ url, lastmod: modified }) => `  <url><loc>${xmlEscape(url)}</loc><lastmod>${modified}</lastmod></url>`).join('\n')}\n</urlset>\n`
await writeFile(path.join(outputRoot, 'sitemap.xml'), sitemap)
await writeFile(path.join(outputRoot, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /data/\nAllow: /data/routes.json\nAllow: /data/trips.json\nSitemap: ${siteUrl}/sitemap.xml\n`)
console.log(`Generated ${routeUrls.length} route pages and a sitemap with ${urls.length} URLs.`)
