const POSTHOG_KEY = 'phc_wPJZScALrxh7jAVcH798oduJCRHpa3sTWuLXxfT9NnfW'
const POSTHOG_HOST = 'https://us.i.posthog.com'
const VISITOR_STORAGE_KEY = 'intercape_analytics_distinct_id'

function getVisitorId() {
  try {
    const saved = window.localStorage.getItem(VISITOR_STORAGE_KEY)
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved
    const created = window.crypto?.randomUUID?.()
    if (created) {
      window.localStorage.setItem(VISITOR_STORAGE_KEY, created)
      return created
    }
  } catch {
    // Keep tracking available in private browsing with a short-lived ID.
  }
  return `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function capturePageVisit() {
  if (!POSTHOG_KEY) return
  const payload = {
    api_key: POSTHOG_KEY,
    event: 'page_view',
    distinct_id: getVisitorId(),
    properties: {
      site: 'intercape',
      page_path: window.location.pathname,
      $process_person_profile: false,
      $geoip_disable: true,
    },
  }
  const body = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  if (navigator.sendBeacon(`${POSTHOG_HOST}/i/v0/e/`, body)) return
  fetch(`${POSTHOG_HOST}/i/v0/e/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {})
}

capturePageVisit()
