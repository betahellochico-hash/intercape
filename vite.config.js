import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { getUsdtZarQuote } from './server/usdtZar.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const coingeckoApiKey = env.COINGECKO_DEMO_API_KEY || process.env.COINGECKO_DEMO_API_KEY

  return {
    plugins: [
      react(),
      {
        name: 'usdt-zar-development-endpoint',
        configureServer(server) {
          server.middlewares.use('/api/usdt-zar', async (request, response, next) => {
            if (request.method !== 'GET') return next()
            try {
              const quote = await getUsdtZarQuote(coingeckoApiKey)
              response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600')
              response.setHeader('Content-Type', 'application/json')
              response.end(JSON.stringify(quote))
            } catch {
              response.statusCode = 503
              response.setHeader('Cache-Control', 'no-store')
              response.setHeader('Content-Type', 'application/json')
              response.end(JSON.stringify({ error: 'Live exchange rate unavailable' }))
            }
          })
        },
      },
    ],
  }
})
