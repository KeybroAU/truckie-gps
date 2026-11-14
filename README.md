# Truckie GPS

Turn-by-turn GPS for heavy vehicles in Australia, for Android and iOS. Built with Expo (React Native), so one codebase ships to both stores.

It routes for your actual rig: height, width, length, gross mass, axle load and dangerous goods. It speaks Australian English directions, warns when you are over your truck's speed limit, finds truck stops and rest areas, and counts down to your next required rest break under the Heavy Vehicle National Law.

## Features

- **Truck routing.** Routes avoid roads with mapped height, width, length, weight and axle-load limits, and roads closed to dangerous goods. Options to avoid tolls, ferries and unsealed roads. Prefers highways over minor streets.
- **Vehicle presets.** Medium rigid, heavy rigid, semi-trailer, 4.6 m high semi, B-double, and type 1 and type 2 road trains, all editable.
- **Restricted access warning.** Combinations over 19 m, 4.3 m high, 2.5 m wide or 42.5 t get a reminder to check the route against state B-double and road train networks, which are not in the map data.
- **Turn-by-turn navigation.** Spoken prompts start 2 km out at highway speed, then again just before the turn, with a "then" prompt for turns close together. Off-route detection and automatic rerouting. The screen stays on while navigating.
- **Speed.** Current speed with a red warning above your truck's limit (100 km/h by default).
- **Truck stops and rest areas.** Rest areas, roadhouses and diesel stations tagged for heavy vehicles within 40 km, with toilets, water, AdBlue and 24/7 noted when mapped. Add one as a stop or go straight there.
- **Fatigue.** Log work and rest with one tap; starting navigation logs work for you. Countdowns for every Standard Hours rule for a solo driver, plus spoken warnings 30 and 15 minutes before a break is due.
- **Multi-stop trips.** Add stops between start and destination, set a start other than your current position to plan ahead, or long-press the map to drop a destination.
- **Demo drive.** Drive any planned route without GPS, to try the app or check a route.

## Run it on your phone

You need Node.js 20 or later.

```bash
cd truck-gps
npm install
npx expo start
```

Install **Expo Go** from the App Store or Google Play, then scan the QR code the last command prints. Everything in the app runs inside Expo Go, so no native build is needed to try it.

To try it in a desktop browser instead, run `npx expo start --web`. Use **Demo** on the route card, because desktop browsers rarely have GPS.

## Release builds

Store builds use Expo's cloud build service (EAS), so no Mac or Android Studio is needed:

```bash
npx eas-cli@latest build --platform android
npx eas-cli@latest build --platform ios
npx eas-cli@latest submit --platform ios
```

Before you publish, set your own `ios.bundleIdentifier` and `android.package` in `app.json` (they are `au.truckiegps.app` now) and add an app icon and splash screen.

## Checks

```bash
npm test           # routing, navigation, fatigue and parser tests
npm run typecheck
npx expo-doctor
```

## How it works

| Part | Where | Service |
| --- | --- | --- |
| Map | `src/components/map/` | [MapLibre GL JS](https://maplibre.org/) with [OpenFreeMap](https://openfreemap.org/) tiles, in a WebView on phones and an iframe on the web |
| Truck routing | `src/lib/routing.ts` | [Valhalla](https://github.com/valhalla/valhalla) `truck` costing on the public FOSSGIS server |
| Place search | `src/lib/places.ts` | [Photon](https://photon.komoot.io/), limited to Australia |
| Truck stops | `src/lib/places.ts` | [Overpass API](https://overpass-api.de/), with fallback servers |
| Turn-by-turn | `src/lib/navigation.ts` | Runs on the phone |
| Fatigue rules | `src/lib/fatigue.ts` | Runs on the phone |

The vehicle profile, fatigue log and voice setting are saved on the phone.

None of these services need an API key. The public Valhalla, Photon and Overpass servers are free community services with fair-use limits, so a production app with many drivers should run its own Valhalla server (or use a paid one) and change `VALHALLA_URL` in `src/lib/routing.ts`. A self-hosted server also removes the public server's 1,500 km route limit. Until then, add a stop part way for trips longer than that, such as Brisbane to Perth.

## Limits

- **Map data.** Bridge clearances, load limits and truck bans come from OpenStreetMap. They are good on major freight routes but can be missing or wrong elsewhere. Always obey signs.
- **Restricted access networks.** B-double, road train and over-dimension networks, plus permit conditions, are not in OpenStreetMap. Check the [NHVR Route Planner](https://www.nhvr.gov.au/road-access/route-planner) and your state's network maps.
- **Fatigue.** Only Standard Hours for solo drivers in HVNL states (QLD, NSW, VIC, SA, TAS, ACT) are covered. Two-up, BFM and AFM schemes, WA and the NT have different rules, and the 14-day night rest rule is not counted down. The app is a planning aid, not an electronic work diary, so keep your National Driver Work Diary.
- **Background use.** Navigation runs with the app open on screen, which is how a dash-mounted phone is used. Navigation with the screen locked would need a development build with background location.
- **Offline.** Maps and routing need mobile data. Remote areas without coverage keep the route already loaded, but cannot reroute.
