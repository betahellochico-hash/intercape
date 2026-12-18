const COINGECKO_PRICE_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=zar&include_last_updated_at=true'

export async function getUsdtZarQuote(apiKey) {
  if (!apiKey) throw new Error('CoinGecko API key is not configured')

  const response = await fetch(COINGECKO_PRICE_URL, {
    headers: { 'x-cg-demo-api-key': apiKey },
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error(`CoinGecko returned ${response.status}`)

  const data = await response.json()
  const rateZarPerUsdt = Number(data?.tether?.zar)
  const sourceUpdatedAt = Number(data?.tether?.last_updated_at)
  if (!Number.isFinite(rateZarPerUsdt) || rateZarPerUsdt <= 0) {
    throw new Error('CoinGecko returned no valid USDT/ZAR rate')
  }

  return {
    rateZarPerUsdt,
    sourceUpdatedAt: Number.isFinite(sourceUpdatedAt) ? sourceUpdatedAt : null,
    fetchedAt: Date.now(),
  }
}
