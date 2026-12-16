/*
 * ============================================================================
 * TripCard — HOW THIS CARD MUST ALWAYS BEHAVE
 * ============================================================================
 *
 * 1. COLLAPSED (default)
 *    - Peach "DIRECT ROUTE" banner on top (only when trip.routeType is direct).
 *    - Row 1: departure city (left) / arrival city (right) + chevron.
 *    - Row 2: departure time ----- [OPERATOR LOGO] ----- arrival time.
 *      The logo is ALWAYS exactly centered in the card, whatever the width of
 *      the time labels (see .trip-timeline: 3-column grid 1fr / auto / 1fr).
 *    - Row 3: departure date (left) / arrival date (right).
 *    - Footer: "Duration: 8h 10m" (left) and "Select From R780 (>)" (right,
 *      orange circle). Footer is shown ONLY while collapsed.
 *    - Clicking anywhere on that top block expands the card.
 *
 * 2. EXPANDED (after clicking the card)
 *    - The "Select From" footer disappears and the details appear:
 *      Route line (+ magnifier), Departure / Arrival with Maps buttons,
 *      optional legs, the three fare boxes (Full Flexi, Flexi, Saver),
 *      then footer: "Duration" (left) + "Bus Features (i)" (right).
 *    - Clicking the top block again collapses it.
 *
 * 3. FARE BOXES (expanded only)
 *    - Each box is a BUTTON. Clicking Full Flexi / Flexi / Saver opens the
 *      FARE DIALOG for that fare. It does NOT go to the next page yet.it should be avaible no matter what
 *
 * 4. FARE DIALOG (modal)
 *    - Header: fare name (left, fare colour), price (centre, fare colour),
 *      round X close button (right).
 *    - Six rows, each = round icon + one line of text:
 *        transfers / cancellation % before departure / 100% after departure /
 *        bags / discounts / seat selection.
 *    - Big "Select & Continue" button in the fare colour.
 *      Only THIS button continues: it calls onSelectFare(trip, fareClass).
 *    - Closes with the X, the Escape key, or a click on the dark backdrop.
 *    - Colours: Full Flexi purple #7565e8, Flexi blue #2b98f0, Saver pink #ff22b0.
 *
 * 5. LOGOS
 *    - One logo per operator, always centred between the two time labels.
 *      The logo image already contains the name, so no extra text beside it.
 *      Mainliner, Mainliner Express, Big Sky Intercity, Intercape.
 *    - Logo is chosen from the coach name (see logoFor). Put the images in
 *      /public/assets/logos/ with the file names used in OPERATOR_LOGOS.
 *    - Unknown coach name: show the coach name as plain text, centred.
 *
 * 6. PROPS
 *    - trip, passengers, onSelectFare(trip, fareClass) -> parent goes to
 *      seat selection / passenger details.
 * ============================================================================
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Armchair,
  ArrowLeftRight,
  BusFront,
  Briefcase,
  ChevronDown,
  ChevronRight,
  MapPin,
  Percent,
  X,
  ZoomIn,
} from 'lucide-react'
import { money, resultTime } from '../utils/formatters'
import './TripCard.css'

/* Fare tone from the data -> CSS class (colour theme). */
const fareClassNames = {
  purple: 'full',
  blue: 'flexi',
  pink: 'saver',
}

/* Fare rules shown in the dialog. Change numbers here, not in the markup. */
const FARE_RULES = {
  full: { transferHours: 12, cancelPct: 10, bagKg: 25, discounts: true, seats: true },
  flexi: { transferHours: 24, cancelPct: 15, bagKg: 20, discounts: true, seats: true },
  saver: { transferHours: 48, cancelPct: 25, bagKg: 15, discounts: false, seats: false },
}

/* Logo files. Rename to match your /public/assets/logos folder. */
const OPERATOR_LOGOS = {
  mainliner: '/assets/logos/mainliner.svg',
  'mainliner-express': '/assets/logos/sleepliner.svg',
  bigsky: '/assets/logos/bigsky-intercity.svg',
  intercape: '/assets/intercape-logo.png',
}

function logoFor(coach = '') {
  const name = coach.toLowerCase()
  if (name.includes('sleepliner') || name.includes('express')) return { src: OPERATOR_LOGOS['mainliner-express'], alt: 'Sleepliner' }
  if (name.includes('mainliner')) return { src: OPERATOR_LOGOS.mainliner, alt: 'Mainliner' }
  if (name.includes('big sky') || name.includes('bigsky')) return { src: OPERATOR_LOGOS.bigsky, alt: 'Big Sky Intercity' }
  if (name.includes('intercape')) return { src: OPERATOR_LOGOS.intercape, alt: 'Intercape' }
  return null
}

function tripDate(value) {
  const [year, month, day] = value.split('-').map(Number)
  return new Intl.DateTimeFormat('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day))
}

function timelineTime(day, value) {
  const hour = Number(value.slice(0, 2))
  return `${day} ${value}${hour >= 12 ? 'pm' : 'am'}`
}

function mapsSearchUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
}

function mapsDirectionsUrl(from, to) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`
}

/* Centred operator logo (image only). Falls back to the coach name as text. */
function OperatorLogo({ coach }) {
  const logo = logoFor(coach)
  return (
    <span className="operator-block">
      {logo
        ? <img className="operator" src={logo.src} alt={logo.alt} />
        : <span className="trip-coach-name">{coach}</span>}
    </span>
  )
}

/* Fare box. A BUTTON: click opens the dialog for this fare. */
function FareClass({ fareClass, passengers, onOpen }) {
  const fareClassName = fareClassNames[fareClass.tone]

  return (
    <button type="button" className={`fare ${fareClassName}`} onClick={() => onOpen(fareClass)}>
      <strong>{money(fareClass.price * passengers)}</strong>
      <span><i className="info">i</i> {fareClass.name}</span>
    </button>
  )
}

/* Modal with the fare rules. Rendered in a portal so card overflow never clips it. */
function FareDialog({ fareClass, passengers, onClose, onContinue }) {
  const tone = fareClassNames[fareClass.tone]
  const rules = FARE_RULES[tone]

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

  const rows = [
    {
      icon: <ArrowLeftRight size={20} aria-hidden="true" />,
      text: `Unlimited transfers are permitted, as long as they are done at least ${rules.transferHours} hours before departure (difference in fare may be payable).`,
    },
    {
      icon: <b>{rules.cancelPct}%</b>,
      text: `${rules.cancelPct}% cancellation fee for cancelling before departure (cancellation must take place ${rules.transferHours} hours or more before departure).`,
    },
    {
      icon: <b>100%</b>,
      text: `100% cancellation fee for cancelling or transferring after departure (and in the ${rules.transferHours} hours before departure).`,
    },
    {
      icon: <Briefcase size={20} aria-hidden="true" />,
      text: `2 bags up to ${rules.bagKg}kg free of charge.`,
    },
    {
      icon: <Percent size={20} aria-hidden="true" />,
      text: rules.discounts ? 'Discounts available for qualifying passengers.' : 'No Discounts Available.',
    },
    {
      icon: <Armchair size={20} aria-hidden="true" />,
      text: rules.seats ? 'Seat selection is available on certain routes.' : 'Seat selection not available.',
    },
  ]

  return createPortal(
    <div className="fare-dialog-backdrop" onClick={onClose}>
      <div
        className={`fare-dialog ${tone}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${fareClass.name} fare`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="fare-dialog-head">
          <h2>{fareClass.name}</h2>
          <strong>{money(fareClass.price * passengers)}</strong>
          <button type="button" className="fare-dialog-close" aria-label="Close" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <ul className="fare-dialog-rules">
          {rows.map((row) => (
            <li key={row.text}>
              <span className="rule-icon">{row.icon}</span>
              <span>{row.text}</span>
            </li>
          ))}
        </ul>

        <button type="button" className="fare-dialog-continue" onClick={onContinue}>
          Select &amp; Continue
        </button>
      </div>
    </div>,
    document.body,
  )
}

function TripStop({ type, address }) {
  const Icon = type === 'departure' ? BusFront : MapPin
  const label = type === 'departure' ? 'Departure:' : 'Arrival:'

  return (
    <li>
      <span className="stop-icon"><Icon size={18} aria-hidden="true" /></span>
      <div>
        <b>{label}</b>
        <address>{address}</address>
      </div>
      <a className="maps" href={mapsSearchUrl(address)} target="_blank" rel="noreferrer">Maps</a>
    </li>
  )
}

export default function TripCard({ trip, passengers, onSelectFare }) {
  const [open, setOpen] = useState(false)
  const [activeFare, setActiveFare] = useState(null) // fare shown in the dialog
  const departureStop = trip.departureStop || trip.departureCity
  const arrivalStop = trip.arrivalStop || trip.arrivalCity
  const isDirect = trip.routeType?.toUpperCase() === 'DIRECT ROUTE'
  const fareClasses = trip.available || trip.estimated ? trip.fareClasses.filter((fareClass) => (
    fareClass.price !== null && fareClass.price !== undefined
  )) : []
  const canSelect = (trip.available || trip.estimated) && trip.price !== null && trip.price !== undefined

  function continueWithFare() {
    onSelectFare?.(trip, activeFare)
    setActiveFare(null)
  }

  return (
    <article className={`trip-card${trip.available ? '' : ' unavailable'}`}>
      {isDirect && (
        <div className="trip-banner">
          <span className="info">i</span>
          {trip.routeType}
        </div>
      )}

      {/* Click this whole block to expand / collapse. */}
      <button
        className="trip-card-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={`trip-details-${trip.id}`}
        onClick={() => setOpen((value) => !value)}
      >
        <div className="trip-cities">
          <span>{trip.departureCity}</span>
          <span>{trip.arrivalCity}</span>
          <ChevronDown className={open ? 'trip-toggle-icon open' : 'trip-toggle-icon'} size={17} aria-hidden="true" />
        </div>

        {/* 3-column grid: logo is centred regardless of time label widths. */}
        <div className="trip-timeline">
          <div className="timeline-side start">
            <span className="time">{timelineTime(trip.departureDayLabel, trip.departureTime)}</span>
            <span className="line" />
          </div>
          <OperatorLogo coach={trip.coach} />
          <div className="timeline-side end">
            <span className="line" />
            <span className="time">{timelineTime(trip.arrivalDayLabel, trip.arrivalTime)}</span>
          </div>
        </div>

        <div className="trip-dates">
          <span>{tripDate(trip.departureDate)}</span>
          <span>{tripDate(trip.arrivalDate)}</span>
        </div>

        {!trip.available && <span className="trip-availability">{trip.availabilityLabel}</span>}

        {/* Collapsed-only footer: duration + "Select From" price. */}
        {!open && (
          <div className="trip-footer trip-footer--summary">
            <span>Duration: {trip.duration}</span>
            {canSelect && (
              <span className="trip-select">
                Select From <strong>{money(trip.price)}</strong>
                <span className="trip-select-btn"><ChevronRight size={16} aria-hidden="true" /></span>
              </span>
            )}
          </div>
        )}
      </button>

      {open && (
        <div className="trip-details" id={`trip-details-${trip.id}`}>
          <div className="trip-route">
            <p><strong>Route:</strong> {trip.routeDescription || `${trip.departureCity} to ${trip.arrivalCity}`}</p>
            <a
              className="zoom"
              href={mapsDirectionsUrl(departureStop, arrivalStop)}
              aria-label="View route on map"
              target="_blank"
              rel="noreferrer"
            >
              <ZoomIn size={18} aria-hidden="true" />
            </a>
          </div>

          <ul className="trip-stops">
            <TripStop type="departure" address={departureStop} />
            <TripStop type="arrival" address={arrivalStop} />
          </ul>

          {trip.legs.length > 0 && (
            <div className="trip-legs">
              {trip.legs.map((leg, index) => {
                const previousLeg = trip.legs[index - 1]
                return (
                  <div className="trip-leg-group" key={`${leg.from}-${leg.to}-${leg.departureTime}`}>
                    {previousLeg && (
                      <div className="trip-changeover">
                        <strong>Change over</strong>
                        <span>{resultTime(previousLeg.arrivalTime)} ({tripDate(previousLeg.arrivalDate)}) – {resultTime(leg.departureTime)} ({tripDate(leg.departureDate)})</span>
                        <small>{leg.departureStop || leg.from}</small>
                      </div>
                    )}
                    <div className="trip-leg">
                      <span>Leg {index + 1}</span>
                      <strong>{leg.from} → {leg.to}</strong>
                      <span>{resultTime(leg.departureTime)} {tripDate(leg.departureDate)} – {resultTime(leg.arrivalTime)} {tripDate(leg.arrivalDate)}</span>
                      <OperatorLogo coach={leg.coach} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {fareClasses.length > 0 && (
            <div className="trip-fares">
              {fareClasses.map((fareClass) => (
                <FareClass
                  key={fareClass.name}
                  fareClass={fareClass}
                  passengers={passengers}
                  onOpen={setActiveFare}
                />
              ))}
            </div>
          )}

          <footer className="trip-footer">
            <span>
              {trip.available && fareClasses.length === 0 && <>From {money(trip.price)} · </>}
              Duration: {trip.duration}
            </span>
            {trip.busFeatures?.length > 0 && (
              <span className="trip-features">Bus Features <i className="info">i</i></span>
            )}
          </footer>
        </div>
      )}

      {activeFare && (
        <FareDialog
          fareClass={activeFare}
          passengers={passengers}
          onClose={() => setActiveFare(null)}
          onContinue={continueWithFare}
        />
      )}
    </article>
  )
}
