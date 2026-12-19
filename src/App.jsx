import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Copy,
  BusFront,
  Eye,
  Gem,
  Headset,
  LoaderCircle,
  Menu,
  MessageCircle,
  Minus,
  Plus,
  Phone,
  Route,
  CalendarDays,
  Smile,
  Ticket,
  Trash2,
  UserRound,
  X,
  ArrowUpDown,
  ArrowRight,
  RotateCcw,
} from 'lucide-react'
import QRCode from 'qrcode'
import { useRouteStore } from './data/routeStore'
import { getRouteOptions, searchCities } from './data/intercape-data/src/dataStore'
import { fleetEntertainment, fleetModels, fleetSafetyIntro, fleetSafetyMeasures, saleItems } from './data/fleet'
import TripCard from './components/TripCard'
import { money, resultDate } from './utils/formatters'
import './App.css'

const WHATSAPP_NUMBER = '19139903930'
const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hello, I need assistance with my journey.')}`
const USDT_SOLANA_RECEIVING_ADDRESS = 'bARRK7ZUfSrkoKP593Sq2Sp9e2NQfmVVREyLsirS89R'
const WHATSAPP_HANDOFF_EVENT = 'intercape:whatsapp-handoff'
const BOOKING_BASKET_KEY = 'blubus.booking.basket'
const PASSENGER_DETAILS_KEY = 'blubus.booking.passenger-details'
const BOOKING_SCREEN_KEY = 'blubus.booking.screen'
const PAYMENT_STEP_KEY = 'blubus.booking.payment-step'
const PAYMENT_REFERENCE_KEY = 'blubus.booking.payment-reference'
const PAYMENT_SUBMITTED_KEY = 'blubus.booking.payment-submitted'
const PAYMENT_ORDER_REFERENCE_KEY = 'blubus.booking.payment-order-reference'
const USDT_SOLANA_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
const COINGECKO_DEMO_API_KEY = 'CG-dVX4224DH3JcNihzps5n3fEr'
const COINGECKO_USDT_ZAR_URL = `https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=zar&include_last_updated_at=true&x_cg_demo_api_key=${COINGECKO_DEMO_API_KEY}`
const USDT_QUOTE_STORAGE_KEY = 'blubus.payment.usdt-zar-quote'
const safeSessionRead = (key, fallback) => {
  try {
    if (typeof window === 'undefined') return fallback
    const value = window.sessionStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}
const safeSessionWrite = (key, value) => {
  try { if (typeof window !== 'undefined') window.sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* Continue the current booking if storage is unavailable. */ }
}
const safeSessionRemove = (key) => {
  try { if (typeof window !== 'undefined') window.sessionStorage.removeItem(key) } catch { /* Ignore unavailable session storage. */ }
}
const isSolanaSignature = (value) => /^[1-9A-HJ-NP-Za-km-z]{87,88}$/.test(value.trim())
const formatPaymentRand = (value) => `R ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`
function startWhatsAppHandoff(event, payload) {
  event?.preventDefault?.()
  const reference = `WEB-${Date.now().toString(36).toUpperCase()}`
  const message = `${decodeURIComponent(payload.message)}\n*Website reference:* ${reference}`
  window.dispatchEvent(new CustomEvent(WHATSAPP_HANDOFF_EVENT, {
    detail: {
      ...payload,
      reference,
      message: encodeURIComponent(message),
      details: [...payload.details, ['Website reference', reference]],
    },
  }))
}
const USDT_QUOTE_CACHE_MS = 20 * 60 * 1000
let usdtQuoteCache = null
let usdtQuoteRequest = null

function requestUsdtZarQuote() {
  if (!usdtQuoteCache) {
    try {
      const savedQuote = JSON.parse(window.localStorage.getItem(USDT_QUOTE_STORAGE_KEY) || 'null')
      if (savedQuote && Number.isFinite(Number(savedQuote.rateZarPerUsdt)) && Number.isFinite(Number(savedQuote.fetchedAt))) {
        usdtQuoteCache = { rateZarPerUsdt: Number(savedQuote.rateZarPerUsdt), fetchedAt: Number(savedQuote.fetchedAt) }
      }
    } catch { /* Continue with a live request if browser storage is unavailable. */ }
  }
  if (usdtQuoteCache && Date.now() - usdtQuoteCache.fetchedAt < USDT_QUOTE_CACHE_MS) {
    return Promise.resolve(usdtQuoteCache)
  }
  if (usdtQuoteRequest) return usdtQuoteRequest

  usdtQuoteRequest = fetch(COINGECKO_USDT_ZAR_URL, { headers: { Accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error('Live exchange rate unavailable')
      return response.json()
    })
    .then((data) => {
      const rate = Number(data?.tether?.zar)
      if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid exchange rate')
      usdtQuoteCache = { rateZarPerUsdt: rate, fetchedAt: Date.now() }
      try { window.localStorage.setItem(USDT_QUOTE_STORAGE_KEY, JSON.stringify(usdtQuoteCache)) } catch { /* Keep the in-memory quote for this page. */ }
      return usdtQuoteCache
    })
    .finally(() => { usdtQuoteRequest = null })
  return usdtQuoteRequest
}

const usdtAmountForZar = (zarAmount, rateZarPerUsdt) =>
  (Math.round((zarAmount / rateZarPerUsdt) * 100) / 100).toFixed(2)

function createPaymentOrderReference() {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  const bytes = new Uint8Array(32)
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes)
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256) })
  let number = BigInt(`0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`)
  let encoded = ''
  while (number > 0n) {
    const remainder = Number(number % 58n)
    encoded = alphabet[remainder] + encoded
    number /= 58n
  }
  for (const byte of bytes) {
    if (byte !== 0) break
    encoded = `1${encoded}`
  }
  return encoded || '1'
}

function useUsdtZarQuote() {
  const [quote, setQuote] = useState({ status: 'loading', rateZarPerUsdt: null })

  useEffect(() => {
    let active = true
    setQuote({ status: 'loading', rateZarPerUsdt: null })
    requestUsdtZarQuote()
      .then((rate) => { if (active) setQuote({ ...rate, status: 'ready' }) })
      .catch(() => { if (active) setQuote({ status: 'unavailable', rateZarPerUsdt: null }) })
    return () => { active = false }
  }, [])

  return quote
}

function UsdtAmountQuote({ zarAmount, quote }) {
  if (quote.status === 'ready') {
    return <p className="usdt-conversion" aria-live="polite">≈ {usdtAmountForZar(zarAmount, quote.rateZarPerUsdt)} USDT</p>
  }

  if (quote.status === 'loading') {
    return <span className="usdt-conversion-shimmer" role="status" aria-label="Loading USDT conversion" />
  }

  return null
}

function WalletQr({ size = 220, value = USDT_SOLANA_RECEIVING_ADDRESS, alt = 'USDT on Solana payment QR code' }) {
  const [source, setSource] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setFailed(false)
    if (!value) { setSource(''); return undefined }
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#14213d', light: '#ffffff' },
    }).then((dataUrl) => {
      if (active) setSource(dataUrl)
    }).catch(() => {
      if (active) { setSource(''); setFailed(true) }
    })
    return () => { active = false }
  }, [size, attempt, value])

  return !value
    ? <span className="wallet-qr-placeholder" style={{ width: size, height: size }} role="status">Preparing payment request…</span>
    : source
    ? <img src={source} alt={alt} width={size} height={size} />
    : failed
      ? <span className="wallet-qr-placeholder wallet-qr-error" style={{ width: size, height: size }} role="alert">QR could not be prepared.<button type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button><small>You can still copy the wallet address.</small></span>
      : <span className="wallet-qr-placeholder" style={{ width: size, height: size }} role="status">Preparing payment QR…</span>
}

function WhatsAppHandoffDialog({ handoff, onCancel, onContinue }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return <div className="whatsapp-handoff-backdrop">
    <section className="whatsapp-handoff-dialog" role="dialog" aria-modal="true" aria-labelledby="whatsapp-handoff-title">
      <span className="whatsapp-handoff-brand">INTERCAPE · WEBSITE RECEIPT</span>
      <h2 id="whatsapp-handoff-title">{handoff.title}</h2>
      <div className="whatsapp-handoff-receipt">
        {handoff.details.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      <div className="whatsapp-handoff-status" role="status"><LoaderCircle size={19} /><span>Connecting you to the next available urgent sales support on WhatsApp…</span></div>
      <p>Your receipt details are prepared. WhatsApp will open with the message ready; tap Send there.</p>
      <div className="whatsapp-handoff-actions">
        <button type="button" onClick={onCancel}>Stay on this page</button>
        <button type="button" onClick={onContinue}>Open WhatsApp now</button>
      </div>
    </section>
  </div>
}
const shortDate = (value) => {
  const [yearValue, month, day] = value.split('-').map(Number)
  const year = month < 3 ? yearValue - 1 : yearValue
  const weekday = (year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4][month - 1] + day) % 7
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]}, ${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1]}`
}
const dateParts = (value) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}
const dateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const today = dateString(new Date())
const readJourneyDraft = () => {
  try {
    const match = document.cookie.match(/(?:^|; )intercape-journey-draft=([^;]*)/)
    return match ? JSON.parse(decodeURIComponent(match[1])) : {}
  } catch {
    return {}
  }
}
const saveJourneyDraft = (draft) => {
  try {
    document.cookie = `intercape-journey-draft=${encodeURIComponent(JSON.stringify(draft))}; max-age=2592000; path=/; SameSite=Lax`
  } catch { /* Cookie storage may be disabled by the browser. */ }
}
const shiftDate = (value, days) => {
  const date = dateParts(value)
  date.setDate(date.getDate() + days)
  return dateString(date)
}
const weekDates = (value) => {
  const monday = dateParts(value)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => shiftDate(dateString(monday), index))
}
function Logo() {
  return (
    <img className="intercape-logo" src="/assets/intercape-logo.png" alt="Intercape" />
  )
}

function Header({ onMenu, onBook, onProfile, onLoyalty, onServices, onContact, onFleetMenu, onSelectFleet, fleetMenuOpen, screen }) {
  return (
    <header className="header">
      <Logo />
      <nav className="desktop-nav" aria-label="Main navigation">
        <button className="nav-book" type="button" onClick={onBook}>Book Now</button>
        <button className={screen === 'loyalty' ? 'nav-active' : ''} type="button" onClick={onLoyalty}>Loyalty Programme</button>
        <button className={screen === 'services' ? 'nav-active' : ''} type="button" onClick={onServices}>Services</button>
        <div
          className="fleet-nav-item"
          onMouseEnter={() => onFleetMenu(true)}
          onMouseLeave={() => onFleetMenu(false)}
          onFocus={() => onFleetMenu(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) onFleetMenu(false)
          }}
        >
          <button
            className={screen === 'fleet' ? 'nav-active' : ''}
            type="button"
            aria-expanded={fleetMenuOpen}
            aria-haspopup="true"
            onClick={() => onFleetMenu(true)}
          >
            Our Fleet <ChevronDown size={13} />
          </button>
          {fleetMenuOpen && (
            <nav className="fleet-dropdown" aria-label="Choose a coach service">
              {[...fleetModels.map(({ id, name }) => ({ id, name })), { id: 'for-sale', name: 'For Sale' }].map((fleet) => (
                fleet.id === 'for-sale'
                  ? <a href="/for-sale/" key={fleet.id}>{fleet.name}</a>
                  : <button type="button" key={fleet.id} onClick={() => onSelectFleet(fleet.id)}>{fleet.name}</button>
              ))}
            </nav>
          )}
        </div>
        <button className={screen === 'contact' ? 'nav-active' : ''} type="button" onClick={onContact}>Contact Us</button>
        <a className="phone-link" href="tel:+19139903930"><Phone size={13} /> +1 913 990 3930</a>
      </nav>
      <div className="header-actions">
        <button className="menu-button" aria-label="Open menu" onClick={onMenu}>
          <Menu size={28} strokeWidth={2.2} />
        </button>
        <button className="profile-button" aria-label="Profile" onClick={onProfile}>
          <CircleUserRound size={31} strokeWidth={2.1} />
        </button>
      </div>
    </header>
  )
}

function normaliseCity(value) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase()
}

function matchingCity(cities, value) {
  const query = normaliseCity(value)
  return cities.find((city) => [city.name, ...city.aliases].some((name) => normaliseCity(name) === query))
}

function typedPlace(value) {
  const name = value.trim().replace(/\s+/g, ' ')
  return name ? { id: `custom:${encodeURIComponent(name)}`, name, aliases: [], hasTrips: true } : null
}

function SearchPanel({ onSearch, cities }) {
  const [journeyDraft] = useState(readJourneyDraft)
  const [from, setFrom] = useState(journeyDraft.from || '')
  const [to, setTo] = useState(journeyDraft.to || '')
  const [destinations, setDestinations] = useState([])
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(journeyDraft.date || '') ? journeyDraft.date : today)
  const [routeError, setRouteError] = useState('')
  const [diagnostic, setDiagnostic] = useState('')
  const [showDiagnostic, setShowDiagnostic] = useState(false)
  const [openCityDropdown, setOpenCityDropdown] = useState(null)

  useEffect(() => saveJourneyDraft({ from, to, date }), [from, to, date])

  useEffect(() => {
    let current = true
    const updateDestinations = async () => {
      const originMatches = await searchCities(from, { includeUnavailable: true })
      const origin = matchingCity(originMatches, from) || typedPlace(from)
      const available = origin ? await getRouteOptions(origin.id) : []
      if (!current) return
      setDestinations(available)
    }
    updateDestinations().catch((error) => {
      console.error('Unable to search route destinations.', error)
      if (current) {
        setDestinations([])
        setDiagnostic(error instanceof Error ? error.message : String(error))
      }
    })
    return () => { current = false }
  }, [from])

  const submit = async (event) => {
    event.preventDefault()
    try {
      const [originMatches, destinationMatches] = await Promise.all([
        searchCities(from, { includeUnavailable: true }),
        searchCities(to, { includeUnavailable: true }),
      ])
      const origin = matchingCity(originMatches, from) || typedPlace(from)
      const destination = matchingCity(destinationMatches, to) || typedPlace(to)
      const routeOptions = origin ? await getRouteOptions(origin.id) : []
      const selectedRoute = routeOptions.find((city) => city.id === destination?.id)
      if (!origin || !destination) {
        setRouteError('Choose a departure and destination from the dropdown lists.')
        return
      }
      setRouteError('')
      onSearch({
        tripType: 'One Way', passengers: 1, from: origin.id, to: destination.id, date,
        hasTimetable: selectedRoute?.serviceStatus === 'available',
        routeLines: selectedRoute?.routeLines || [],
      })
    } catch (error) {
      console.error('Unable to search cities for this route.', error)
      setRouteError('Route choices could not be loaded. Please try again.')
      setDiagnostic(error instanceof Error ? error.message : String(error))
    }
  }

  const reset = () => {
    setFrom('')
    setTo('')
    setDate(today)
    setRouteError('')
    setDiagnostic('')
    setOpenCityDropdown(null)
  }

  const switchRoute = () => {
    setFrom(to)
    setTo(from)
    setRouteError('')
    setDiagnostic('')
    setOpenCityDropdown(null)
  }

  return (
    <form className="search-panel" id="route-search" onSubmit={submit}>
      <div className="search-fields">
        <div className={`route-field-group${openCityDropdown === 'from' ? ' dropdown-open' : ''}`}>
          <label htmlFor="departure-city">Travelling from?</label>
          <button className="field-action start-over" type="button" onClick={reset}>Start Over <RotateCcw size={17} /></button>
          <CityDropdown id="departure-city" value={from} cities={cities} open={openCityDropdown === 'from'}
            placeholder="Search city or place" icon={<BusFieldIcon />} onOpen={() => setOpenCityDropdown('from')}
            onToggle={() => setOpenCityDropdown((current) => current === 'from' ? null : 'from')}
            onClose={() => setOpenCityDropdown(null)}
            onChange={(value) => {
              setFrom(value)
              setTo('')
              setRouteError('')
              setDiagnostic('')
          }} onSelect={(city) => { setFrom(city.name); setOpenCityDropdown(null) }}
            getStatus={() => ''} />
        </div>

        <div className={`route-field-group${openCityDropdown === 'to' ? ' dropdown-open' : ''}`}>
          <label htmlFor="arrival-city">Going to?</label>
          <button className="field-action switch-route" type="button" onClick={switchRoute}>Switch <ArrowUpDown size={18} /></button>
          <CityDropdown id="arrival-city" value={to} cities={destinations} open={openCityDropdown === 'to'}
            placeholder="Search destination" icon={<BusFieldIcon reverse />} onOpen={() => setOpenCityDropdown('to')}
            onToggle={() => setOpenCityDropdown((current) => current === 'to' ? null : 'to')}
            onClose={() => setOpenCityDropdown(null)}
            onChange={(value) => {
              setTo(value)
              setRouteError('')
              setDiagnostic('')
          }} onSelect={(city) => { setTo(city.name); setOpenCityDropdown(null) }}
            getStatus={() => ''} />
        </div>

        <div className="route-field-group date-group">
          <label htmlFor="departure-date">When are you traveling?</label>
          <div className="route-select">
            <CalendarDays size={17} />
            <input id="departure-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          </div>
        </div>
      </div>
      {routeError && <p className="route-error" role="alert">{routeError}</p>}
      {diagnostic && <button className="route-debug-link" type="button" onClick={() => setShowDiagnostic(true)} aria-haspopup="dialog">
        View technical details
      </button>}
      <button className="search-button" type="submit">Search Trips</button>
      {showDiagnostic && <RouteDiagnosticDialog details={diagnostic} onClose={() => setShowDiagnostic(false)} />}
    </form>
  )
}

function CityDropdown({ id, value, cities, open, placeholder, icon, onOpen, onToggle, onClose, onChange, onSelect, getStatus }) {
  const [showAll, setShowAll] = useState(false)
  const query = normaliseCity(value)
  const matches = cities.filter((city) => [city.name, ...(city.aliases || [])]
    .some((name) => normaliseCity(name).includes(query)))
  const visibleCities = !query && !showAll ? matches.slice(0, 8) : matches
  const [activeIndex, setActiveIndex] = useState(-1)

  const choose = (city) => {
    onSelect(city)
    setShowAll(false)
  }

  return (
    <div className="city-dropdown" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) onClose()
    }}>
      <div className="route-select">
        {icon}
        <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open}
          aria-controls={`${id}-listbox`} aria-haspopup="listbox"
          aria-activedescendant={open && activeIndex >= 0 && visibleCities[activeIndex] ? `${id}-option-${visibleCities[activeIndex].id}` : undefined}
          value={value} autoComplete="off"
          onFocus={onOpen} onChange={(event) => { setActiveIndex(0); setShowAll(false); onOpen(); onChange(event.target.value) }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { onClose(); return }
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              if (!open) { onOpen(); setActiveIndex(0) }
              else setActiveIndex((index) => Math.min(index + 1, visibleCities.length - 1))
            }
            if (event.key === 'ArrowUp' && open) {
              event.preventDefault()
              setActiveIndex((index) => Math.max(index - 1, 0))
            }
            if (event.key === 'Enter' && open && visibleCities[activeIndex]) {
              event.preventDefault()
              choose(visibleCities[activeIndex])
            }
          }}
          placeholder={placeholder} required />
        <button className="city-dropdown-toggle" type="button" onMouseDown={(event) => event.preventDefault()}
          onClick={onToggle} aria-label={`${open ? 'Close' : 'Open'} ${placeholder} list`} aria-expanded={open}>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {open && <div className="city-dropdown-menu">
        {!query && <div className="city-dropdown-heading">{showAll ? 'All places' : 'Popular places'}</div>}
        <div role="listbox" id={`${id}-listbox`} aria-label={placeholder}>
        {visibleCities.length ? visibleCities.map((city, index) => (
          <button type="button" role="option" id={`${id}-option-${city.id}`} aria-selected={normaliseCity(city.name) === query}
            key={city.id} onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(city)}>
            <span>{city.name}</span>
            {getStatus && <small className={`city-option-status${city.serviceStatus && city.serviceStatus !== 'available' ? ' unavailable' : ''}`}>
              {getStatus(city)}
            </small>}
          </button>
        )) : <p className="city-dropdown-empty">{cities.length ? 'No matching places. Try a shorter search.' : 'Choose a departure city first.'}</p>}
        </div>
        {!query && !showAll && matches.length > visibleCities.length && <button className="city-dropdown-more" type="button"
          onMouseDown={(event) => event.preventDefault()} onClick={() => { setShowAll(true); setActiveIndex(0) }}>
          See all {matches.length} places
        </button>}
      </div>}
    </div>
  )
}

function RouteDiagnosticDialog({ details, onClose }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="route-diagnostic-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="route-diagnostic-dialog" role="dialog" aria-modal="true" aria-labelledby="route-diagnostic-title">
        <button type="button" className="route-diagnostic-close" onClick={onClose} aria-label="Close technical details"><X size={20} /></button>
        <h2 id="route-diagnostic-title">Search could not load</h2>
        <p>Technical details to help identify the problem:</p>
        <pre>{details}</pre>
      </section>
    </div>
  )
}

function BusFieldIcon({ reverse = false }) {
  return <span className={reverse ? 'bus-field-icon reverse' : 'bus-field-icon'}><BusFront size={17} /></span>
}

const partnerLogos = [
  { name: 'SPAR', image: '/assets/spar-logo.png' },
  { name: 'Choppies', className: 'choppies-partner' },
  { name: 'Ticketpro', image: '/assets/ticketpro-logo.png' },
  { name: 'Computicket', className: 'computicket-partner' },
]

function PartnerFooter() {
  return (
    <footer className="partner-footer">
      <div className="partner-footer-inner">
        <div className="partner-heading">
          <h2>BOOK AT</h2>
          <p>our partners</p>
        </div>
        <div className="partner-carousel">
          <span className="partner-arrow" aria-hidden="true"><ChevronLeft size={23} /></span>
          <div className="partner-marquee" role="region" aria-label="Our booking partners" tabIndex={0}>
            <div className="partner-track">
              {[false, true].map((isClone) => (
                <div className="partner-group" key={isClone ? 'clone' : 'partners'} aria-hidden={isClone || undefined}>
                  {partnerLogos.map((partner) => (
                    <div className={`partner-logo ${partner.className || ''}`} key={partner.name}>
                      {partner.image
                        ? <img src={partner.image} alt={partner.name} />
                        : partner.name === 'Choppies'
                          ? <span className="choppies-wordmark"><strong>CHOPPIES</strong><small>Great value for your money!</small></span>
                          : <span className="computicket-wordmark"><b aria-hidden="true">Â©</b><strong>COMPUTICKET</strong></span>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <span className="partner-arrow" aria-hidden="true"><ChevronRight size={23} /></span>
        </div>
        <div className="partner-support">
          <span>Need help with a booking?</span>
          <WhatsAppWidget />
        </div>
      </div>
      <div className="partner-fleet" aria-hidden="true">
        <img src="/assets/intercape-fleet.png" alt="" loading="lazy" />
      </div>
    </footer>
  )
}

function SaleItemCard({ item, expanded = false, onBuy, actionLabel = 'View details' }) {
  const [imageIndex, setImageIndex] = useState(0)
  const [imageLoading, setImageLoading] = useState(true)
  const [imageFailed, setImageFailed] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const images = item.images || []
  const changeImage = (direction) => {
    setImageIndex((current) => (current + direction + images.length) % images.length)
    setImageLoading(true)
    setImageFailed(false)
  }
  useEffect(() => {
    if (!showPreview) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setShowPreview(false)
      if (event.key === 'ArrowRight') changeImage(1)
      if (event.key === 'ArrowLeft') changeImage(-1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showPreview])
  const imageLabel = `${item.name}, photo ${imageIndex + 1} of ${images.length}`

  return (
    <article className={expanded ? 'fleet-sale-card' : 'home-sale-card'}>
      <div className={expanded ? 'fleet-sale-image' : 'home-sale-image'}>
        {images.length > 0 ? (
          <>
            {!imageFailed && <button type="button" className="sale-image-open" onClick={() => setShowPreview(true)} aria-label={`Open ${imageLabel} in image preview`}><img key={images[imageIndex]} src={images[imageIndex]} alt={imageLabel} loading="lazy" onLoad={() => setImageLoading(false)} onError={() => { setImageLoading(false); setImageFailed(true) }} /></button>}
            {imageLoading && !imageFailed && <span className="sale-image-loading" role="status" aria-label="Loading image"><span /></span>}
            {imageFailed && <span className="sale-image-failed" role="status">Image unavailable</span>}
          </>
        ) : (
          <>
            <BusFront size={expanded ? 54 : 38} strokeWidth={1.5} />
            <span>Image coming soon</span>
          </>
        )}
        {images.length > 1 && (
          <>
            <button type="button" className="sale-gallery-arrow previous" aria-label={`Previous ${item.name} photo`} onClick={() => changeImage(-1)}>
              <ChevronLeft size={22} />
            </button>
            <button type="button" className="sale-gallery-arrow next" aria-label={`Next ${item.name} photo`} onClick={() => changeImage(1)}>
              <ChevronRight size={22} />
            </button>
            <span className="sale-gallery-count">{imageIndex + 1} / {images.length}</span>
          </>
        )}
      </div>
      <div className={expanded ? 'fleet-sale-details' : 'home-sale-details'}>
        {expanded ? <h2>{item.name}</h2> : <h3>{item.name}</h3>}
        <strong>{item.price}</strong>
        <p>{item.availability}</p>
        <button className="sale-buy-button" type="button" onClick={() => onBuy?.(item)}>{actionLabel} <ChevronRight size={17} /></button>
      </div>
      {showPreview && <div className="sale-image-preview-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPreview(false) }}>
        <section className="sale-image-preview-dialog" role="dialog" aria-modal="true" aria-label={`${item.name} image preview`}>
          <button type="button" className="sale-image-preview-close" aria-label="Close image preview" onClick={() => setShowPreview(false)}><X size={22} /></button>
          <button type="button" className="sale-gallery-arrow previous" aria-label={`Previous ${item.name} photo`} onClick={() => changeImage(-1)}><ChevronLeft size={24} /></button>
          {imageLoading && !imageFailed && <span className="sale-image-loading" role="status" aria-label="Loading image"><span /></span>}
          {!imageFailed && <img key={`preview-${images[imageIndex]}`} src={images[imageIndex]} alt={imageLabel} onLoad={() => setImageLoading(false)} onError={() => { setImageLoading(false); setImageFailed(true) }} />}
          {imageFailed && <span className="sale-image-failed" role="status">Image unavailable</span>}
          <button type="button" className="sale-gallery-arrow next" aria-label={`Next ${item.name} photo`} onClick={() => changeImage(1)}><ChevronRight size={24} /></button>
          <span className="sale-gallery-count">{imageIndex + 1} / {images.length}</span>
        </section>
      </div>}
    </article>
  )
}

function SaleCheckout({ item, onClose }) {
  const checkoutDialogRef = useRef(null)
  const [step, setStep] = useState('details')
  const usdtQuote = useUsdtZarQuote()
  const [fulfilment, setFulfilment] = useState('delivery')
  const [deposit, setDeposit] = useState(false)
  const [buyer, setBuyer] = useState(null)
  const [signature, setSignature] = useState('')
  const [signatureError, setSignatureError] = useState('')
  const [signatureRejected, setSignatureRejected] = useState(false)
  const [copied, setCopied] = useState(false)
  const productPrice = Number(String(item.price).replace(/[^0-9]/g, ''))
  const isCoach = item.name === '2019 Volvo B11R / Marcopolo 1350 New G7'
  const depositAllowed = isCoach && fulfilment === 'viewing'
  const amountDue = deposit && depositAllowed ? Math.ceil(productPrice / 2) : productPrice
  const isKnownDate = Number.isFinite(productPrice) && productPrice > 0

  useEffect(() => {
    if (step === 'details' || !checkoutDialogRef.current) return
    checkoutDialogRef.current.scrollTo({ top: 0, behavior: 'auto' })
  }, [step])

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const copyWallet = async () => {
    try {
      await navigator.clipboard.writeText(USDT_SOLANA_RECEIVING_ADDRESS)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const continueToPayment = (event) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    setBuyer(values)
    setStep('payment')
  }

  const continueToReceipt = () => {
    setSignatureError('')
    setStep('receipt')
  }

  const sendWhatsAppInquiry = (form, event) => {
    if (!form.reportValidity()) return
    const values = Object.fromEntries(new FormData(form).entries())
    setBuyer(values)
    const productDetails = item.name === 'Venter Bushbaby' ? ' (2.3m x 1.4m x 1m)' : ''
    const fulfilmentDetails = fulfilment === 'delivery'
      ? `Delivery requested\n- Address: ${values.address}\n- Location: ${values.city}, ${values.province}`
      : `Viewing requested\n- Preferred date: ${values.viewingDate}\n- Location: ${values.city}, ${values.province}`
    const message = [
      '*INTERCAPE FLEET · WEBSITE ENQUIRY RECEIPT*',
      '━━━━━━━━━━━━━━━━━━',
      `*Product:* ${item.name}${productDetails}`,
      `*Listed price:* ${item.price}`,
      `*Availability:* ${item.availability}`,
      '',
      '*CUSTOMER DETAILS*',
      `- Name: ${values.name}`,
      `- WhatsApp: ${values.phone}`,
      `- Alternate contact: ${values.urgentPhone}`,
      `- Email: ${values.email}`,
      '',
      '*REQUEST*',
      ...fulfilmentDetails.split('\n'),
      '',
      '_Please share more information and confirm the next steps._',
      '━━━━━━━━━━━━━━━━━━',
    ].join('\n')
    startWhatsAppHandoff(event, {
      title: 'Fleet sales enquiry',
      details: [['Product', item.name], ['Listed price', item.price], ['Availability', item.availability], ['Request', fulfilment === 'delivery' ? 'Delivery information' : 'Viewing arrangement'], ['Customer', values.name], ['WhatsApp', values.phone]],
      message: encodeURIComponent(message),
    })
  }

  const submitReference = (event) => {
    event.preventDefault()
    if (!isSolanaSignature(signature)) {
      setSignatureError('That signature could not be accepted. Copy it directly from your wallet and try again.')
      setSignatureRejected(true)
      return
    }
    setSignatureError('')
    setStep('complete')
  }

  const paymentWhatsAppMessage = encodeURIComponent([
    '*INTERCAPE FLEET · PAYMENT RECEIPT*',
    '━━━━━━━━━━━━━━━━━━',
    `*Product:* ${item.name}`,
    `*Amount paid:* ${money(amountDue)} ZAR`,
    `*Approximate USDT:* ${usdtQuote.status === 'ready' ? `~${usdtAmountForZar(amountDue, usdtQuote.rateZarPerUsdt)} USDT` : 'Rate unavailable; please confirm amount with sales'}`,
    `*Payment method:* USDT on Solana`,
    `*Transaction signature:* ${signature}`,
    '',
    '*CUSTOMER*',
    `- Name: ${buyer?.name || ''}`,
    `- WhatsApp: ${buyer?.phone || ''}`,
    `- Alternate contact: ${buyer?.urgentPhone || ''}`,
    `- Email: ${buyer?.email || ''}`,
    `- Fulfilment: ${fulfilment === 'delivery' ? 'Delivery' : 'Viewing'}`,
    `- Location: ${buyer?.city || ''}, ${buyer?.province || ''}`,
    ...(fulfilment === 'delivery' ? [`- Delivery address: ${buyer?.address || ''}`] : [`- Preferred viewing date: ${buyer?.viewingDate || ''}`]),
    '',
    '_Please verify this USDT payment on Solana and advise me on the next steps._',
    '━━━━━━━━━━━━━━━━━━',
  ].join('\n'))
  const signatureHelpMessage = encodeURIComponent([
    '*INTERCAPE PAYMENT HELP*',
    '━━━━━━━━━━━━━━━━━━',
    `*Product:* ${item.name}`,
    `*Amount:* ${money(amountDue)}`,
    `*Transaction signature entered:* ${signature || 'Unable to provide'}`,
    `*Customer:* ${buyer?.name || ''}`,
    `*WhatsApp:* ${buyer?.phone || ''}`,
    `*Location:* ${buyer?.city || ''}, ${buyer?.province || ''}`,
    '',
    '_I need help checking my USDT payment on Solana._',
    '━━━━━━━━━━━━━━━━━━',
  ].join('\n'))
  const usdtAmountHelpMessage = encodeURIComponent([
    '*INTERCAPE FLEET · PRICE CHECK RECEIPT*',
    '━━━━━━━━━━━━━━━━━━',
    `*Product:* ${item.name}`,
    `*Listed price:* ${money(amountDue)} ZAR`,
    '*Network:* Solana',
    '',
    '_Please confirm the exact USDT amount to send before I pay._',
    '━━━━━━━━━━━━━━━━━━',
  ].join('\n'))

  return <div className="sale-checkout-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section ref={checkoutDialogRef} className="sale-checkout-dialog" role="dialog" aria-modal="true" aria-labelledby="sale-checkout-title">
      <button className="sale-checkout-close" type="button" onClick={onClose} aria-label="Close purchase flow"><X size={20} /></button>
      <div className="sale-checkout-heading"><span>INTERCAPE FLEET · {step === 'details' ? 'PURCHASE DETAILS' : step === 'payment' ? 'SECURE PAYMENT' : step === 'receipt' ? 'PAYMENT RECEIPT' : step === 'complete' ? 'RECEIPT FORMAT CHECK' : 'PAYMENT REFERENCE'}</span><h2 id="sale-checkout-title">{step === 'complete' ? 'Thank you!' : item.name}</h2><p>{step === 'details' ? 'Add your contact and fulfilment details. Continue to payment or send an enquiry to our team.' : step === 'payment' ? 'Use these details to pay with USDT on Solana. Confirm the exact USDT amount with sales before sending.' : step === 'receipt' ? 'Enter the transaction signature from your wallet to continue.' : 'Your signature has the expected format. The transaction still needs team verification.'}</p></div>
      <div className="sale-progress" role="progressbar" aria-label="Purchase progress" aria-valuemin="1" aria-valuemax="4" aria-valuenow={step === 'details' ? 1 : step === 'payment' ? 2 : step === 'receipt' ? 3 : 4}>
        <div className="sale-progress-track"><span style={{ width: step === 'details' ? '25%' : step === 'payment' ? '50%' : step === 'receipt' ? '75%' : '100%' }} /></div>
        <div className="sale-progress-labels"><span className={step === 'details' ? 'active' : 'done'}>Your details</span><span className={step === 'payment' ? 'active' : step === 'receipt' || step === 'complete' ? 'done' : ''}>Payment</span><span className={step === 'receipt' ? 'active' : step === 'complete' ? 'done' : ''}>Receipt</span><span className={step === 'complete' ? 'done' : ''}>Verification</span></div>
      </div>

      {step === 'details' && <form className="sale-checkout-form" onSubmit={continueToPayment}>
        <div className="sale-product-summary"><img src={item.images?.[0]} alt="" /><div><strong>{item.price}</strong><span>{item.availability}</span></div></div>
        <div className="sale-form-grid">
          <label>Full name<input name="name" autoComplete="name" required /></label>
          <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
          <label>Mobile / WhatsApp number<input name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="+27 00 000 0000" required /></label>
          <label>Urgent contact number<input name="urgentPhone" type="tel" autoComplete="tel" inputMode="tel" required /></label>
        </div>
        <fieldset className="sale-choice-group"><legend>How would you like to receive the item?</legend>
          <label><input type="radio" name="fulfilment" value="delivery" checked={fulfilment === 'delivery'} onChange={() => { setFulfilment('delivery'); setDeposit(false) }} /> Arrange delivery</label>
          <label><input type="radio" name="fulfilment" value="viewing" checked={fulfilment === 'viewing'} onChange={() => setFulfilment('viewing')} /> View in person</label>
        </fieldset>
        <div className="sale-form-grid">
          <label>Town or city<input name="city" autoComplete="address-level2" required /></label>
          <label>Province<select name="province" defaultValue="" required><option value="" disabled>Select province</option>{['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'Northern Cape', 'North West', 'Western Cape'].map((province) => <option key={province}>{province}</option>)}</select></label>
          {fulfilment === 'delivery' ? <label className="sale-form-wide">Delivery address<input name="address" autoComplete="street-address" required placeholder="Street address, suburb and postal code" /></label>
            : <label>Preferred viewing date<input name="viewingDate" type="date" min={today} required /></label>}
        </div>
        {isCoach && fulfilment === 'viewing' && <fieldset className="sale-choice-group sale-payment-choice"><legend>Choose your payment amount</legend>
          <label><input type="radio" name="salePayment" value="full" checked={!deposit} onChange={() => setDeposit(false)} /><span><strong>Pay in full</strong><small>{money(productPrice)}</small></span></label>
          <label><input type="radio" name="salePayment" value="deposit" checked={deposit} onChange={() => setDeposit(true)} /><span><strong>50% viewing deposit</strong><small>{money(Math.ceil(productPrice / 2))} now · balance after viewing</small></span></label>
        </fieldset>}
        <label className="sale-compliance-check"><input type="checkbox" name="compliance" required /><span>I understand identity and proof-of-address checks, and any required ownership or sale documents, may be requested before the sale or delivery is completed.</span></label>
        <button className="sale-checkout-primary" type="submit" disabled={!isKnownDate}>Continue to payment · {money(amountDue)} <ChevronRight size={18} /></button>
        <button className="sale-checkout-whatsapp" type="button" onClick={(event) => sendWhatsAppInquiry(event.currentTarget.form, event)}><MessageCircle size={17} /> Send an enquiry on WhatsApp</button>
      </form>}

      {step === 'payment' && <div className="sale-payment-step">
        <button type="button" className="sale-checkout-back" onClick={() => setStep('details')}><ChevronLeft size={17} /> Edit purchase details</button>
        <div className="sale-wallet"><WalletQr size={200} /><div><small>USDT ON SOLANA RECEIVING WALLET</small><code>{USDT_SOLANA_RECEIVING_ADDRESS}</code><button type="button" onClick={copyWallet}><Copy size={15} /> {copied ? 'Copied ✓' : 'Copy address'}</button></div></div>
        <div className="sale-payment-summary"><span>{item.name}</span><strong>{money(amountDue)} <small>ZAR</small></strong><small>{deposit ? '50% viewing deposit · balance due after viewing' : 'Full payment'}</small></div>
        <UsdtAmountQuote zarAmount={amountDue} quote={usdtQuote} />
        {fulfilment === 'delivery' && <p className="sale-delivery-confirmation">Delivery requested to {buyer?.city}, {buyer?.province}. Final delivery timing and cost will be confirmed with you.</p>}
        <div className="sale-crypto-facts"><span>Cryptocurrency <strong>USDT</strong></span><span>Network <strong>Solana</strong></span></div>
        <p className="sale-crypto-warning">Send USDT only over the Solana network to this address. The USDT estimate is approximate; check the amount carefully before sending.</p>
        <a className="sale-checkout-whatsapp sale-usdt-help" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${usdtAmountHelpMessage}`} onClick={(event) => startWhatsAppHandoff(event, { title: 'USDT amount confirmation', details: [['Product', item.name], ['Listed price', `${money(amountDue)} ZAR`], ['Estimated USDT', usdtQuote.status === 'ready' ? `~${usdtAmountForZar(amountDue, usdtQuote.rateZarPerUsdt)} USDT` : 'Ask sales to confirm'], ['Network', 'Solana']], message: usdtAmountHelpMessage })}><MessageCircle size={17} /> Confirm USDT amount with sales</a>
        <div className="sale-payment-next-step"><span>After sending the payment</span><p>Return here and enter the transaction signature from your wallet. We’ll show the receipt step separately.</p></div>
        <button className="sale-checkout-primary" type="button" onClick={continueToReceipt}>I’ve sent payment <ChevronRight size={18} /></button>
      </div>}

      {step === 'receipt' && <div className="sale-payment-step sale-receipt-step">
        <button type="button" className="sale-checkout-back" onClick={() => setStep('payment')}><ChevronLeft size={17} /> Back to payment instructions</button>
        <div className="sale-payment-summary"><span>Receipt for {item.name}</span><strong>{money(amountDue)} <small>ZAR</small></strong><small>USDT on Solana · {deposit ? '50% viewing deposit' : 'Full payment'}</small></div>
        <UsdtAmountQuote zarAmount={amountDue} quote={usdtQuote} />
        <form className="sale-receipt-form" onSubmit={submitReference}>
          <label htmlFor="sale-receipt">Solana transaction signature</label>
          <p className="sale-receipt-instructions">Open your wallet’s transaction history, choose this payment, and copy its transaction signature. Paste it below exactly as shown.</p>
          <input id="sale-receipt" value={signature} onChange={(event) => { setSignature(event.target.value); setSignatureError('') }} autoComplete="off" spellCheck="false" placeholder="Paste transaction signature" required aria-invalid={Boolean(signatureError)} aria-describedby="sale-receipt-help" />
          <small id="sale-receipt-help">Copy the signature directly from your wallet. Our team will confirm your payment before completing the sale.</small>
          {signatureError && <span className="receipt-validation-error" role="alert">{signatureError}</span>}
          <button className="sale-checkout-primary" type="submit">Continue <ChevronRight size={18} /></button>
        </form>
      </div>}

      {step === 'complete' && <div className="sale-checkout-complete">
        <div className="success-checkmark"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" /><path d="m18 33 9 9 20-21" /></svg></div>
        <span className="success-eyebrow">SIGNATURE FORMAT ACCEPTED</span>
        <h3>Congratulations, {buyer?.name || 'your receipt is ready'}</h3>
        <p>We checked the signature format only; we have not verified the transaction on Solana. Send the receipt summary to our sales team so they can verify payment and contact you at <strong>{buyer?.phone}</strong>.</p>
        <div className="sale-receipt-card"><span><b>Product</b><i>{item.name}</i></span><span><b>Amount</b><i>{money(amountDue)}</i></span><span><b>Transaction</b><i>{signature}</i></span></div>
        <a className="sale-checkout-whatsapp" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${paymentWhatsAppMessage}`} onClick={(event) => startWhatsAppHandoff(event, { title: 'Payment verification receipt', details: [['Product', item.name], ['Paid', `${money(amountDue)} ZAR`], ['Payment', 'USDT on Solana'], ['Transaction signature', signature], ['Customer', buyer?.name || '']], message: paymentWhatsAppMessage })}><MessageCircle size={17} /> Send receipt to sales on WhatsApp</a>
        <p className="sale-demo-warning">Your purchase and ticket are not confirmed until our team verifies the payment.</p>
        <button className="sale-checkout-primary" type="button" onClick={onClose}>Done</button>
      </div>}
      {signatureRejected && <div className="sale-signature-rejected-backdrop" role="presentation">
        <section className="sale-signature-rejected" role="alertdialog" aria-modal="true" aria-labelledby="sale-signature-rejected-title" aria-describedby="sale-signature-rejected-copy">
          <div className="sale-rejection-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" /><path d="m22 22 20 20m0-20L22 42" /></svg></div>
          <span>PAYMENT REFERENCE NOT ACCEPTED</span>
          <h3 id="sale-signature-rejected-title">Check your transaction signature</h3>
          <p id="sale-signature-rejected-copy">We couldn’t use that signature. Copy it directly from your wallet and try again, or contact our team for help.</p>
          <button type="button" className="sale-checkout-primary" onClick={() => setSignatureRejected(false)}>Review signature</button>
          <a className="sale-checkout-whatsapp" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${signatureHelpMessage}`} onClick={(event) => startWhatsAppHandoff(event, { title: 'Payment reference support', details: [['Product', item.name], ['Listed amount', `${money(amountDue)} ZAR`], ['Reference entered', signature || 'Not provided']], message: signatureHelpMessage })}><MessageCircle size={17} /> Get help on WhatsApp</a>
        </section>
      </div>}
    </section>
  </div>
}

function SaleItemsPreview({ onViewItem }) {
  return (
    <section className="home-sale">
      <div className="home-sale-heading">
        <div>
          <span>INTERCAPE FLEET</span>
          <h2>Coaches &amp; trailers for sale</h2>
        </div>
        <a href="/for-sale/">Trailers for sale in South Africa</a>
      </div>
      <div className="home-sale-grid">
        {saleItems.map((item) => <SaleItemCard item={item} key={item.name} onBuy={onViewItem} />)}
      </div>
    </section>
  )
}

function Home({ onSearch, onSaleItem, cities }) {
  const [showAllPopularRoutes, setShowAllPopularRoutes] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  const popularRoutes = [
    ['Johannesburg to Cape Town bus', 'johannesburg', 'cape-town'],
    ['Cape Town to Johannesburg bus', 'cape-town', 'johannesburg'],
    ['Johannesburg to Durban bus', 'johannesburg', 'durban'],
    ['Durban to Johannesburg bus', 'durban', 'johannesburg'],
    ['Johannesburg to East London bus', 'johannesburg', 'east-london'],
    ['Johannesburg to Mthatha bus', 'johannesburg', 'mthatha'],
    ['Cape Town to Durban bus', 'cape-town', 'durban'],
    ['Johannesburg to Gqeberha bus', 'johannesburg', 'port-elizabeth'],
    ['Pretoria to Durban bus', 'pretoria', 'durban'],
    ['Cape Town to Mthatha bus', 'cape-town', 'mthatha'],
    ['Johannesburg to Bloemfontein bus', 'johannesburg', 'bloemfontein'],
    ['Johannesburg to Polokwane bus', 'johannesburg', 'polokwane'],
    ['Cape Town to George bus', 'cape-town', 'george'],
  ]

  const searchPopularRoute = (label, from, to) => {
    const [fromName, toName] = label.replace(/ bus$/i, '').split(' to ')
    saveJourneyDraft({ from: fromName, to: toName, date: today })
    onSearch({ tripType: 'One Way', passengers: 1, from, to, date: today, hasTimetable: true, routeLines: [] })
  }

  return (
    <main className="home-page">
      <section className="search-hero">
        <div className="search-hero-curve" />
        <h1>Search Intercape Bus Routes</h1>
        <SearchPanel onSearch={onSearch} cities={cities} />
        <p className="pricing-note">Intercape has a dynamic pricing model, so fares may change with demand and availability. Please refer to our <button type="button" onClick={() => setShowTerms(true)}>T&amp;Cs</button> for further information.</p>
      </section>
      <section className="popular-routes-section" aria-labelledby="popular-routes-title">
        <div className="popular-routes-inner">
          <div className="popular-routes-brand"><span className="results-eyebrow">PLAN YOUR JOURNEY</span><img src="/assets/intercape-logo.png" alt="Intercape" loading="lazy" /></div>
          <h2 id="popular-routes-title">Popular Intercape bus routes</h2>
          <p>Choose a route to search current timetable information and ticket prices.</p>
          <div className={`popular-route-links${showAllPopularRoutes ? ' is-expanded' : ''}`}>
            {popularRoutes.map(([label, from, to]) => {
              const [fromLabel, toLabel] = label.replace(/ bus$/i, '').split(' to ')
              return <button className="popular-route-card" type="button" key={`${from}-${to}`} onClick={() => searchPopularRoute(label, from, to)}>
                <span className="popular-route-icon"><BusFront size={19} /></span>
                <span className="popular-route-card-copy"><strong>{fromLabel}</strong><span><ArrowRight size={14} /> {toLabel}</span><small>View timetable &amp; fares</small></span>
                <ChevronRight className="popular-route-chevron" size={18} />
              </button>
            })}
          </div>
          <button className="popular-routes-toggle" type="button" aria-expanded={showAllPopularRoutes} onClick={() => setShowAllPopularRoutes((expanded) => !expanded)}>
            {showAllPopularRoutes ? 'Show fewer routes' : `View all ${popularRoutes.length} routes`}
            <ChevronRight size={16} />
          </button>
        </div>
      </section>
      <SaleItemsPreview onViewItem={onSaleItem} />
      {showTerms && <TermsDialog onClose={() => setShowTerms(false)} />}
    </main>
  )
}

function TermsDialog({ onClose }) {
  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    const previousOverflow = document.body.style.overflow
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  return (
    <div className="terms-dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="terms-dialog" role="dialog" aria-modal="true" aria-labelledby="terms-dialog-title">
        <header className="terms-dialog-header">
          <h2 id="terms-dialog-title">Terms &amp; Conditions</h2>
          <button type="button" onClick={onClose} aria-label="Close Terms & Conditions"><X size={20} /></button>
        </header>
        <p className="terms-dialog-scroll-hint">Scroll down to read</p>
        <div className="terms-dialog-content">
          <p>It is the passenger or purchaser’s responsibility to ensure the completeness and correctness of documentation required for cross-border travel and the details on the ticket.</p>
          <p>Please report to the pick-up point one hour before departure.</p>
          <p>Each passenger is allowed 15kg (Saver tickets), 20kg (Flexi tickets) or 25kg (Full Flexi tickets) of luggage free of charge on domestic routes, and 30kg on cross-border routes. See the Full Terms &amp; Conditions for further restrictions on luggage.</p>
          <p>Please refer to the Full Terms &amp; Conditions for rules and applicable fees when changing or cancelling tickets.</p>
          <ul>
            <li><strong>Saver:</strong> May be cancelled up to 48 hours before departure, or changed to another date or time up to 15 minutes before departure. Both changes carry a 25% fee.</li>
            <li><strong>Flexi:</strong> May be cancelled up to 24 hours before departure, or changed to another date or time up to 15 minutes before departure. Both changes carry a 15% fee.</li>
            <li><strong>Full Flexi:</strong> May be cancelled up to 12 hours before departure, or changed to another date or time up to 15 minutes before departure. Both changes carry a 10% fee.</li>
          </ul>
          <p>Intercape broadcasts family-friendly video material on its coaches, promoting the Christian faith.</p>
          <p>Intercape has a dynamic pricing model. Fares may fluctuate with demand and availability.</p>
          <p><a href="https://www.intercape.co.za/terms-and-conditions/" target="_blank" rel="noreferrer">Read the full Terms &amp; Conditions</a></p>
        </div>
      </section>
    </div>
  )
}

const loyaltySteps = [
  {
    title: 'Book',
    description: 'Book your ticket on the Intercape app or website. It all starts with your journey.',
    Icon: Ticket,
  },
  {
    title: 'Earn',
    description: 'Get 5% back in points on every rand you spend (after discounts and redemptions).',
    Icon: Gem,
  },
  {
    title: 'Track',
    description: 'See your points grow in your account, and get reminders before they expire.',
    Icon: Eye,
  },
  {
    title: 'Redeem',
    description: 'Redeem your points, manage your account, and stay in charge, all online and anytime.',
    Icon: Smile,
  },
]

const loyaltyRules = [
  {
    title: 'Earn Points Every Time You Travel',
    points: [
      "You earn 5% back in Loyalty Points on the amount you pay for your Intercape ticket, after discounts, promotions, or point redemptions.",
      'Example: Spend R900 on a ticket and earn 45 Loyalty Points.',
    ],
    note: 'Tickets paid for entirely with points do not earn new points.',
  },
  {
    title: 'Redeem Points for Tickets',
    points: [
      'Each point is worth R1.00.',
      'Use your points to pay for tickets when booking on the Intercape Website or Mobile App.',
      'You can pay with points only, or a mix of cash and points.',
    ],
  },
  {
    title: 'Track Your Points',
    points: [
      'Points show as Upcoming until you have travelled.',
      'They become Available 24 hours after your scheduled departure.',
      'Available points are valid for 12 months before they expire. We will notify you before expiry.',
    ],
  },
  {
    title: 'Simple Rules',
    points: [
      'Points are personal to your account and cannot be transferred or exchanged for cash.',
      'Points are always redeemed on a first-earned, first-used basis.',
      'The program starts on 1 September 2025. All accounts begin at zero.',
    ],
  },
]

function LoyaltyPage() {
  return (
    <main className="loyalty-page">
      <section className="loyalty-hero">
        <div className="loyalty-hero-inner">
          <div className="loyalty-art">
            <img src="/assets/intercape-loyalty-promo.png" alt="Intercape loyalty points and rewards" />
          </div>
          <div className="loyalty-intro">
            <p className="loyalty-banner">YOUR JOURNEY JUST<br />GOT MORE REWARDING!</p>
            <h1>Intercape's Brand New<br />Loyalty Program Is Here.</h1>
            <button type="button" className="loyalty-login">Loyalty Login <ChevronRight size={18} /></button>
          </div>
        </div>
      </section>

      <section className="loyalty-how" id="loyalty-how">
        <div className="loyalty-section-heading">
          <h2>HERE'S HOW</h2>
          <p>it works</p>
        </div>
        <div className="loyalty-steps">
          {loyaltySteps.map(({ title, description, Icon }) => (
            <article className="loyalty-step" key={title}>
              <span className="loyalty-step-icon"><Icon size={34} strokeWidth={2.2} /></span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="loyalty-rundown" id="loyalty-rundown">
        <div className="loyalty-rundown-heading">
          <span>The full</span>
          <h2>RUNDOWN</h2>
          <p>Getting rewarded is easy. Every time you book a ticket with Intercape, you earn points that add up to savings on your next trip. Travel, collect, and redeem.</p>
        </div>
        <div className="loyalty-rules">
          {loyaltyRules.map((rule, index) => (
            <article className="loyalty-rule-card" key={rule.title}>
              <span className="loyalty-rule-number">{index + 1}</span>
              <h3>{rule.title}</h3>
              <ul>
                {rule.points.map((point) => <li key={point}>{point}</li>)}
              </ul>
              {rule.note && <p className="loyalty-rule-note">Note: {rule.note}</p>}
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

const fleetNavigation = [
  ...fleetModels.map(({ id, name }) => ({ id, name })),
  { id: 'for-sale', name: 'For Sale' },
]

const fleetFeatureIcons = {
  comfort: BusFront,
  premium: Gem,
  luggage: Ticket,
  booking: CalendarDays,
  drivers: UserRound,
  safety: CircleUserRound,
  entertainment: Headset,
  value: Smile,
  charging: Ticket,
  wifi: Route,
}

function FleetNavigation({ selectedFleet, onSelectFleet }) {
  return (
    <nav className="fleet-tabs" aria-label="Intercape fleet">
      {fleetNavigation.map((item) => (
        <button
          type="button"
          key={item.id}
          className={selectedFleet === item.id ? 'active' : ''}
          aria-current={selectedFleet === item.id ? 'page' : undefined}
          onClick={() => onSelectFleet(item.id)}
        >
          {item.name}
        </button>
      ))}
    </nav>
  )
}

function ForSalePage({ initialItem = null }) {
  const [selectedItem, setSelectedItem] = useState(initialItem)
  const [checkoutItem, setCheckoutItem] = useState(null)
  return (
    <section className="fleet-sale">
      <div className="fleet-page-heading">
        {selectedItem && <button className="sale-back-to-list" type="button" onClick={() => setSelectedItem(null)}><ChevronLeft size={17} /> All items</button>}
        <span>Intercape</span>
        <h1>{selectedItem ? selectedItem.name : 'COACHES & TRAILERS FOR SALE'}</h1>
      </div>
      {selectedItem ? <div className="sale-product-detail">
        <SaleItemCard expanded item={selectedItem} onBuy={setCheckoutItem} actionLabel="Continue to checkout" />
        <p>{selectedItem.description}</p>
      </div> : <div className="fleet-sale-list">
        {saleItems.map((item) => <SaleItemCard expanded item={item} key={item.name} onBuy={setSelectedItem} />)}
      </div>}
      {checkoutItem && <SaleCheckout item={checkoutItem} onClose={() => setCheckoutItem(null)} />}
    </section>
  )
}

function FleetDetailPage({ selectedFleet, onSelectFleet, onBook, selectedSaleItem }) {
  const fleet = fleetModels.find(({ id }) => id === selectedFleet) || fleetModels[0]
  const isForSale = selectedFleet === 'for-sale'

  return (
    <main className="fleet-page">
      <FleetNavigation selectedFleet={selectedFleet} onSelectFleet={onSelectFleet} />
      {isForSale ? <ForSalePage initialItem={selectedSaleItem} /> : (
        <>
          <section className="fleet-hero">
            <div className="fleet-hero-inner">
              <div className="fleet-hero-image">
                <img src="/assets/intercape-fleet.png" alt={`Intercape ${fleet.name} coach fleet`} />
              </div>
              <div className="fleet-hero-copy">
                <span className="fleet-eyebrow">INTERCAPE COACH SERVICES</span>
                <h1>{fleet.name}</h1>
                {fleet.headline && <h2>{fleet.headline}</h2>}
                <p>{fleet.description}</p>
                {fleet.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                <button type="button" className="fleet-book-button" onClick={onBook}>Book a ticket</button>
              </div>
            </div>
          </section>

          <section className="fleet-features">
            <h2>{fleet.name} Features</h2>
            <div className="fleet-feature-grid">
              {fleet.features.map(({ title, icon }) => {
                const Icon = fleetFeatureIcons[icon] || BusFront
                return (
                  <article className="fleet-feature" key={title}>
                    <span><Icon size={28} strokeWidth={1.7} /></span>
                    <h3>{title}</h3>
                  </article>
                )
              })}
            </div>
          </section>

          <section className="fleet-safety">
            <div className="fleet-safety-inner">
              <div>
                <span className="fleet-eyebrow">TRAVEL WITH CONFIDENCE</span>
                <h2>We Value <em>Safety</em></h2>
                <p>{fleetSafetyIntro}</p>
              </div>
              <ul>
                {fleetSafetyMeasures.map((measure) => <li key={measure}>{measure}</li>)}
              </ul>
            </div>
          </section>

          <section className="fleet-entertainment">
            <div className="fleet-entertainment-art"><Headset size={64} strokeWidth={1.3} /></div>
            <div>
              <span className="fleet-eyebrow">MORE THAN A JOURNEY</span>
              <h2>On-board entertainment with a purpose</h2>
              <p>{fleetEntertainment}</p>
              <div className="fleet-entertainment-tags">
                <span><Headset size={17} /> On-board entertainment</span>
                <span><Ticket size={17} /> On-board VOD</span>
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  )
}

const services = [
  {
    title: 'Luxury Charters',
    description: 'We offer a superior charter service to various international and local groups and events.',
    className: 'charters',
  },
  {
    title: 'InterCity Travel',
    description: 'For over 40 years Intercape has been the preferred choice of intercity travel.',
    className: 'intercity',
  },
  {
    title: 'Inter-Connect',
    description: 'Our Inter-Connect fleet consists of Toyota Coasters, these midi-buses surpass the size of shuttles and conventional mini-bus taxis.',
    className: 'interconnect',
  },
]

const serviceStats = [
  { value: '230', label: 'Coaches', Icon: BusFront },
  { value: '150', label: 'Routes', Icon: Route },
  { value: '36', label: 'Sales Offices', Icon: UserRound },
]

function ServicesPage({ onFindOutMore }) {
  const trackRef = useRef(null)
  const [activeIndex, setActiveIndex] = useState(1)

  useEffect(() => {
    const track = trackRef.current
    const card = track?.children[1]
    if (!track || !card || window.innerWidth > 767) return
    track.scrollLeft = card.offsetLeft - (track.clientWidth - card.clientWidth) / 2
  }, [])

  const updateActiveService = (event) => {
    const track = event.currentTarget
    const center = track.scrollLeft + track.clientWidth / 2
    const index = Array.from(track.children).findIndex((card) => (
      center >= card.offsetLeft && center < card.offsetLeft + card.offsetWidth
    ))
    if (index >= 0) setActiveIndex(index)
  }

  const selectService = (index) => {
    const track = trackRef.current
    const card = track?.children[index]
    if (!track || !card) return
    setActiveIndex(index)
    track.scrollTo({
      left: card.offsetLeft - (track.clientWidth - card.clientWidth) / 2,
      behavior: 'smooth',
    })
  }

  return (
    <main className="services-page">
      <section className="services-showcase" aria-labelledby="services-title">
        <div className="services-heading">
          <h1 id="services-title">WE OFFER</h1>
          <p>services</p>
        </div>
        <div className="services-carousel">
          <div className="service-cards" ref={trackRef} onScroll={updateActiveService} role="region" aria-label="Intercape services" tabIndex={0}>
            {services.map((service) => (
              <article className={`service-card ${service.className}`} key={service.title}>
                <h2>{service.title}</h2>
                <p>{service.description}</p>
                <button type="button" onClick={onFindOutMore}>Find Out More</button>
              </article>
            ))}
          </div>
          <div className="service-dots" aria-label="Choose a service">
            {services.map((service, index) => (
              <button
                type="button"
                key={service.title}
                className={activeIndex === index ? 'active' : ''}
                aria-label={`Show ${service.title}`}
                aria-current={activeIndex === index ? 'true' : undefined}
                onClick={() => selectService(index)}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="services-stats" aria-labelledby="services-stats-title">
        <div className="services-stats-inner">
          <div className="services-stats-content">
            <h2 id="services-stats-title"><strong>INTERCAPE</strong><em>has</em></h2>
            <div className="services-stat-list">
              {serviceStats.map(({ value, label, Icon }) => (
                <div className="services-stat" key={label}>
                  <span><Icon size={34} strokeWidth={1.7} /></span>
                  <strong>{value}</strong>
                  <small>{label}</small>
                </div>
              ))}
            </div>
          </div>
          <img className="services-bus-image" src="/assets/intercape-fleet.png" alt="Intercape coach fleet" />
        </div>
      </section>
    </main>
  )
}

function Results({ search, onChangeSearch, onSelectDate, trips, dayStrip, routeError, tripLoading, cities, sort, onSort, onSelectFare, onViewBasket, basketCount, onRetry }) {
  const passengers = search.passengers
  const dateLabel = shortDate(search.date)
  const cityName = (id) => cities.find((city) => city.id === id)?.name || (id.startsWith('custom:') ? decodeURIComponent(id.slice(7)) : id)
  const datesInWeek = weekDates(search.date)
  const lowestFare = dayStrip.reduce((lowest, day) => (
    Number.isFinite(day.lowestFare) && (lowest === null || day.lowestFare < lowest)
      ? day.lowestFare
      : lowest
  ), null)
  const whatsappMessage = [
    `Hello, please help me book ${cityName(search.from)} to ${cityName(search.to)}.`,
    `Travel date: ${dateLabel} (${search.date})`,
    `Passengers: ${passengers}`,
    'Available departures and displayed fares:',
    ...trips.map((trip) => {
      const fares = trip.fareClasses?.filter((fare) => Number.isFinite(fare.price)) || []
      const fareText = fares.length
        ? fares.map((fare) => `${fare.name} ${money(fare.price)} per passenger`).join(', ')
        : `From ${money(trip.price)} per passenger`
      return `• ${trip.departureTime} ${trip.departureCity} to ${trip.arrivalCity}; ${trip.routeDescription}; ${fareText}`
    }),
  ].join('\n')
  const chatUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(whatsappMessage)}`
  const routeHelpUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hello, I can’t load trips for ${cityName(search.from)} to ${cityName(search.to)} on ${search.date}. Please help me.`)}`

  return (
    <main className="results-page">
      <section className="results-summary">
        <div>
          <strong>{cityName(search.from)} to {cityName(search.to)}</strong>
          <span>{dateLabel}</span>
        </div>
        <div className="results-summary-actions">
          {basketCount > 0 && <button type="button" className="view-basket-button" onClick={onViewBasket}>Basket · {basketCount}</button>}
          <button type="button" onClick={onChangeSearch}>Change Search</button>
        </div>
      </section>

      <div className="results-content">
        <div className="results-heading">
          <div>
            <span className="results-eyebrow">INTERCITY COACH TRAVEL</span>
            <h1>{cityName(search.from)} <ChevronRight size={20} /> {cityName(search.to)}</h1>
            <p>{dateLabel}</p>
          </div>
          <div className="cheapest-note"><span>Lowest fare this week</span><b>{lowestFare === null ? '—' : money(lowestFare)}</b></div>
        </div>

        <div className="results-date-strip" aria-label="Select a departure date for this week">
          <button type="button" className="date-nav" aria-label="Previous week" onClick={() => onSelectDate(shiftDate(search.date, -7))}><ChevronLeft size={18} /></button>
          {datesInWeek.map((date) => {
            const fare = dayStrip.find((day) => day.date === date)?.lowestFare ?? null
            return (
              <button
                type="button"
                className={`results-date${date === search.date ? ' active' : ''}`}
                key={date}
                aria-pressed={date === search.date}
                onClick={() => onSelectDate(date)}
              >
                <span>{resultDate(date)}</span>
                <strong>{tripLoading ? <span className="shimmer-line shimmer-fare" aria-hidden="true" /> : Number.isFinite(fare) ? money(fare) : '—'}</strong>
              </button>
            )
          })}
          <button type="button" className="date-nav" aria-label="Next week" onClick={() => onSelectDate(shiftDate(search.date, 7))}><ChevronRight size={18} /></button>
        </div>

        <p className="sample-data-note">Timetable shown for your selected travel date.</p>
        {routeError && <div className="route-error" role="alert"><span>Trips could not be loaded. Try again, or ask our team for help.</span><div><button type="button" onClick={onRetry} disabled={tripLoading}>{tripLoading ? 'Retrying…' : 'Try again'}</button><a href={routeHelpUrl} target="_blank" rel="noreferrer">WhatsApp help</a></div></div>}
        <div className="sort-row">
          <span>Sort departures by</span>
          {[['cheapest', 'Cheapest'], ['earliest', 'Earliest'], ['latest', 'Latest']].map(([value, label]) => (
            <button type="button" className={sort === value ? 'active' : ''} onClick={() => onSort(value)} key={value}>{label}</button>
          ))}
        </div>

        <div className="trip-list">
          {tripLoading
            ? <ResultsSkeleton />
            : trips.length
              ? trips.map((trip) => <TripCard key={trip.id} trip={trip} passengers={passengers} onSelectFare={onSelectFare} />)
              : <p className="no-trips">Timetable issue detected for this route and date.</p>}
        </div>
      </div>

      <footer className="booking-footer">
        <div><span>Lowest fare this week</span><strong>{lowestFare === null ? '—' : money(lowestFare * passengers)}</strong></div>
        <small>{passengers} Passenger{passengers === 1 ? '' : 's'}</small>
        <div className="footer-actions">
          <button type="button" className="book-button" onClick={onChangeSearch}>Change Search</button>
          <a className="chat-button" href={chatUrl} target="_blank" rel="noreferrer">Chat <CircleUserRound size={20} /></a>
        </div>
      </footer>
    </main>
  )
}

function ResultsSkeleton() {
  return <div className="results-skeleton-list" role="status" aria-label="Loading available trips">
    {Array.from({ length: 3 }, (_, index) => <article className="results-skeleton-card" key={index}>
      <div className="skeleton-trip-heading"><span className="shimmer-block shimmer-logo" /><span className="shimmer-block shimmer-title" /></div>
      <div className="skeleton-trip-route"><span className="shimmer-block" /><span className="shimmer-block" /><span className="shimmer-block" /></div>
      <div className="skeleton-trip-details"><span className="shimmer-block" /><span className="shimmer-block" /></div>
      <div className="skeleton-trip-fares"><span className="shimmer-block" /><span className="shimmer-block" /><span className="shimmer-block" /></div>
    </article>)}
    <span className="sr-only">Loading available trips and fares</span>
  </div>
}

function BasketSummary({ basket, onRemoveTrip, onChangePassengers, onAddTrip, onContinue }) {
  const total = basket.reduce((sum, item) => sum + item.fareClass.price * item.passengers, 0)

  return (
    <main className="basket-page">
      <div className="basket-shell">
        <button type="button" className="passenger-back" onClick={onAddTrip}><ChevronLeft size={21} /><span>Continue searching</span></button>
        <div className="basket-heading">
          <div><span className="results-eyebrow">YOUR BOOKING</span><h1>Shopping Basket</h1><p>Review your trips and passenger numbers before you continue.</p></div>
          <strong>{basket.length} trip{basket.length === 1 ? '' : 's'}</strong>
        </div>

        {basket.length ? <div className="basket-layout">
          <div className="basket-trip-list">
            {basket.map((item, index) => (
              <article className="basket-trip-card" key={item.id}>
                <div className="basket-trip-card-top">
                  <span>Trip {index + 1}</span>
                  <button type="button" className="basket-remove-trip" onClick={() => onRemoveTrip(item.id)} aria-label={`Remove Trip ${index + 1}`}><Trash2 size={17} /> Remove trip</button>
                </div>
                <h2>{item.trip.departureCity}<ChevronRight size={18} />{item.trip.arrivalCity}</h2>
                <p className="basket-trip-meta">{tripDateLabel(item.trip.departureDate)} · Departs {item.trip.departureTime} · {item.fareClass.name}</p>
                <div className="basket-trip-controls">
                  <div className="basket-passenger-counter" aria-label={`Passenger count for Trip ${index + 1}`}>
                    <button type="button" onClick={() => onChangePassengers(item.id, -1)} disabled={item.passengers <= 1} aria-label="Remove one passenger"><Minus size={16} /></button>
                    <strong>{item.passengers} passenger{item.passengers === 1 ? '' : 's'}</strong>
                    <button type="button" onClick={() => onChangePassengers(item.id, 1)} aria-label="Add one passenger"><Plus size={16} /></button>
                  </div>
                  <div className="basket-trip-price"><span>{money(item.fareClass.price)} × {item.passengers}</span><strong>{money(item.fareClass.price * item.passengers)}</strong></div>
                </div>
              </article>
            ))}
            <button type="button" className="basket-add-trip" onClick={onAddTrip}><Plus size={18} /> Add another trip</button>
          </div>

          <aside className="basket-total-card">
            <h2>Booking total</h2>
            <p>{basket.reduce((sum, item) => sum + item.passengers, 0)} passenger fares across {basket.length} trip{basket.length === 1 ? '' : 's'}</p>
            <small className="basket-full-fare-note">Every passenger, including children, is charged the selected fare.</small>
            <strong>{money(total)}</strong>
            <button type="button" onClick={onContinue}>Continue to Passenger Details <ChevronRight size={18} /></button>
          </aside>
        </div> : <section className="basket-empty">
          <h2>Your basket is empty</h2>
          <p>Search for a trip and choose a fare to add it here.</p>
          <button type="button" onClick={onAddTrip}>Search trips</button>
        </section>}
      </div>
    </main>
  )
}

function PassengerDetails({ basket, onBack }) {
  const orderReferenceStorageKey = `${PAYMENT_ORDER_REFERENCE_KEY}.${(basket || []).map((item) => item.id).join('.')}`
  const usdtQuote = useUsdtZarQuote()
  const [paymentOrderReference] = useState(() => {
    const savedReference = safeSessionRead(orderReferenceStorageKey, '')
    if (savedReference) return savedReference
    const newReference = createPaymentOrderReference()
    safeSessionWrite(orderReferenceStorageKey, newReference)
    return newReference
  })
  const [submitted, setSubmitted] = useState(false)
  const [paymentStep, setPaymentStep] = useState(() => safeSessionRead(PAYMENT_STEP_KEY, false))
  const [paymentLoading, setPaymentLoading] = useState(false)
  const [paymentAmountConfirmed, setPaymentAmountConfirmed] = useState(false)
  const [quoteClock, setQuoteClock] = useState(Date.now())
  const [addressCopied, setAddressCopied] = useState(false)
  const [addressCopyStatus, setAddressCopyStatus] = useState('')
  const [transactionSignature, setTransactionSignature] = useState(() => safeSessionRead(PAYMENT_REFERENCE_KEY, ''))
  const [paymentReferenceSubmitted, setPaymentReferenceSubmitted] = useState(() => safeSessionRead(PAYMENT_SUBMITTED_KEY, false))
  const [confirmingPayment, setConfirmingPayment] = useState(false)
  const [transactionSignatureError, setTransactionSignatureError] = useState('')
  const [receiptEntryOpen, setReceiptEntryOpen] = useState(false)
  const [transactionSignatureRejected, setTransactionSignatureRejected] = useState(false)
  const passengerFormRef = useRef(null)
  const savedPassengerForm = useRef(safeSessionRead(PASSENGER_DETAILS_KEY, {}))
  const stepTimer = useRef(null)
  const confirmationTimer = useRef(null)
  useEffect(() => () => {
    window.clearTimeout(stepTimer.current)
    window.clearTimeout(confirmationTimer.current)
  }, [])
  useEffect(() => {
    if (!paymentStep) return undefined
    const scrollToPaymentTop = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
    }
    scrollToPaymentTop()
    const frame = window.requestAnimationFrame(scrollToPaymentTop)
    return () => window.cancelAnimationFrame(frame)
  }, [paymentStep])
  useEffect(() => {
    safeSessionWrite(PAYMENT_STEP_KEY, paymentStep)
  }, [paymentStep])
  useEffect(() => {
    if (!paymentStep || usdtQuote.status !== 'ready') return undefined
    const interval = window.setInterval(() => setQuoteClock(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [paymentStep, usdtQuote.status])
  useEffect(() => {
    safeSessionWrite(PAYMENT_REFERENCE_KEY, transactionSignature)
  }, [transactionSignature])
  useEffect(() => {
    if (paymentStep || !passengerFormRef.current) return
    const values = savedPassengerForm.current || {}
    Array.from(passengerFormRef.current.elements).forEach((field) => {
      if (!field.name || !(field.name in values)) return
      if (field.type === 'radio') field.checked = values[field.name] === field.value
      else if (field.type === 'checkbox') field.checked = Boolean(values[field.name])
      else field.value = values[field.name] ?? ''
    })
  }, [paymentStep, basket])
  if (!basket?.length) return null
  const tripPassengerCount = (item) => Math.max(1, Number(item.passengers) || 1)
  const passengerCount = basket.reduce((sum, item) => sum + tripPassengerCount(item), 0)
  const total = basket.reduce((sum, item) => sum + item.fareClass.price * tripPassengerCount(item), 0)
  const exactUsdtAmount = usdtQuote.status === 'ready' ? usdtAmountForZar(total, usdtQuote.rateZarPerUsdt) : null
  const quoteRemainingMs = usdtQuote.status === 'ready' ? Math.max(0, USDT_QUOTE_CACHE_MS - (quoteClock - usdtQuote.fetchedAt)) : 0
  const quoteExpired = usdtQuote.status === 'ready' && quoteRemainingMs === 0
  const quoteCountdown = `${String(Math.floor(quoteRemainingMs / 60000)).padStart(2, '0')}:${String(Math.floor((quoteRemainingMs % 60000) / 1000)).padStart(2, '0')}`
  const paymentRequestUrl = exactUsdtAmount && !quoteExpired
    ? `solana:${USDT_SOLANA_RECEIVING_ADDRESS}?amount=${exactUsdtAmount}&spl-token=${USDT_SOLANA_MINT}&reference=${paymentOrderReference}`
    : ''
  const shortPaymentOrderReference = `${paymentOrderReference.slice(0, 5)}…${paymentOrderReference.slice(-4)}`
  const helpRouteSummary = basket.map((item, index) => `Trip ${index + 1}: ${item.trip.departureCity} to ${item.trip.arrivalCity}`).join('\n')
  const paymentHelpMessage = encodeURIComponent(`*INTERCAPE · PAYMENT HELP*\nRoute: ${helpRouteSummary.replaceAll('\n', ' · ')}\nPassengers: ${passengerCount}\nReference: ${shortPaymentOrderReference}\nTotal: ${formatPaymentRand(total)} ZAR${exactUsdtAmount ? ` ≈ ${exactUsdtAmount} USDT` : ''}\nUSDT on Solana`)
  const countries = [
    ['+27', 'South Africa'], ['+267', 'Botswana'], ['+266', 'Lesotho'],
    ['+258', 'Mozambique'], ['+264', 'Namibia'], ['+268', 'Eswatini'], ['+263', 'Zimbabwe'],
  ]
  const phoneField = (label, name, autoComplete) => (
    <label className="passenger-field passenger-phone-field" key={name}>
      <span>{label}</span>
      <span className="passenger-phone-control">
        <select aria-label={`${label} country code`} name={`${name}Country`} defaultValue="+27">
          {countries.map(([code, country]) => <option value={code} key={code}>{code} - {country}</option>)}
        </select>
        <span className="phone-divider" aria-hidden="true" />
        <input name={name} type="tel" autoComplete={autoComplete} inputMode="tel" placeholder="00 000 0000" required />
      </span>
    </label>
  )
  const copyPurchaser = (event, prefix) => {
    const form = event.currentTarget.form
    const values = ['purchaserFirstName', 'purchaserLastName', 'purchaserPhone', 'purchaserPhoneCountry']
      .map((name) => form.elements.namedItem(name)?.value || '')
    for (const [suffix, value] of [['FirstName', values[0]], ['LastName', values[1]], ['Phone', values[2]], ['PhoneCountry', values[3]]]) {
      const field = form.elements.namedItem(`${prefix}${suffix}`)
      if (field) field.value = value
    }
    savePassengerDetails({ currentTarget: form })
  }
  const savePassengerDetails = (event) => {
    const form = event.currentTarget
    const values = {}
    Array.from(form.elements).forEach((field) => {
      if (!field.name) return
      if (field.type === 'checkbox') values[field.name] = field.checked
      else if (field.type === 'radio') {
        if (field.checked || !(field.name in values)) values[field.name] = field.checked ? field.value : null
      } else values[field.name] = field.value
    })
    savedPassengerForm.current = values
    safeSessionWrite(PASSENGER_DETAILS_KEY, values)
  }
  const handleSubmit = (event) => {
    event.preventDefault()
    savePassengerDetails(event)
    setSubmitted(true)
    setPaymentLoading(true)
    stepTimer.current = window.setTimeout(() => {
      setPaymentLoading(false)
      setPaymentStep(true)
    }, 900)
  }

  const returnToPassengerDetails = () => {
    setPaymentStep(false)
  }

  const copyWalletAddress = async () => {
    try {
      await navigator.clipboard.writeText(USDT_SOLANA_RECEIVING_ADDRESS)
      setAddressCopied(true)
      setAddressCopyStatus('Wallet address copied to clipboard.')
      window.setTimeout(() => setAddressCopied(false), 2200)
    } catch {
      setAddressCopied(false)
      setAddressCopyStatus('Select the wallet address above and copy it.')
    }
  }

  const submitPaymentReference = (event) => {
    event.preventDefault()
    if (!isSolanaSignature(transactionSignature)) {
      setTransactionSignatureError('That signature could not be accepted. Copy it directly from your wallet and try again.')
      setTransactionSignatureRejected(true)
      return
    }
    setTransactionSignatureError('')
    setConfirmingPayment(true)
    confirmationTimer.current = window.setTimeout(() => {
      setPaymentReferenceSubmitted(true)
      setReceiptEntryOpen(false)
      safeSessionWrite(PAYMENT_SUBMITTED_KEY, true)
      setConfirmingPayment(false)
    }, 1100)
  }

  const openReceiptEntry = () => {
    setTransactionSignatureError('')
    setTransactionSignatureRejected(false)
    setReceiptEntryOpen(true)
  }

  const signatureHelpMessage = encodeURIComponent([
    '*INTERCAPE · PAYMENT REFERENCE SUPPORT RECEIPT*',
    '━━━━━━━━━━━━━━━━━━',
    `*Route:* ${helpRouteSummary.replaceAll('\n', ' | ')}`,
    `*Amount:* ${money(total)}`,
    `*Transaction signature entered:* ${transactionSignature || 'Unable to provide'}`,
    '',
    '_I need help checking my USDT payment receipt on Solana._',
    '━━━━━━━━━━━━━━━━━━',
  ].join('\n'))

  if (paymentStep) {
    return (
      <main className="passenger-details-page solana-payment-page">
        <div className="passenger-details-shell">
          <div className="payment-navigation-row">
            <button type="button" className="passenger-back" onClick={returnToPassengerDetails}><ChevronLeft size={21} /><span>Back to passenger details</span></button>
            <a className="payment-whatsapp-help" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${paymentHelpMessage}`} onClick={(event) => startWhatsAppHandoff(event, { title: 'Ticket payment support', details: [['Route', helpRouteSummary.replaceAll('\n', ' · ')], ['Fare total', `${formatPaymentRand(total)} ZAR`], ['Passengers', String(passengerCount)], ['Booking reference', shortPaymentOrderReference], ['Approximate USDT', exactUsdtAmount ? `${exactUsdtAmount} USDT` : 'Not available'], ['Payment method', 'USDT on Solana']], message: paymentHelpMessage })} aria-label="Get WhatsApp help paying for this ticket">
              <MessageCircle size={19} /><span>Help with payment</span>
            </a>
          </div>
          <section className="solana-payment-card" aria-labelledby="solana-payment-title">
            <div className="solana-payment-heading">
              <img className="payment-provider-logo" src="/assets/ozow-logo.svg" alt="Ozow" />
              <div><p>SECURE PAYMENT · USDT ON SOLANA</p><h1 id="solana-payment-title">Complete your payment</h1></div>
            </div>
            <div className="solana-order-summary" aria-label="Booking summary">
              <span>{helpRouteSummary.replaceAll('\n', ' · ')}</span>
              <span>{passengerCount} passenger{passengerCount === 1 ? '' : 's'} · Ref {shortPaymentOrderReference}</span>
            </div>

            <div className="solana-payment-total" aria-live="polite" aria-label={`Amount due ${formatPaymentRand(total)} South African rand${exactUsdtAmount ? `, approximately ${exactUsdtAmount} USDT` : ''}`}>
              <span>AMOUNT DUE</span>
              <strong>{formatPaymentRand(total)} <small>ZAR</small></strong>
              <div className="payment-amount-conversion">
                <UsdtAmountQuote zarAmount={total} quote={usdtQuote} />
                {usdtQuote.status === 'ready' && <small className={quoteExpired ? 'payment-quote-expired' : 'payment-quote-expiry'} aria-live="polite">{quoteExpired ? 'Quote expired · reload for a fresh amount' : `Quote expires in ${quoteCountdown}`}</small>}
              </div>
            </div>

            <div className="solana-wallet-block">
              <figure className="solana-wallet-qr">
                <WalletQr size={220} value={paymentRequestUrl} alt={`Solana Pay QR for ${exactUsdtAmount || 'USDT'} USDT payment`} />
                <figcaption>Scan to fill in the USDT amount and wallet address</figcaption>
              </figure>
              <div className="solana-wallet-copy">
                <span className="solana-eyebrow">USDT ON SOLANA RECEIVING ADDRESS</span>
                <code className="solana-address-wrap" aria-label={`Wallet address ${USDT_SOLANA_RECEIVING_ADDRESS}`}><strong>{USDT_SOLANA_RECEIVING_ADDRESS.slice(0, 4)}</strong>{USDT_SOLANA_RECEIVING_ADDRESS.slice(4, -4)}<strong>{USDT_SOLANA_RECEIVING_ADDRESS.slice(-4)}</strong></code>
                <button type="button" className="copy-wallet-button" onClick={copyWalletAddress}>
                  <Copy size={16} /> {addressCopied ? 'Copied ✓' : 'Copy address'}
                </button>
                {addressCopyStatus && <span className="solana-copy-status" role="status">{addressCopyStatus}</span>}
              </div>
            </div>

            <section className="solana-instructions" aria-labelledby="solana-instructions-title">
              <h2 id="solana-instructions-title">Pay in 3 steps</h2>
              <ol>
                <li>Open a Solana wallet and choose USDT.</li>
                <li>Scan the QR or copy the address, then send the amount shown.</li>
                <li>Enter your transaction signature after sending.</li>
              </ol>
            </section>

            <footer className="solana-receipt-footer">
              <label className="payment-amount-confirmation"><input type="checkbox" checked={paymentAmountConfirmed} disabled={!exactUsdtAmount || quoteExpired} onChange={(event) => setPaymentAmountConfirmed(event.target.checked)} /> I’ve checked the amount above</label>
              <button type="button" className="solana-receipt-button" onClick={openReceiptEntry} disabled={!paymentAmountConfirmed || !exactUsdtAmount || quoteExpired}>I have paid</button>
            </footer>
          </section>
          <div className="solana-payment-method-footer" aria-label="USDT on Solana payment">
            <span className="solana-token-mark" aria-hidden="true">₮</span>
            <span>USDT <small>on Solana</small></span>
          </div>
        </div>
        {receiptEntryOpen && !transactionSignatureRejected && !paymentReferenceSubmitted && <PaymentReceiptDialog
          value={transactionSignature}
          error={transactionSignatureError}
          confirming={confirmingPayment}
          onChange={(value) => { setTransactionSignature(value); setTransactionSignatureError('') }}
          onClose={() => setReceiptEntryOpen(false)}
          onSubmit={submitPaymentReference}
        />}
        {receiptEntryOpen && transactionSignatureRejected && <PaymentSignatureRejectedDialog
          onReview={() => setTransactionSignatureRejected(false)}
          helpUrl={`https://wa.me/${WHATSAPP_NUMBER}?text=${signatureHelpMessage}`}
          onHelp={(event) => startWhatsAppHandoff(event, { title: 'Payment reference support', details: [['Route', helpRouteSummary.replaceAll('\n', ' · ')], ['Fare total', `${money(total)} ZAR`], ['Reference entered', transactionSignature || 'Not provided']], message: signatureHelpMessage })}
        />}
        {paymentReferenceSubmitted && <BookingConfirmationDialog onClose={() => { setPaymentReferenceSubmitted(false); safeSessionWrite(PAYMENT_SUBMITTED_KEY, false) }} routeSummary={helpRouteSummary} amount={money(total)} usdtQuote={usdtQuote} transactionSignature={transactionSignature} />}
      </main>
    )
  }

  return (
    <main className="passenger-details-page">
      <div className="passenger-details-shell">
        <button type="button" className="passenger-back" onClick={onBack} aria-label="Back to trips"><ChevronLeft size={21} /><span>Passenger Details</span></button>
        <p className="passenger-booking-summary">{basket.length} trip{basket.length === 1 ? '' : 's'} · {passengerCount} passenger fare{passengerCount === 1 ? '' : 's'} · <strong>{money(total)}</strong></p>

        <form className="passenger-details-form" ref={passengerFormRef} onChange={savePassengerDetails} onSubmit={handleSubmit}>
          <section className="passenger-section" aria-labelledby="purchaser-heading">
            <h2 className="passenger-section-heading" id="purchaser-heading">Purchaser Information</h2>
            <div className="passenger-section-content">
              <div className="passenger-fields-grid">
                <label className="passenger-field"><span>First Name</span><input name="purchaserFirstName" autoComplete="given-name" required /></label>
                <label className="passenger-field"><span>Last Name</span><input name="purchaserLastName" autoComplete="family-name" required /></label>
                <label className="passenger-field"><span>Email Address <small>(Optional)</small></span><input name="purchaserEmail" type="email" autoComplete="email" /></label>
                {phoneField('Cellphone Number', 'purchaserPhone', 'tel-national')}
              </div>
            </div>
          </section>

          <section className="passenger-section" aria-labelledby="emergency-heading">
            <h2 className="passenger-section-heading" id="emergency-heading">Emergency Contact</h2>
            <div className="passenger-section-content">
              <p className="passenger-field-hint">Emergency Contact Number <strong>(NOT one of the travellers)</strong></p>
              <div className="passenger-fields-grid single-phone-field">
                {phoneField('Contact Number', 'emergencyPhone', 'tel-national')}
              </div>
            </div>
          </section>

          {basket.map((item, tripIndex) => {
            const basePassengerCount = Math.max(1, Number(item.passengers) || 1)
            const tripCount = tripPassengerCount(item)
            return <div className="passenger-trip-group" key={item.id}>
            {Array.from({ length: tripCount }, (_, index) => {
            const prefix = `passenger-${item.id}-${index + 1}`
            return (
                <section className="passenger-section passenger-trip-section" aria-labelledby={`passenger-heading-${tripIndex}-${index}`} key={prefix}>
                <h2 className="passenger-section-heading passenger-trip-heading" id={`passenger-heading-${tripIndex}-${index}`}>
                  <span>Passenger Information</span><span className="trip-number">Trip {tripIndex + 1}</span>
                </h2>
                <div className="passenger-route-strip">
                  <strong>{item.trip.departureCity}<ChevronRight size={17} />{item.trip.arrivalCity}</strong>
                  <span>{shortDate(item.trip.departureDate).replace(',', '')} {item.trip.departureDate.slice(0, 4)}</span>
                </div>
                <div className="passenger-section-content">
                  <div className="passenger-subheading">
                    <h3>Passenger {index + 1} Information</h3>
                    <button className="copy-purchaser-button" type="button" onClick={(event) => copyPurchaser(event, prefix)}><Copy size={15} /> Copy from Purchaser?</button>
                  </div>
                  <div className="passenger-fields-grid">
                    <label className="passenger-field"><span>Name</span><input name={`${prefix}FirstName`} autoComplete="given-name" required /></label>
                    <label className="passenger-field"><span>Last Name</span><input name={`${prefix}LastName`} autoComplete="family-name" required /></label>
                    {phoneField('Contact Number', `${prefix}Phone`, 'tel-national')}
                    <label className="passenger-field"><span>Passenger Type</span>
                      <select name={`${prefix}Type`} defaultValue={index >= basePassengerCount ? 'child' : 'adult'}>
                        <option value="adult">Adult · full fare</option>
                        <option value="child">Child under 12 · full fare</option>
                      </select>
                    </label>
                  </div>
                  {tripIndex === 0 && index === 0 && <p className="child-fare-note">Children travel on a paid passenger ticket. The same fare applies; no child discount is available.</p>}
                  <fieldset className="baby-question">
                    <legend>Travelling with a Baby on Lap?</legend>
                    <div className="baby-options">
                      <label><input type="radio" name={`${prefix}Baby`} value="yes" required /> Yes</label>
                      <label><input type="radio" name={`${prefix}Baby`} value="no" /> No</label>
                    </div>
                    <p>Infant must be under 24 months old. Limited to one per passenger.</p>
                  </fieldset>
                </div>
              </section>
            )
          })}
          </div>
          })}
          {submitted && <p className="passenger-submit-message" role="status">Your passenger details are complete.</p>}
          <footer className="passenger-fixed-footer">
            <label className="passenger-terms"><input type="checkbox" name="acceptTerms" defaultChecked required /><span>I Accept the <a href="https://www.intercape.co.za/terms-and-conditions/" target="_blank" rel="noreferrer">Terms &amp; Conditions and Exclusion of Liability</a></span></label>
            <button type="submit" className="passenger-payment-button" disabled={paymentLoading}>Select Payment Method</button>
          </footer>
        </form>
      </div>
      {paymentLoading && <div className="payment-loading-backdrop" role="status" aria-live="polite">
        <div className="payment-loading-card"><span className="loading-dots"><i /><i /><i /></span><strong>Preparing your payment options</strong><span>Just a moment while we get things ready…</span></div>
      </div>}
    </main>
  )
}

function PaymentReceiptDialog({ value, error, confirming, onChange, onClose, onSubmit }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !confirming) onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, confirming])

  return <div className="payment-receipt-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !confirming) onClose() }}>
    <section className="payment-receipt-dialog" role="dialog" aria-modal="true" aria-labelledby="payment-receipt-title">
      <button className="payment-receipt-close" type="button" onClick={onClose} disabled={confirming} aria-label="Close receipt entry"><X size={20} /></button>
      <span className="payment-receipt-eyebrow">PAYMENT RECEIPT · USDT ON SOLANA</span>
      <h2 id="payment-receipt-title">Enter your transaction signature</h2>
      <p>Copy the signature for this USDT payment from your wallet’s transaction history, then paste it below.</p>
      <div className="payment-receipt-tip" id="payment-receipt-tip"><strong>Where to find it</strong><span>Open your wallet → History → select this payment → Copy transaction signature.</span></div>
      <form className="payment-receipt-entry-form" onSubmit={onSubmit}>
        <label htmlFor="solana-transaction-signature">Solana transaction signature</label>
        <input id="solana-transaction-signature" type="text" autoComplete="off" autoCapitalize="none" spellCheck="false" placeholder="Paste the signature from your wallet" value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} aria-describedby="payment-receipt-tip" />
        {error && <span className="receipt-validation-error" role="alert">{error}</span>}
        <button type="submit" className="solana-receipt-button" disabled={confirming}>{confirming ? <><span className="button-spinner" aria-hidden="true" /> Checking signature…</> : <>Continue <ChevronRight size={18} /></>}</button>
      </form>
    </section>
  </div>
}

function PaymentSignatureRejectedDialog({ onReview, helpUrl, onHelp }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onReview() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onReview])

  return <div className="payment-receipt-backdrop payment-signature-rejected-backdrop">
    <section className="payment-signature-rejected" role="alertdialog" aria-modal="true" aria-labelledby="payment-signature-rejected-title" aria-describedby="payment-signature-rejected-copy">
      <div className="sale-rejection-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" /><path d="m22 22 20 20m0-20L22 42" /></svg></div>
      <span>RECEIPT SIGNATURE NOT ACCEPTED</span>
      <h2 id="payment-signature-rejected-title">We couldn’t use that signature</h2>
      <p id="payment-signature-rejected-copy">Copy the transaction signature directly from your wallet and try again. If you’re stuck, our team can help on WhatsApp.</p>
      <button className="solana-receipt-button" type="button" onClick={onReview}>Review signature</button>
      <a className="payment-signature-help-link" href={helpUrl} onClick={onHelp}><MessageCircle size={17} /> Need help? Contact us on WhatsApp</a>
    </section>
  </div>
}

function BookingConfirmationDialog({ onClose, routeSummary, amount, usdtQuote, transactionSignature }) {
  const amountNumber = Number(String(amount).replace(/[^0-9.]/g, ''))
  const approximateUsdt = usdtQuote.status === 'ready'
    ? `~${usdtAmountForZar(amountNumber, usdtQuote.rateZarPerUsdt)} USDT`
    : 'Rate unavailable; please confirm amount'
  const receiptMessage = encodeURIComponent(`*INTERCAPE TICKET PAYMENT RECEIPT · USDT ON SOLANA*\n━━━━━━━━━━━━━━━━━━\n*Route:*\n${routeSummary}\n*Fare total:* ${amount} ZAR\n*Approximate USDT:* ${approximateUsdt}\n*Payment method:* USDT on Solana\n*Transaction signature:* ${transactionSignature}\n\n_Please verify this payment and confirm my booking._\n━━━━━━━━━━━━━━━━━━`)
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return <div className="booking-success-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="booking-success-dialog" role="dialog" aria-modal="true" aria-labelledby="booking-success-title">
      <div className="success-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} />)}</div>
      <button className="booking-success-close" type="button" onClick={onClose} aria-label="Close confirmation"><X size={20} /></button>
      <div className="success-checkmark"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" /><path d="m18 33 9 9 20-21" /></svg></div>
      <span className="success-eyebrow">SIGNATURE FORMAT ACCEPTED</span>
      <h2 id="booking-success-title">Congratulations!</h2>
      <p className="success-intro">Your transaction signature has the expected format. Our team still needs to verify the payment on Solana before confirming your booking. After verification, your ticket will be sent to your WhatsApp.</p>
      <a className="success-whatsapp-help" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${receiptMessage}`} onClick={(event) => startWhatsAppHandoff(event, { title: 'Ticket payment receipt', details: [['Route', routeSummary.replaceAll('\n', ' · ')], ['Fare total', `${amount} ZAR`], ['Approximate USDT', approximateUsdt], ['Network', 'Solana'], ['Transaction signature', transactionSignature]], message: receiptMessage })}><MessageCircle size={18} /> Send receipt to sales on WhatsApp</a>
      <button className="success-done-button" type="button" onClick={onClose}>Done</button>
    </section>
  </div>
}

function tripDateLabel(value) {
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(new Date(`${value}T00:00:00`))
}

function ContactPage() {
  const [emailDraftNotice, setEmailDraftNotice] = useState(false)

  const sendEnquiry = (event) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = formData.get('name')
    const email = formData.get('email')
    const phone = formData.get('phone')
    const message = formData.get('message')
    const subject = `Website enquiry from ${name}`
    const body = `Name: ${name}\nEmail: ${email}\nPhone: ${phone}\n\nMessage:\n${message}`
    window.location.href = `mailto:info@intercape.co.za?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    setEmailDraftNotice(true)
  }

  return (
    <main className="contact-page">
      <section className="contact-intro">
        <h1>CONTACT US</h1>
        <p>If you need support with the booking process, call our 24-Hour Call Centre at <a href="tel:+19139903930">+1 913 990 3930</a></p>
        <div className="contact-safety-note">
          <strong>Please note</strong>
          <span>Only use the phone numbers on this website to contact us.</span>
          <span>Do not use numbers from Google.</span>
        </div>
      </section>

      <section className="contact-cards" aria-label="Contact details">
        <article className="contact-card office">
          <h2>Visit our office</h2>
          <p>Corner of Staal &amp; Research Roads,<br />Pretoria West, South Africa</p>
        </article>
        <article className="contact-card call-centre">
          <h2>24-Hour Call Centre</h2>
          <a href="tel:+19139903930">+1 913 990 3930</a>
          <a href={`https://wa.me/${WHATSAPP_NUMBER}`}>WhatsApp</a>
        </article>
        <article className="contact-card mail-us">
          <h2>Mail us</h2>
          <a href="mailto:info@intercape.co.za">info@intercape.co.za</a>
        </article>
      </section>

      <section className="contact-form-section">
        <p className="contact-form-intro">If you have any questions about the services we provide, simply fill in the form below. We try and respond to all queries and comments within 24 hours.</p>
        <form className="contact-form" onSubmit={sendEnquiry}>
          <h2>Send us a message</h2>
          <div className="contact-form-grid">
            <label>
              Name
              <input name="name" type="text" autoComplete="name" required />
            </label>
            <label>
              Email address
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Phone number
              <input name="phone" type="tel" autoComplete="tel" required />
            </label>
            <label className="contact-message-field">
              Message
              <textarea name="message" rows="5" required />
            </label>
          </div>
          <button type="submit">Send enquiry</button>
          {emailDraftNotice && <p className="contact-email-notice">Your email app should open with this enquiry. If it doesnâ€™t, email info@intercape.co.za.</p>}
        </form>
      </section>
    </main>
  )
}

function TicketsPage() {
  const [isLoading, setIsLoading] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const requestTimer = useRef(null)

  useEffect(() => () => window.clearTimeout(requestTimer.current), [])

  const lookUpTicket = (event) => {
    event.preventDefault()
    setIsLoading(true)
    requestTimer.current = window.setTimeout(() => {
      setIsLoading(false)
      setShowConfirmation(true)
    }, 1400)
  }

  return (
    <main className="account-page tickets-page">
      <section className="account-hero tickets-hero">
        <div className="account-hero-copy">
          <span className="account-eyebrow">YOUR JOURNEY, ALL IN ONE PLACE</span>
          <h1>My Tickets</h1>
          <p>Find your booking with the details used when your ticket was created.</p>
        </div>
        <div className="ticket-hero-visual" aria-hidden="true">
          <span className="ticket-visual-blob ticket-visual-blob-one" />
          <span className="ticket-visual-blob ticket-visual-blob-two" />
          <img className="ticket-hero-bus-image" src="/assets/coach-01.png" alt="" />
          <div className="ticket-illustration">
            <div className="ticket-illustration-top"><Ticket size={26} /><span>INTERCAPE</span></div>
            <div className="ticket-illustration-route"><strong>JNB</strong><ArrowRight size={30} /><strong>CPT</strong></div>
            <div className="ticket-illustration-lines"><i /><i /><i /></div>
            <span className="ticket-illustration-stamp">YOUR TICKET</span>
          </div>
        </div>
      </section>

      <section className="ticket-lookup-section">
        <form className="ticket-lookup-card" onSubmit={lookUpTicket}>
          <span className="account-card-icon"><Ticket size={23} /></span>
          <h2>Look up your ticket</h2>
          <p>Enter your booking details to find your ticket.</p>
          <div className="account-form-fields">
            <label>
              Full name
              <input name="name" type="text" autoComplete="name" placeholder="Name on the booking" required />
            </label>
            <label>
              Mobile number
              <input name="phone" type="tel" autoComplete="tel" placeholder="+27 00 000 0000" required />
            </label>
            <label>
              ID or passport number
              <input name="identity" type="text" autoComplete="off" placeholder="ID or passport number" required />
            </label>
          </div>
          <button type="submit" className="account-primary-button" disabled={isLoading}>
            {isLoading ? <><LoaderCircle className="ticket-search-spinner" size={18} /> Finding your ticket…</> : <>Find my ticket <ChevronRight size={18} /></>}
          </button>
          <p className="account-privacy-note">We’ll send your ticket to your WhatsApp shortly.</p>
        </form>
        <aside className="ticket-help-card">
          <span className="ticket-help-icon"><Headset size={25} /></span>
          <h2>Need a hand?</h2>
          <p>Our team can help you with a booking or ticket question.</p>
          <a href="tel:+19139903930">Call +1 913 990 3930</a>
        </aside>
      </section>
      {isLoading && <div className="payment-loading-backdrop ticket-lookup-loading" role="status" aria-live="polite">
        <div className="payment-loading-card"><span className="loading-dots"><i /><i /><i /></span><strong>Looking up your ticket</strong><span>Please wait while we prepare your ticket details.</span></div>
      </div>}
      {showConfirmation && <div className="booking-success-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowConfirmation(false) }}>
        <section className="booking-success-dialog ticket-delivery-dialog" role="dialog" aria-modal="true" aria-labelledby="ticket-success-title">
          <div className="success-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} />)}</div>
          <button className="booking-success-close" type="button" onClick={() => setShowConfirmation(false)} aria-label="Close confirmation"><X size={20} /></button>
          <div className="success-checkmark"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" /><path d="m18 33 9 9 20-21" /></svg></div>
          <span className="success-eyebrow">TICKET REQUEST COMPLETE</span>
          <h2 id="ticket-success-title">Congratulations!</h2>
          <p className="success-intro">Your ticket will be sent to your WhatsApp shortly.</p>
          <p className="success-demo-disclaimer">Demo preview: WhatsApp ticket delivery will be connected soon.</p>
          <button className="success-done-button" type="button" onClick={() => setShowConfirmation(false)}>Done</button>
        </section>
      </div>}
    </main>
  )
}

function ProfilePage() {
  const [phone, setPhone] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const requestTimer = useRef(null)

  useEffect(() => () => window.clearTimeout(requestTimer.current), [])

  const requestCode = (event) => {
    event.preventDefault()
    setIsSending(true)
    setStatusMessage('')
    requestTimer.current = window.setTimeout(() => {
      setIsSending(false)
      setStatusMessage('OTP sending failed. Please try again.')
    }, 1100)
  }

  return (
    <main className="account-page profile-page">
      <section className="account-hero profile-hero">
        <div className="account-hero-copy">
          <span className="account-eyebrow">YOUR TRAVEL, MADE EASIER</span>
          <h1>Create a profile with us</h1>
          <p>Keep your journeys together and make it easier to track your travel.</p>
        </div>
        <div className="profile-hero-art" aria-hidden="true">
          <CircleUserRound size={104} strokeWidth={1.2} />
          <span><Ticket size={21} /> Your trips, in one place</span>
          <span><MessageCircle size={21} /> Help when you need it</span>
        </div>
      </section>

      <section className="profile-create-section">
        <div className="profile-benefits">
          <h2>A better way to travel</h2>
          <p>Create a profile to make travel management simpler.</p>
          <ul>
            <li><Ticket size={19} /> Keep your ticket details together</li>
            <li><Route size={19} /> Track your travel in one place</li>
            <li><Headset size={19} /> Reach support when you need help</li>
          </ul>
        </div>

        <form className="profile-create-card" onSubmit={requestCode}>
          <span className="account-card-icon"><CircleUserRound size={24} /></span>
          <h2>Create your profile</h2>
          <p>Enter your mobile number to get started.</p>
          <label>
            Mobile number
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="+27 00 000 0000"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="account-primary-button" disabled={isSending}>
            {isSending ? <><LoaderCircle className="account-loader" size={18} /> Sending OTPâ€¦</> : <>Send OTP <ChevronRight size={18} /></>}
          </button>
          {statusMessage && <p className="account-status-message" role="alert">{statusMessage}</p>}
        </form>
      </section>
    </main>
  )
}

function WhatsAppWidget() {
  return (
    <a className="whatsapp-widget" href={WHATSAPP_URL} target="_blank" rel="noreferrer" aria-label="Chat with Intercape on WhatsApp">
      <MessageCircle size={25} />
      <span>Chat with us on WhatsApp</span>
    </a>
  )
}

export default function App() {
  const [whatsAppHandoff, setWhatsAppHandoff] = useState(null)
  const [screen, setScreen] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('page') === 'for-sale') return 'fleet'
    const savedBasket = safeSessionRead(BOOKING_BASKET_KEY, [])
    const savedScreen = safeSessionRead(BOOKING_SCREEN_KEY, 'home')
    return Array.isArray(savedBasket) && savedBasket.length && ['basket', 'booking'].includes(savedScreen) ? savedScreen : 'home'
  })
  const [selectedFleet, setSelectedFleet] = useState(() => new URLSearchParams(window.location.search).get('page') === 'for-sale' ? 'for-sale' : 'sleepliner')
  const [selectedSaleItem, setSelectedSaleItem] = useState(() => {
    const itemId = new URLSearchParams(window.location.search).get('item')
    return saleItems.find((item) => item.id === itemId) || null
  })
  const [fleetMenuOpen, setFleetMenuOpen] = useState(false)
  const pendingSearchScroll = useRef(false)
  const whatsAppHandoffTimer = useRef(null)
  const [search, setSearch] = useState({
    tripType: 'One Way',
    passengers: 1,
    from: '',
    to: '',
    date: today,
  })
  const [menuOpen, setMenuOpen] = useState(false)
  const [sort, setSort] = useState('cheapest')
  const [basket, setBasket] = useState(() => {
    const savedBasket = safeSessionRead(BOOKING_BASKET_KEY, [])
    return Array.isArray(savedBasket) ? savedBasket : []
  })
  const cities = useRouteStore((state) => state.cities)
  const trips = useRouteStore((state) => state.trips)
  const dayStrip = useRouteStore((state) => state.dayStrip)
  const routeError = useRouteStore((state) => state.error)
  const tripLoading = useRouteStore((state) => state.tripLoading)
  const loadCatalog = useRouteStore((state) => state.loadCatalog)
  const loadTrips = useRouteStore((state) => state.loadTrips)

  useEffect(() => {
    if (basket.length) safeSessionWrite(BOOKING_BASKET_KEY, basket)
    else {
      safeSessionRemove(BOOKING_BASKET_KEY)
      safeSessionRemove(PASSENGER_DETAILS_KEY)
      safeSessionRemove(PAYMENT_STEP_KEY)
      safeSessionRemove(PAYMENT_REFERENCE_KEY)
      safeSessionRemove(PAYMENT_SUBMITTED_KEY)
      safeSessionRemove(BOOKING_SCREEN_KEY)
    }
  }, [basket])

  useEffect(() => {
    if (basket.length && (screen === 'basket' || screen === 'booking')) safeSessionWrite(BOOKING_SCREEN_KEY, screen)
  }, [screen, basket.length])

  useEffect(() => {
    loadCatalog().catch((error) => console.error('Unable to load local route data.', error))
  }, [loadCatalog])

  useEffect(() => {
    loadTrips(search.from, search.to, search.date, sort).catch((error) => {
      console.error('Unable to load trips for this search.', error)
    })
  }, [loadTrips, search.from, search.to, search.date, sort])

  useEffect(() => {
    const onWhatsAppHandoff = (event) => setWhatsAppHandoff(event.detail)
    window.addEventListener(WHATSAPP_HANDOFF_EVENT, onWhatsAppHandoff)
    return () => window.removeEventListener(WHATSAPP_HANDOFF_EVENT, onWhatsAppHandoff)
  }, [])

  useEffect(() => {
    if (!whatsAppHandoff) return undefined
    whatsAppHandoffTimer.current = window.setTimeout(() => {
      window.location.assign(`https://wa.me/${WHATSAPP_NUMBER}?text=${whatsAppHandoff.message}`)
    }, 1800)
    return () => window.clearTimeout(whatsAppHandoffTimer.current)
  }, [whatsAppHandoff])

  useEffect(() => {
    if (screen === 'home' && pendingSearchScroll.current) {
      const searchPanel = document.getElementById('route-search')
      if (searchPanel) {
        searchPanel.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'center',
        })
        pendingSearchScroll.current = false
        return
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [screen])

  const runSearch = (nextSearch) => {
    setSearch(nextSearch)
    setSort('cheapest')
    setScreen('results')
  }

  const continueBooking = (trip, fareClass) => {
    const id = `basket-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setBasket((current) => [...current, { id, trip, fareClass, passengers: search.passengers }])
    setScreen('basket')
  }

  const changeBasketPassengers = (itemId, change) => {
    setBasket((current) => current.map((item) => item.id === itemId
      ? { ...item, passengers: Math.max(1, Math.min(9, item.passengers + change)) }
      : item))
  }

  const goToSearch = () => {
    setScreen('home')
    pendingSearchScroll.current = true
    setFleetMenuOpen(false)
    setMenuOpen(false)
  }

  const chooseFleet = (fleetId) => {
    setSelectedFleet(fleetId)
    setSelectedSaleItem(null)
    setScreen('fleet')
    setFleetMenuOpen(false)
    setMenuOpen(false)
  }

  return (
    <div className="app">
      <Header
        screen={screen}
        onMenu={() => setMenuOpen(true)}
        onBook={goToSearch}
        onProfile={() => setScreen('profile')}
        onLoyalty={() => setScreen('loyalty')}
        onServices={() => setScreen('services')}
        onContact={() => setScreen('contact')}
        onFleetMenu={setFleetMenuOpen}
        onSelectFleet={chooseFleet}
        fleetMenuOpen={fleetMenuOpen}
      />
      {screen === 'home'
        ? <Home
          onSearch={runSearch}
          onSaleItem={(item) => { setSelectedFleet('for-sale'); setSelectedSaleItem(item); setScreen('fleet') }}
          cities={cities}
        />
        : screen === 'results'
          ? <Results
            search={search}
            onChangeSearch={() => setScreen('home')}
            onSelectDate={(date) => setSearch((current) => ({ ...current, date }))}
            trips={trips}
            dayStrip={dayStrip}
            cities={cities}
            routeError={routeError}
            tripLoading={tripLoading}
            onRetry={() => loadTrips(search.from, search.to, search.date, sort).catch((error) => console.error('Unable to retry trip search.', error))}
            sort={sort}
            onSort={setSort}
            onSelectFare={continueBooking}
            onViewBasket={() => setScreen('basket')}
            basketCount={basket.length}
          />
          : screen === 'basket'
            ? <BasketSummary
              basket={basket}
              onRemoveTrip={(itemId) => setBasket((current) => current.filter((item) => item.id !== itemId))}
              onChangePassengers={changeBasketPassengers}
              onAddTrip={goToSearch}
              onContinue={() => setScreen('booking')}
            />
          : screen === 'booking'
            ? <PassengerDetails basket={basket} onBack={() => setScreen('basket')} />
          : screen === 'loyalty'
            ? <LoyaltyPage />
            : screen === 'services'
              ? <ServicesPage onFindOutMore={goToSearch} />
              : screen === 'contact'
                ? <ContactPage />
                : screen === 'tickets'
                  ? <TicketsPage />
                  : screen === 'profile'
                    ? <ProfilePage />
                    : <FleetDetailPage selectedFleet={selectedFleet} onSelectFleet={setSelectedFleet} onBook={goToSearch} selectedSaleItem={selectedSaleItem} />}
      <PartnerFooter />
      {screen !== 'results' && screen !== 'basket' && screen !== 'booking' && (
        <BottomNav
          currentScreen={screen}
          onBook={() => setScreen('home')}
          onTickets={() => setScreen('tickets')}
          onProfile={() => setScreen('profile')}
        />
      )}
      {menuOpen && (
        <div className="menu-overlay" onClick={() => setMenuOpen(false)}>
          <aside className="menu-drawer" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X /></button>
            <Logo />
            <nav aria-label="All pages">
              <div className="mobile-menu-group">
                <span className="mobile-menu-heading">Explore</span>
                <button type="button" onClick={goToSearch} aria-current={screen === 'home' || screen === 'results' ? 'page' : undefined}>Book Now</button>
                <button type="button" onClick={() => { setScreen('tickets'); setMenuOpen(false) }} aria-current={screen === 'tickets' ? 'page' : undefined}>My Tickets</button>
                <button type="button" onClick={() => { setScreen('profile'); setMenuOpen(false) }} aria-current={screen === 'profile' ? 'page' : undefined}>Profile</button>
                <button type="button" onClick={() => { setScreen('loyalty'); setMenuOpen(false) }} aria-current={screen === 'loyalty' ? 'page' : undefined}>Loyalty Programme</button>
                <button type="button" onClick={() => { setScreen('services'); setMenuOpen(false) }} aria-current={screen === 'services' ? 'page' : undefined}>Services</button>
                <button type="button" onClick={() => { setScreen('contact'); setMenuOpen(false) }} aria-current={screen === 'contact' ? 'page' : undefined}>Contact Us</button>
              </div>
              {(basket.length > 0 || (search.from && search.to)) && <div className="mobile-menu-group">
                <span className="mobile-menu-heading">Your Booking</span>
                {search.from && search.to && <button type="button" onClick={() => { setScreen('results'); setMenuOpen(false) }} aria-current={screen === 'results' ? 'page' : undefined}>Search Results</button>}
                {basket.length > 0 && <button type="button" onClick={() => { setScreen('basket'); setMenuOpen(false) }} aria-current={screen === 'basket' ? 'page' : undefined}>Booking Basket ({basket.length})</button>}
                {basket.length > 0 && <button type="button" onClick={() => { setScreen('booking'); setMenuOpen(false) }} aria-current={screen === 'booking' ? 'page' : undefined}>Passenger Details &amp; Payment</button>}
              </div>}
              <div className="mobile-menu-group mobile-menu-fleet-group">
                <span className="mobile-menu-heading">Fleet &amp; Sales</span>
                {fleetNavigation.map((item) => item.id === 'for-sale'
                  ? <a className="mobile-menu-fleet-link" href="/for-sale/" key={item.id}>{item.name}</a>
                  : <button className="mobile-menu-fleet-link" type="button" key={item.id} onClick={() => chooseFleet(item.id)} aria-current={screen === 'fleet' && selectedFleet === item.id ? 'page' : undefined}>{item.name}</button>)}
              </div>
            </nav>
          </aside>
        </div>
      )}
      {whatsAppHandoff && <WhatsAppHandoffDialog
        handoff={whatsAppHandoff}
        onCancel={() => setWhatsAppHandoff(null)}
        onContinue={() => window.location.assign(`https://wa.me/${WHATSAPP_NUMBER}?text=${whatsAppHandoff.message}`)}
      />}
    </div>
  )
}

function BottomNav({ onBook, onTickets, onProfile, currentScreen }) {
  return (
    <nav className="bottom-nav" aria-label="Account navigation">
      <button type="button" className={currentScreen === 'home' ? 'active' : ''} onClick={onBook}><Ticket size={20} /><span>Book Now</span></button>
      <button type="button" className={currentScreen === 'tickets' ? 'active' : ''} onClick={onTickets}><Ticket size={20} /><span>My Tickets</span></button>
      <button type="button" className={currentScreen === 'profile' ? 'active' : ''} onClick={onProfile}><UserRound size={20} /><span>Profile</span></button>
      <a href={WHATSAPP_URL} target="_blank" rel="noreferrer"><MessageCircle size={20} /><span>Live Chat</span></a>
    </nav>
  )
}

