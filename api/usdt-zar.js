import { getUsdtZarQuote } from '../server/usdtZar.js'

export async function GET() {
  try {
    const quote = await getUsdtZarQuote(process.env.COINGECKO_DEMO_API_KEY)
    return Response.json(quote, {
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600' },
    })
  } catch {
    return Response.json({ error: 'Live exchange rate unavailable' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}
