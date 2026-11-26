# Truckie GPS

Turn-by-turn GPS for heavy vehicles in Australia, for Android and iOS. Built with Expo (React Native), so one codebase ships to both stores.

It routes for your actual rig: height, width, length, gross mass, axle load and dangerous goods. It speaks Australian English directions, warns when you are over your truck's speed limit, finds truck stops and rest areas, and counts down to your next required rest break under the Heavy Vehicle National Law.

## Features

- **Truck routing.** Routes avoid roads with mapped height, width, length, weight and axle-load limits, and roads closed to dangerous goods. Options to avoid tolls, ferries and unsealed roads. Prefers highways over minor streets.
- **Truck profiles.** Save each truck you drive with its own name, type (rigid, truck and dog, semi-trailer, B-double, type 1 or type 2 road train), length, width, height, mass, axles and load, and switch between them. Choosing a type fills in typical figures to edit. The route is planned for the truck in use: it avoids roads signed below its size and mass, keeps longer combinations to highways and main roads more strongly, and in Queensland keeps to the network for its type and length. The Vehicle tab explains what the route will do for that truck and flags sizes that need a permit.
- **Queensland B-double and road train networks.** For B-doubles, road trains and other combinations over 19 m, routes in Queensland are checked against TMR's gazetted heavy vehicle routes. The app asks for alternative routes, picks the one with the least distance off the network for your combination, and draws any off-network stretches in red with their street names. Elsewhere, combinations over 19 m, 4.3 m high, 2.5 m wide or 42.5 t get a reminder to check state network maps.

- **Queensland route conditions.** The same check lists TMR's gazetted conditions along the route, such as curfews, school-time bans, speed limits, turn bans and "no thoroughfare" sections, marks them on the map, and shows the next one under the navigation banner from 1.5 km away. Time and speed conditions are also spoken.
- **Gilders Transport depots.** The Sydney, Melbourne, Brisbane, Adelaide and Perth depots are marked on the map. Tap one for its address and phone number, and go there or add it as a stop. Searching "Gilders" or a depot suburb lists them too. The warehouse button hides or shows them.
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
| Queensland networks | `src/lib/network.ts`, `src/data/qld-hv-network.json` | Bundled TMR data, checked on the phone |
| Turn-by-turn | `src/lib/navigation.ts` | Runs on the phone |
| Fatigue rules | `src/lib/fatigue.ts` | Runs on the phone |

### Queensland heavy vehicle routes

`src/data/qld-hv-network.json` is built from TMR's Heavy Vehicle Routes - Queensland and Heavy Vehicle Routes Restrictions - Queensland datasets, downloaded from [QSpatial](https://qldspatial.information.qld.gov.au/catalogue/) with `scripts/build_qld_network.py`. It keeps the 23 m and 25/26 m B-double, Type 1 and Type 2 road train networks and roads where those combinations are banned, simplified to about 2 m, and the restrictions gazetted for those networks. Each network also admits the smaller combinations. The Queensland outline comes from the ABS 2021 state boundaries and limits the check to Queensland roads.

To rebuild it from a newer download:

```bash
pip install pyogrio shapely
python scripts/build_qld_network.py path/to/routes.gdb path/to/restrictions.gdb
```

Queensland heavy vehicle routes © The State of Queensland (Department of Transport and Main Roads) 2025, [CC BY 3.0 AU](https://creativecommons.org/licenses/by/3.0/au/). Queensland boundary © Australian Bureau of Statistics, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Depot addresses come from [gilders.com.au](https://www.gilders.com.au/contact-us) and are in `src/lib/depots.ts`. Sydney and Brisbane are placed with the NSW and Queensland government address services and Melbourne with OpenStreetMap. Perth and Adelaide are only placed to the street, and the app says so on their cards.

Truck profiles, the fatigue log and the voice and depot settings are saved on the phone.

None of these services need an API key. The public Valhalla, Photon and Overpass servers are free community services with fair-use limits, so a production app with many drivers should run its own Valhalla server (or use a paid one) and change `VALHALLA_URL` in `src/lib/routing.ts`. A self-hosted server also removes the public server's 1,500 km route limit. Until then, add a stop part way for trips longer than that, such as Brisbane to Perth.

## Limits

- **Map data.** Bridge clearances, load limits and truck bans come from OpenStreetMap. They are good on major freight routes but can be missing or wrong elsewhere. Always obey signs.
- **Restricted access networks.** Only Queensland's B-double and road train networks are checked. TMR stopped updating that dataset in April 2024 and points to the [NHVR National Network Map](https://www.nhvr.gov.au/road-access/route-planner); route conditions are shown as written and are not checked against the time you will be there. The check matches route points to network roads within 35 m, so a parallel service road can occasionally pass. Conditions are matched to the route by position and direction, so some listed ones, such as turn bans at a junction you drive straight through, will not apply to your trip. Higher Mass Limits, PBS and over-dimension networks, permits and other states are not checked.
- **Fatigue.** Only Standard Hours for solo drivers in HVNL states (QLD, NSW, VIC, SA, TAS, ACT) are covered. Two-up, BFM and AFM schemes, WA and the NT have different rules, and the 14-day night rest rule is not counted down. The app is a planning aid, not an electronic work diary, so keep your National Driver Work Diary.
- **Background use.** Navigation runs with the app open on screen, which is how a dash-mounted phone is used. Navigation with the screen locked would need a development build with background location.
- **Offline.** Maps and routing need mobile data. Remote areas without coverage keep the route already loaded, but cannot reroute.
