#!/usr/bin/env python3
"""
Build the Intercape JSON data store from the scraped spreadsheets.

    python scripts/build_store.py \
        --in intercape_trips_detailed.xlsx intercape_trips_part2.xlsx \
        --out public/data

Re-run any time new spreadsheets arrive. Output is deterministic (except
manifest.generatedAt), so diffs in git show only real data changes.

What it does
  1. Reads every "Trips" sheet (one row = one trip seen in one scrape query).
  2. De-duplicates: the same departure is returned by several query dates.
     For each departure we keep the rows from the MOST RECENT query date.
  3. Normalises: ISO local datetimes, integer rand prices, slug ids,
     and splits shared things (cities, stations, routes) into their own files.
  4. Writes one trips file per origin->destination pair + search index + bundle.
  5. Validates referential integrity before finishing.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import pandas as pd

SCHEMA_VERSION = 1
TIMEZONE = "Africa/Johannesburg"
CURRENCY = "ZAR"

# ----------------------------------------------------------------------------
# Editable knowledge (not in the spreadsheets)
# ----------------------------------------------------------------------------
# City renames: the same place under two names. The first is the canonical id
# used in the data, the second is kept as a search alias.
ALIASES = {
    "Port Elizabeth": ["Gqeberha", "Port Elizabeth (Gqeberha)", "Port Elizabeth Cape"],
    "Grahamstown": ["Makhanda", "Grahamstown (Makhanda)"],
    "Nelspruit": ["Mbombela", "Nelspruit (Mbombela)", "Nelspruit Evening"],
    "Phalaborwa": ["Phalaborwa Astron", "Phalaborwa Engen", "Phalaborwa Police Station"],
    "Pretoria": ["Tshwane", "Pretoria (Tshwane)"],
    "Queenstown": ["Komani", "Queenstown (Komani)", "Queenstown Office"],
    "Uitenhage": ["Kariega", "Uitenhage (Kariega)"],
    "Parys": ["Paris (Parys)"],
    "East London": ["East London Depot", "East London Station"],
    "George": ["George Station"],
    "Kimberley": ["Kimberley CBD", "Kimberley Shell"],
    "Matatiele": ["Matatiele Depot"],
    "Maputo": ["Maputo Trop"],
    "Middelburg (Mpumalanga)": ["Middelburg Mall"],
    "Polokwane": ["Polokwane Mall", "Polokwane Savannah"],
    "Rosh Pinah": ["Rosh Pinah Bus Stop"],
    "Rundu": ["Rundu Engen Truck Stop", "Rundu Intercape Office"],
    "Oshakati": ["Oshakati Open Market"],
    "Walvis Bay": ["Walvis Bay Puma", "Walvis Bay Shell"],
    "Swakopmund": ["Swakopmund Intercape"],
    "Soweto": ["Soweto Market"],
    "Windhoek": ["Windhoek (WHK)"],
}

REFERENCE_CITY_CANON = {
    alias: canonical for canonical, aliases in ALIASES.items() for alias in aliases
}
REFERENCE_CITY_CANON.update({"LÃ¼deritz": "Lüderitz", "L�deritz": "Lüderitz"})

# The sheets have NO operator/brand column (bus_type is empty). Brand is
# INFERRED from the route name: "Express ..." -> Mainliner Express, everything
# else -> Mainliner. Put corrections here, keyed by routeId, e.g.
#   "pretoria-to-durban-via-ladysmith": "big-sky-intercity"
OPERATOR_OVERRIDES = {}

OPERATORS = [
    {"id": "mainliner", "name": "Mainliner", "group": "Intercape",
     "logo": "/assets/logos/mainliner.svg"},
    {"id": "mainliner-express", "name": "Mainliner Express", "group": "Intercape",
     "logo": "/assets/logos/sleepliner.svg"},
    {"id": "big-sky-intercity", "name": "Big Sky Intercity", "group": "Intercape",
     "logo": "/assets/logos/bigsky-intercity.svg"},
    {"id": "intercape", "name": "Intercape", "group": "Intercape",
     "logo": "/assets/intercape-logo.png"},
]

# Fare products, taken from the fare dialogs in the design screenshots.
FARES = [
    {"id": "fullFlexi", "label": "Full Flexi", "tone": "purple", "color": "#7565e8", "tint": "#e4e1fd",
     "rules": {"transferHours": 12, "cancelBeforePct": 10, "cancelAfterPct": 100,
               "bags": 2, "bagKg": 25, "discounts": True, "seatSelection": "certain-routes"}},
    {"id": "flexi", "label": "Flexi", "tone": "blue", "color": "#2b98f0", "tint": "#d5eafd",
     "rules": {"transferHours": 24, "cancelBeforePct": 15, "cancelAfterPct": 100,
               "bags": 2, "bagKg": 20, "discounts": True, "seatSelection": "certain-routes"}},
    {"id": "saver", "name": None, "label": "Saver", "tone": "pink", "color": "#ff22b0", "tint": "#ffd5ee",
     "rules": {"transferHours": 48, "cancelBeforePct": 25, "cancelAfterPct": 100,
               "bags": 2, "bagKg": 15, "discounts": False, "seatSelection": "none"}},
]
for _f in FARES:
    _f.pop("name", None)

PRICE_COLS = {"fullFlexi": "full_flexi_price", "flexi": "flexi_price", "saver": "saver_price"}


# ----------------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------------
def slug(text):
    text = text.lower().replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def parse_date(text):
    return datetime.strptime(text, "%d %b %Y")


def parse_clock(text):
    """'Wed 13:00pm' -> (13, 0). The sheets use 24h hours with a stray am/pm."""
    m = re.match(r"^(?:\w{3} )?(\d{2}):(\d{2})(?:am|pm)$", text)
    if not m:
        raise ValueError(f"Unrecognised time: {text!r}")
    return int(m.group(1)), int(m.group(2))


def iso_local(date_text, clock_text):
    hh, mm = parse_clock(clock_text)
    d = parse_date(date_text) + timedelta(hours=hh, minutes=mm)
    return d.strftime("%Y-%m-%dT%H:%M")


def parse_duration(text):
    h, m = re.match(r"^(\d+)h (\d+)m$", text).groups()
    return int(h) * 60 + int(m)


def to_int(value):
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    return int(float(value))


def parse_route(name):
    tier, rest = "standard", name
    if name.startswith("Express "):
        tier, rest = "express", name[len("Express "):]
    elif name.startswith("Night "):
        tier, rest = "night", name[len("Night "):]
    m = re.match(r"^(.+?) to (.+?)(?: via (.+))?$", rest)
    if not m:
        raise ValueError(f"Unrecognised route name: {name!r}")
    origin, terminus, via = m.groups()
    return {
        "id": slug(name),
        "name": name,
        "lineName": rest,              # name without Express/Night prefix, used on the card
        "serviceTier": tier,           # standard | express | night
        "lineOrigin": origin,
        "lineDestination": terminus,
        "via": via.split(" and ") if via else [],
    }


def write_json(path, data, indent=2):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=indent)
        fh.write("\n")


def write_trip_file(path, envelope, trips):
    """One trip per line: compact files that still diff nicely."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    head = json.dumps(envelope, ensure_ascii=False)[:-1]  # drop closing brace
    lines = [json.dumps(t, ensure_ascii=False, separators=(",", ":")) for t in trips]
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(head + ',"trips":[\n  ' + ",\n  ".join(lines) + "\n]}\n")


# ----------------------------------------------------------------------------
# Load
# ----------------------------------------------------------------------------
def load_trips(paths):
    frames, sources = [], []
    for p in paths:
        df = pd.read_excel(p, sheet_name="Trips", dtype=str)
        df["_source"] = os.path.basename(p)
        frames.append(df)
        sources.append({"file": os.path.basename(p), "tripRows": len(df)})
    return pd.concat(frames, ignore_index=True), sources


def load_reference_cards(path):
    """Read named, priced trip examples transcribed in src/data/md.md."""
    if not os.path.isfile(path):
        return [], []
    with open(path, encoding="utf-8") as fh:
        content = fh.read()

    cards = []
    skipped = 0
    for block in content.split("DIRECT ROUTE")[1:]:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if len(lines) < 2:
            skipped += 1
            continue
        cities = lines[:2]
        route_match = re.search(r"Route:\s*\r?\n([^\r\n]+)", block)
        times = re.findall(r"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\d{2}:\d{2}(?:am|pm)", block)
        dates = re.findall(r"\d{1,2} [A-Z][a-z]{2} 20\d{2}", block)
        fares = {}
        labels = {"Full Flexi": "fullFlexi", "Flexi": "flexi", "Saver": "saver"}
        for amount, label in re.findall(r"R(\d+)\s*\r?\n\s*(Full Flexi|Flexi|Saver)", block):
            fares[labels[label]] = int(amount)
        if not route_match or len(times) < 2 or len(dates) < 2 or set(fares) != set(PRICE_COLS):
            skipped += 1
            continue

        departure_at = iso_local(dates[0], times[0])
        arrival_at = iso_local(dates[1], times[1])
        duration_match = re.search(r"Duration:\s*(\d+h \d+m)", block)
        duration = parse_duration(duration_match.group(1)) if duration_match else int(
            (datetime.fromisoformat(arrival_at) - datetime.fromisoformat(departure_at)).total_seconds() // 60
        )
        departure_location = re.search(r"Departure:\s*\r?\n([^\r\n]+)", block)
        arrival_location = re.search(r"Arrival:\s*\r?\n([^\r\n]+)", block)
        cards.append({
            "origin": cities[0], "destination": cities[1],
            "routeName": route_match.group(1).strip(),
            "departureAt": departure_at, "arrivalAt": arrival_at,
            "durationMin": duration, "fares": fares,
            "departureLocation": departure_location.group(1).strip() if departure_location else "",
            "arrivalLocation": arrival_location.group(1).strip() if arrival_location else "",
        })
    # Saver-only corrections transcribed from collapsed "Select From" cards.
    # These records identify the exact trip without implying unavailable fare
    # classes. Format is documented in src/data/md.md.
    for block in re.split(r"(?m)^FARE OVERRIDE\s*$", content)[1:]:
        fields = {}
        for key, value in re.findall(r"^\s*(Pair|Departure|Arrival|Route|Full Flexi|Flexi|Saver):\s*(.*?)\s*$", block, re.M):
            fields[key] = value
        required = {"Pair", "Departure", "Arrival", "Route"}
        if not required.issubset(fields) or not any(k in fields for k in ("Full Flexi", "Flexi", "Saver")):
            continue
        origin, destination = re.split(r"\s+to\s+", fields["Pair"], maxsplit=1)
        departure_at = iso_local(*re.match(r"(\d{1,2} [A-Z][a-z]{2} 20\d{2})\s+(\d{2}:\d{2}(?:am|pm))", fields["Departure"]).groups())
        arrival_at = iso_local(*re.match(r"(\d{1,2} [A-Z][a-z]{2} 20\d{2})\s+(\d{2}:\d{2}(?:am|pm))", fields["Arrival"]).groups())
        fares = {"fullFlexi": int(fields["Full Flexi"]) if "Full Flexi" in fields else None,
                 "flexi": int(fields["Flexi"]) if "Flexi" in fields else None,
                 "saver": int(fields["Saver"]) if "Saver" in fields else None}
        duration = int((datetime.fromisoformat(arrival_at) - datetime.fromisoformat(departure_at)).total_seconds() // 60)
        cards.append({"origin": origin.strip(), "destination": destination.strip(),
                      "routeName": fields["Route"], "departureAt": departure_at,
                      "arrivalAt": arrival_at, "durationMin": duration, "fares": fares,
                      "departureLocation": "", "arrivalLocation": ""})
    return cards, [{"file": os.path.basename(path), "tripRows": len(cards), "skippedCards": skipped}]


def load_place_catalog(path):
    """Read the user-supplied place list, preserving names as searchable aliases."""
    if not os.path.isfile(path):
        return [], []
    places = []
    with open(path, encoding="utf-8-sig") as fh:
        for line in fh:
            match = re.match(r"^\s*\d+\.\s*(.*?)\s*$", line)
            if match and match.group(1):
                places.append(match.group(1).replace("LÃ¼deritz", "Lüderitz").replace("L�deritz", "Lüderitz"))
    return places, [{"file": os.path.basename(path), "placeNames": len(places)}]


def load_gaps(paths):
    """Pairs the scraper queried that returned zero trips (from Summary sheets)."""
    gaps = {}
    for p in paths:
        s = pd.read_excel(p, sheet_name="Summary", header=None, dtype=str)
        for a, b in zip(s[0], s[1]):
            if not isinstance(a, str) or " → " not in a or not isinstance(b, str):
                continue
            if not b.strip().startswith("0"):
                continue
            m = re.match(r"^(.+?) → (.+?)(?: \((\d{8})\))?$", a)
            if not m:
                continue
            o, d, qd = m.groups()
            entry = gaps.setdefault((o, d), {"origin": o, "destination": d, "queryDates": set(), "allDates": False})
            if qd:
                entry["queryDates"].add(f"{qd[:4]}-{qd[4:6]}-{qd[6:]}")
            if "all dates" in b:
                entry["allDates"] = True
    out = []
    for e in sorted(gaps.values(), key=lambda x: (x["origin"], x["destination"])):
        out.append({"origin": e["origin"], "destination": e["destination"],
                    "allDates": e["allDates"], "queryDates": sorted(e["queryDates"])})
    return out


# ----------------------------------------------------------------------------
# Build
# ----------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inputs", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--reference-md", default=os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "md.md")))
    ap.add_argument("--locations", default=os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "reference", "places.txt")))
    args = ap.parse_args()

    raw, sources = load_trips(args.inputs)
    reference_cards, reference_source = load_reference_cards(args.reference_md)
    sources.extend(reference_source)
    catalog_places, catalog_source = load_place_catalog(args.locations)
    sources.extend(catalog_source)
    gaps_raw = load_gaps(args.inputs)

    # ---- cities & stations (1 city = 1 station in this dataset) ------------
    alias_to_canon = {a: c for c, al in ALIASES.items() for a in al}
    alias_to_canon.update(REFERENCE_CITY_CANON)
    trip_city_names = {
        alias_to_canon.get(name, name)
        for name in set(raw.query_origin) | set(raw.query_destination)
    }
    trip_city_names.update(alias_to_canon.get(card[side], card[side])
                           for card in reference_cards for side in ("origin", "destination"))
    city_names = set(trip_city_names)
    city_names.update(alias_to_canon.get(name, name) for name in catalog_places)
    station_of = {}
    for r in raw[["query_origin", "departure_location"]].drop_duplicates().itertuples(index=False):
        station_of[alias_to_canon.get(r.query_origin, r.query_origin)] = r.departure_location
    for r in raw[["query_destination", "arrival_location"]].drop_duplicates().itertuples(index=False):
        station_of.setdefault(alias_to_canon.get(r.query_destination, r.query_destination), r.arrival_location)

    for card in reference_cards:
        origin = alias_to_canon.get(card["origin"], card["origin"])
        destination = alias_to_canon.get(card["destination"], card["destination"])
        if card["departureLocation"]:
            station_of.setdefault(origin, card["departureLocation"])
        if card["arrivalLocation"]:
            station_of.setdefault(destination, card["arrivalLocation"])
    city_names = sorted(city_names)
    cities, stations = {}, {}
    for name in city_names:
        cid = slug(name)
        sid = f"{cid}-stop" if name in station_of else None
        cities[cid] = {"id": cid, "name": name, "aliases": sorted(set(ALIASES.get(name, []))),
                       "stationId": sid, "hasTrips": name in trip_city_names}
        if sid:
            stations[sid] = {"id": sid, "cityId": cid, "address": station_of[name]}

    def city_id(name):
        name = alias_to_canon.get(name, name)
        cid = slug(name)
        if cid not in cities:  # queried but never returned any trip
            cities[cid] = {"id": cid, "name": name, "aliases": sorted(set(ALIASES.get(name, []))),
                           "stationId": None, "hasTrips": False}
        return cid

    # ---- routes & operators ------------------------------------------------
    routes = {}
    route_names = set(raw.route_name.unique()) | {card["routeName"] for card in reference_cards}
    for name in sorted(route_names):
        r = parse_route(name)
        r["operatorId"] = OPERATOR_OVERRIDES.get(
            r["id"], "mainliner-express" if r["serviceTier"] == "express" else "mainliner")
        r["operatorSource"] = "override" if r["id"] in OPERATOR_OVERRIDES else "inferred"
        routes[r["id"]] = r

    # ---- de-duplicate trips: keep latest query date per departure ----------
    key_cols = ["query_origin", "query_destination", "route_name", "departure_date",
                "departure_time", "arrival_date", "arrival_time",
                "departure_location", "arrival_location", "duration"]
    raw["direct_route"] = raw["direct_route"].map({"True": True, "False": False})
    trips_by_pair = defaultdict(list)
    dup_rows_dropped = 0
    for key, grp in raw.groupby(key_cols, sort=True):
        latest = grp.query_date.max()
        snap = grp[grp.query_date == latest]
        dup_rows_dropped += len(grp) - len(snap)
        rows = sorted(snap.itertuples(index=False),
                      key=lambda r: tuple(to_int(getattr(r, c)) or 0 for c in PRICE_COLS.values()))
        for n, r in enumerate(rows, start=1):
            o, d = city_id(r.query_origin), city_id(r.query_destination)
            fares = {k: to_int(getattr(r, c)) for k, c in PRICE_COLS.items()}
            priced = all(v is not None for v in fares.values())
            dep = iso_local(r.departure_date, r.departure_time)
            arr = iso_local(r.arrival_date, r.arrival_time)
            rid = slug(r.route_name)
            pair = f"{o}__{d}"
            compact = lambda iso: iso.replace('-', '').replace(':', '').replace('T', '')
            # departure + arrival clock: two coaches can leave together and arrive apart
            tid = f"{pair}__{compact(dep)}-{compact(arr)[-4:]}__{rid}"
            if n > 1:
                tid += f"__{n}"
            trips_by_pair[pair].append({
                "id": tid,
                "routeId": rid,
                "departureAt": dep,
                "arrivalAt": arr,
                "durationMin": parse_duration(r.duration),
                "direct": bool(r.direct_route),
                "status": "priced" if priced else "unpriced",
                "fares": fares if priced else None,
                "lowestFare": min(fares.values()) if priced else None,
                "asOf": f"{latest[:4]}-{latest[4:6]}-{latest[6:]}",
            })

    # md.md contains hand-captured Intercape result cards. Keep their exact
    # local times and Rand fare classes as dated evidence. Merge into matching
    # spreadsheet departures; add a record only when that trip is absent.
    reference_rows_added = 0
    reference_fares_applied = 0
    for card in reference_cards:
        origin = alias_to_canon.get(card["origin"], card["origin"])
        destination = alias_to_canon.get(card["destination"], card["destination"])
        origin_id, destination_id = slug(origin), slug(destination)
        route_id = slug(card["routeName"])
        pair_id = f"{origin_id}__{destination_id}"
        matching = [trip for trip in trips_by_pair.get(pair_id, [])
                    if (trip["routeId"] == route_id
                        or set(trip["routeId"].split("-")) == set(route_id.split("-")))
                    and trip["departureAt"] == card["departureAt"]
                    and trip["arrivalAt"] == card["arrivalAt"]]
        if matching:
            exact = next((trip for trip in matching if all(
                trip.get("fares", {}).get(key) == value for key, value in card["fares"].items() if value is not None
            ) and card["fares"] == trip.get("fares")), None)
            if exact:
                continue
            # Apply a reference fare to a source row at most once. Separate
            # coaches can share the same route and times while selling at
            # different prices, so later reference cards must not overwrite
            # the correction already applied to an earlier coach.
            is_partial = any(value is None for value in card["fares"].values())
            target = min((trip for trip in matching if is_partial or trip.get("fareSource") != "md.md"), key=lambda trip: sum(
                abs((trip.get("fares") or {}).get(key, 0) - value)
                for key, value in card["fares"].items() if value is not None
            ), default=None)
            if target:
                supplied = {k: v for k, v in card["fares"].items() if v is not None}
                # A collapsed Intercape card exposes only its starting fare.
                # Keep the displayed starting price consistent across fare
                # choices instead of leaving an older, cheaper class visible.
                if set(supplied) == {"saver"}:
                    supplied = {key: supplied["saver"] for key in PRICE_COLS}
                target["fares"] = {**(target.get("fares") or {}), **supplied}
                target["lowestFare"] = min(target["fares"].values())
                target["status"] = "priced"
                target["asOf"] = card["departureAt"][:10]
                target["fareSource"] = "md.md"
                reference_fares_applied += 1
                continue

        # A partial fare correction must never create a new trip with missing
        # class prices. If its exact source departure is absent, leave it out
        # so the build summary exposes the unmatched source card.
        if any(value is None for value in card["fares"].values()):
            continue

        fares = card["fares"]
        trip_stamp = card["departureAt"].replace("-", "").replace(":", "").replace("T", "")
        arrival_clock = card["arrivalAt"][-5:].replace(":", "")
        trips_by_pair[pair_id].append({
            "id": f"{pair_id}__{trip_stamp}-{arrival_clock}__{route_id}__md",
            "routeId": route_id,
            "departureAt": card["departureAt"], "arrivalAt": card["arrivalAt"],
            "durationMin": card["durationMin"], "direct": True,
            "status": "priced", "fares": fares, "lowestFare": min(fares.values()),
            "asOf": card["departureAt"][:10], "fareSource": "md.md",
        })
        reference_rows_added += 1

    for pair in trips_by_pair:
        trips_by_pair[pair].sort(key=lambda t: (t["departureAt"], t["lowestFare"] or 10**9, t["id"]))

    # Some source queries return only a segment of a named through-route. Join
    # contiguous segments with the same route ID so the full line endpoints are
    # searchable too (for example Durban -> Bloemfontein -> Pretoria).
    route_edges = defaultdict(list)
    for pair, trips in trips_by_pair.items():
        origin_id, destination_id = pair.split("__")
        for trip in trips:
            route_edges[trip["routeId"]].append({
                "originId": origin_id,
                "destinationId": destination_id,
                "trip": trip,
            })

    expanded_pair_count = 0
    expanded_trip_count = 0
    for route_id, route in routes.items():
        origin_name = alias_to_canon.get(route["lineOrigin"], route["lineOrigin"])
        destination_name = alias_to_canon.get(route["lineDestination"], route["lineDestination"])
        origin_id, destination_id = slug(origin_name), slug(destination_name)
        if (origin_id == destination_id or origin_id not in cities or destination_id not in cities
                or not cities[origin_id]["stationId"] or not cities[destination_id]["stationId"]):
            continue
        starts = [edge for edge in route_edges[route_id] if edge["originId"] == origin_id]
        if not starts:
            continue

        pair_id = f"{origin_id}__{destination_id}"
        existing = trips_by_pair.get(pair_id, [])
        existing_keys = {(trip["routeId"], trip["departureAt"], trip["arrivalAt"]) for trip in existing}
        edge_index = defaultdict(list)
        for edge in route_edges[route_id]:
            edge_index[edge["originId"]].append(edge)

        generated = []
        def extend(path, visited):
            if len(generated) >= 500:
                return
            last = path[-1]
            if last["destinationId"] == destination_id:
                first_trip, last_trip = path[0]["trip"], last["trip"]
                departure_at, arrival_at = first_trip["departureAt"], last_trip["arrivalAt"]
                key = (route_id, departure_at, arrival_at)
                if key in existing_keys:
                    return
                fares = None
                priced_segments = [edge["trip"]["fares"] for edge in path]
                if all(segment is not None for segment in priced_segments):
                    fares = {name: sum(segment[name] for segment in priced_segments) for name in PRICE_COLS}
                duration_min = int((datetime.fromisoformat(arrival_at) - datetime.fromisoformat(departure_at)).total_seconds() // 60)
                generated.append({
                    "id": "", "routeId": route_id,
                    "departureAt": departure_at, "arrivalAt": arrival_at,
                    "durationMin": duration_min,
                    "direct": all(edge["trip"]["direct"] for edge in path),
                    "status": "priced" if fares is not None else "unpriced",
                    "fares": fares,
                    "lowestFare": min(fares.values()) if fares else None,
                    "asOf": max(edge["trip"]["asOf"] for edge in path),
                })
                existing_keys.add(key)
                return
            if len(path) >= 8:
                return
            arrival = datetime.fromisoformat(last["trip"]["arrivalAt"])
            for next_edge in edge_index[last["destinationId"]]:
                if next_edge["destinationId"] in visited:
                    continue
                departure = datetime.fromisoformat(next_edge["trip"]["departureAt"])
                connection_min = int((departure - arrival).total_seconds() // 60)
                if 0 <= connection_min <= 90:
                    extend(path + [next_edge], visited | {next_edge["destinationId"]})

        for start in starts:
            extend([start], {origin_id})

        if generated:
            if pair_id not in trips_by_pair:
                expanded_pair_count += 1
            for index, trip in enumerate(generated, start=1):
                departure = trip["departureAt"].replace("-", "").replace(":", "").replace("T", "")
                arrival_clock = trip["arrivalAt"][-5:].replace(":", "")
                trip["id"] = f"{pair_id}__{departure}-{arrival_clock}__{route_id}__stitched{index}"
                trips_by_pair[pair_id].append(trip)
                expanded_trip_count += 1

    for pair in trips_by_pair:
        trips_by_pair[pair].sort(key=lambda t: (t["departureAt"], t["lowestFare"] or 10**9, t["id"]))

    # Keep route-specific fare bands derived from observed Rand prices. These
    # profiles guide date generation without copying prices between bus lines.
    route_fares = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    route_durations = defaultdict(lambda: defaultdict(list))
    for pair_id, trips in trips_by_pair.items():
        for trip in trips:
            route_durations[trip["routeId"]][pair_id].append(trip["durationMin"])
            for fare_class, amount in (trip.get("fares") or {}).items():
                if amount is not None:
                    route_fares[trip["routeId"]][pair_id][fare_class].append(amount)
    for route_id, route in routes.items():
        pair_profiles = {}
        duration_profiles = {}
        for pair_id, samples in sorted(route_fares.get(route_id, {}).items()):
            pair_profiles[pair_id] = {
                "currency": CURRENCY,
                "sampleCount": max(len(values) for values in samples.values()),
                "medianByClass": {fare_class: int(statistics.median(values))
                                  for fare_class, values in sorted(samples.items())},
                "rangeByClass": {fare_class: {"min": min(values), "max": max(values)}
                                 for fare_class, values in sorted(samples.items())},
            }
        for pair_id, values in sorted(route_durations.get(route_id, {}).items()):
            duration_profiles[pair_id] = {
                "sampleCount": len(values),
                "medianMin": int(statistics.median(values)),
                "rangeMin": {"min": min(values), "max": max(values)},
            }
        if pair_profiles:
            route["fareProfilesByPair"] = pair_profiles
        if duration_profiles:
            route["durationProfilesByPair"] = duration_profiles

    # ---- search index ------------------------------------------------------
    pairs = []
    for pair, trips in sorted(trips_by_pair.items()):
        o, d = pair.split("__")
        dates = defaultdict(lambda: {"count": 0, "lowestFare": None})
        for t in trips:
            day = dates[t["departureAt"][:10]]
            day["count"] += 1
            if t["lowestFare"] is not None:
                day["lowestFare"] = t["lowestFare"] if day["lowestFare"] is None else min(day["lowestFare"], t["lowestFare"])
        priced = [t["lowestFare"] for t in trips if t["lowestFare"] is not None]
        pairs.append({
            "id": pair, "originId": o, "destinationId": d,
            "file": f"trips/{pair}.json",
            "tripCount": len(trips),
            "pricedTripCount": len(priced),
            "lowestFare": min(priced) if priced else None,
            "durationMin": {"min": min(t["durationMin"] for t in trips), "max": max(t["durationMin"] for t in trips)},
            "departureDates": sorted(dates),
            "dates": {k: dates[k] for k in sorted(dates)},
            "routeIds": sorted({t["routeId"] for t in trips}),
        })
    destinations_from = defaultdict(list)
    for p in pairs:
        destinations_from[p["originId"]].append(p["destinationId"])
    search_index = {
        "schema": f"search-index/{SCHEMA_VERSION}",
        "destinationsFrom": {k: sorted(v) for k, v in sorted(destinations_from.items())},
        "pairs": pairs,
    }

    # ---- gaps --------------------------------------------------------------
    # A "gap" under a renamed city (e.g. Gqeberha) is not a real gap when the
    # canonical name (Port Elizabeth) has trips, so those are skipped.
    gaps, alias_gaps_skipped = [], 0
    have_pair = {p["id"] for p in pairs}
    for g in gaps_raw:
        o, d = city_id(g["origin"]), city_id(g["destination"])
        if f"{o}__{d}" in have_pair:
            alias_gaps_skipped += 1
            continue
        gaps.append({"originId": o, "destinationId": d,
                     "originName": g["origin"], "destinationName": g["destination"],
                     "allDates": g["allDates"], "queryDates": g["queryDates"]})

    # ---- write -------------------------------------------------------------
    out = args.out
    for stale in ("trips",):
        d = os.path.join(out, stale)
        if os.path.isdir(d):
            for f in os.listdir(d):
                if f.endswith(".json"):
                    os.remove(os.path.join(d, f))

    cities_list = sorted(cities.values(), key=lambda c: c["name"])
    stations_list = sorted(stations.values(), key=lambda s: s["id"])
    routes_list = sorted(routes.values(), key=lambda r: r["id"])

    all_trips_flat = []
    for p in pairs:
        trips = trips_by_pair[p["id"]]
        env = {"schema": f"trips/{SCHEMA_VERSION}", "pairId": p["id"],
               "originId": p["originId"], "destinationId": p["destinationId"],
               "departureStationId": cities[p["originId"]]["stationId"],
               "arrivalStationId": cities[p["destinationId"]]["stationId"]}
        write_trip_file(os.path.join(out, p["file"]), env, trips)
        for t in trips:
            all_trips_flat.append({**t, "originId": p["originId"], "destinationId": p["destinationId"]})

    fingerprint = hashlib.sha256(json.dumps(
        [cities_list, stations_list, routes_list, all_trips_flat], sort_keys=True).encode()).hexdigest()[:12]

    dep_dates = sorted({t["departureAt"][:10] for t in all_trips_flat})
    query_dates = sorted({f"{q[:4]}-{q[4:6]}-{q[6:]}" for q in raw.query_date.unique()})
    manifest = {
        "schema": f"manifest/{SCHEMA_VERSION}",
        "dataVersion": fingerprint,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "timezone": TIMEZONE,
        "currency": CURRENCY,
        "sources": sources,
        "coverage": {
            "queryDates": query_dates,
            "departureDates": dep_dates,
            "tripsPerDepartureDate": {d: sum(t["departureAt"][:10] == d for t in all_trips_flat) for d in dep_dates},
        },
        "counts": {
            "sourceRows": int(len(raw)),
            "duplicateRowsDropped": int(dup_rows_dropped),
            "trips": len(all_trips_flat),
            "pricedTrips": sum(t["status"] == "priced" for t in all_trips_flat),
            "unpricedTrips": sum(t["status"] == "unpriced" for t in all_trips_flat),
            "indirectTrips": sum(not t["direct"] for t in all_trips_flat),
            "cities": len(cities_list),
            "citiesWithTrips": sum(c["hasTrips"] for c in cities_list),
            "stations": len(stations_list),
            "routes": len(routes_list),
            "pairsWithTrips": len(pairs),
            "pairsWithoutTrips": len(gaps),
            "aliasGapsSkipped": alias_gaps_skipped,
            "catalogPlaceNames": len(catalog_places),
            "catalogOnlyCities": sum(
                not c["hasTrips"] and any(slug(alias_to_canon.get(place, place)) == c["id"] for place in catalog_places)
                for c in cities_list
            ),
        },
        "files": {
            "cities": "cities.json", "stations": "stations.json", "operators": "operators.json",
            "fares": "fares.json", "routes": "routes.json", "searchIndex": "search-index.json",
            "gaps": "gaps.json", "bundle": "store.bundle.json", "tripsDir": "trips/",
        },
        "notes": [
            "Dates/times are local South Africa time (SAST, UTC+2), stored without offset.",
            "The scrape queried 16-18 Dec and each query returned several following days; trips are de-duplicated across queries. See coverage.tripsPerDepartureDate for the per-day counts.",
            "operatorId on routes is INFERRED from the route name; the source sheets have no operator column.",
            "Unpriced trips (status 'unpriced') were returned without fares and should be shown as unavailable.",
            "Locations in the user-supplied place catalog are searchable. Locations without source schedule data receive generated estimate itineraries in the app.",
            "Two coaches can share departure and arrival times on one route with different fares; the second id ends in __2.",
        ],
    }

    write_json(os.path.join(out, "cities.json"), {"schema": f"cities/{SCHEMA_VERSION}", "cities": cities_list})
    write_json(os.path.join(out, "stations.json"), {"schema": f"stations/{SCHEMA_VERSION}", "stations": stations_list})
    write_json(os.path.join(out, "operators.json"), {"schema": f"operators/{SCHEMA_VERSION}", "operators": OPERATORS})
    write_json(os.path.join(out, "fares.json"), {"schema": f"fares/{SCHEMA_VERSION}", "currency": CURRENCY, "fares": FARES})
    write_json(os.path.join(out, "routes.json"), {"schema": f"routes/{SCHEMA_VERSION}", "routes": routes_list})
    write_json(os.path.join(out, "search-index.json"), search_index, indent=None)
    write_json(os.path.join(out, "gaps.json"), {"schema": f"gaps/{SCHEMA_VERSION}", "gaps": gaps})

    bundle = {"manifest": manifest, "cities": cities_list, "stations": stations_list,
              "operators": OPERATORS, "fares": FARES, "routes": routes_list,
              "searchIndex": search_index, "gaps": gaps, "trips": all_trips_flat}
    write_json(os.path.join(out, "store.bundle.json"), bundle, indent=None)

    # sizes go in the manifest last (needs the files to exist)
    sizes = {}
    for root, _, files in os.walk(out):
        for f in files:
            full = os.path.join(root, f)
            sizes[os.path.relpath(full, out).replace(os.sep, "/")] = os.path.getsize(full)
    manifest["fileSizes"] = dict(sorted(sizes.items()))
    write_json(os.path.join(out, "manifest.json"), manifest)

    validate(cities, stations, routes, all_trips_flat, pairs, gaps)
    print(f"Stitched {expanded_trip_count} through-route trips across {expanded_pair_count} new endpoint pairs.")
    print(f"Imported {reference_rows_added} missing trips and applied {reference_fares_applied} md.md fare corrections; "
          f"skipped {reference_source[0]['skippedCards']} cards without named routes or fare classes.")
    print(json.dumps(manifest["counts"], indent=2))


# ----------------------------------------------------------------------------
# Validation
# ----------------------------------------------------------------------------
def validate(cities, stations, routes, trips, pairs, gaps):
    problems = []
    ids = set()
    for t in trips:
        if t["id"] in ids:
            problems.append(f"duplicate trip id {t['id']}")
        ids.add(t["id"])
        if t["routeId"] not in routes:
            problems.append(f"unknown route {t['routeId']}")
        if t["originId"] not in cities or t["destinationId"] not in cities:
            problems.append(f"unknown city in {t['id']}")
        a = datetime.fromisoformat(t["departureAt"])
        b = datetime.fromisoformat(t["arrivalAt"])
        if int((b - a).total_seconds() // 60) != t["durationMin"]:
            problems.append(f"duration mismatch {t['id']}")
        if t["fares"] and not (t["fares"]["fullFlexi"] >= t["fares"]["flexi"] >= t["fares"]["saver"]):
            problems.append(f"fare order {t['id']}")
    for c in cities.values():
        if c["stationId"] and c["stationId"] not in stations:
            problems.append(f"city {c['id']} -> missing station")
    for p in pairs:
        if p["tripCount"] != sum(v["count"] for v in p["dates"].values()):
            problems.append(f"pair {p['id']} count mismatch")
    for g in gaps:
        if g["originId"] not in cities or g["destinationId"] not in cities:
            problems.append(f"gap city missing {g}")
    if problems:
        print("VALIDATION FAILED:\n  " + "\n  ".join(problems[:20]), file=sys.stderr)
        sys.exit(1)
    print("validation OK")


if __name__ == "__main__":
    main()
