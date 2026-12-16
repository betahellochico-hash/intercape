export function GET(request) {
  const origin = new URL(request.url).origin
  const robots = `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`

  return new Response(robots, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  })
}
