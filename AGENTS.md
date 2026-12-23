# AGENTS.md — Augusta Woods 3D Scrollytelling Guide

This repository reconstructs the **1984–2027** development of the **Augusta Woods** subdivision (Genoa Township, Delaware County, Ohio) as a Three.js WebGPU (with WebGL2 fallback) interactive 3D scrollytelling experience built from real GIS vector layers, USGS 3DEP DEM elevation data, and property elevation imagery.

---

## Coordinate System & Spatial Conventions

- **Origin:** Centered at `-82.9370000, 40.1503740` (WGS84), converted to local right-handed meters (`1,057m × 419m`).
- **Axes:** `+X` = East, `+Y` = Elevation (`ELEVATION_EXAGGERATION = 1.35`), `-Z` = North, `+Z` = South.
- **Ground raster extent:** `dem_heightmap_f32.bin` covers about 545 m north to south, more than the 419 m scene. Read heights only through `createDemSampler` (`src/data/spatialLoader.ts`), which accounts for it.
- **Data Serving:** Vite middleware (`vite.config.ts`) serves `/data/*` from `data/processed/` and `/elevations/*` (plus dynamically generated `/elevations/manifest.json`) from `elevations/`, copying both into `dist/` during production builds.

---

## Elevation Photography & Texture Rendering Style

### Asset Naming Convention (`/elevations/`)
- Store elevation photos and oblique aerial renderings directly in `elevations/`.
- **Required filename format:** `<street num>_<directional>.jpg` (also supports `.jpeg`, `.png`, `.webp`), where `<directional>` is a compass facing: `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw` (for example: `7504_s.jpg`, `7504_se.jpg`, `7504_w.jpg`).
- **Duplicate street number disambiguation:** Some house numbers exist on both Augusta Woods Ter and Frasier Rd (e.g., `7566`, `7582`). Verify Delaware County Auditor parcel IDs printed on the photo banner before mapping (`getElevationsForBuilding` in `src/data/elevationsLoader.ts`).

### Elevation Wrap Rules
- **One photo wraps one whole side.** `planFacadeWrap` (`src/scene/facadeWrap.ts`) groups the footprint's walls into four sides in the house's own rotated axes. Every jutting or recessed face on a side takes its own slice of one shared left-to-right span, so a photo is never repeated per face.
- **Foundation included.** Each side has a single elevation image running from the lowest grade to the eave. The foundation, 1st-floor and 2nd-floor bands all sample that image (`buildFacadeBandGeometry` in `src/scene/homeCatalog.ts`).
- **Photos are registered by hand** in `src/scene/facadePhotos.ts`. Each entry lists stations (where a wall corner meets the eave and the ground in the photo), an outline that removes roof and sky, and a siding sample used to match exposure and color. A new photo does nothing until it has an entry there.
- **Never invent openings.** Sides without a usable photo, and faces hidden behind another wing, get the home's plain predominant siding color (`wallRgb`). Do not synthesize windows, doors, garage doors, stone skirts or walkouts.
- **Check the parcel ID** printed on the Auditor banner against `parcels_meters.geojson` before naming a photo.
- Self-check: `bun scripts/check-facade-wrap.ts`.
- **Roofs:** Extract weathered shingle color/grain from the elevation photos and map onto pitched hipped roof geometry (with dormers, white fascia trim, and portico details where visible).

---

## Multi-Step Home Construction Animation Style

Construction dates come from `data/processed/construction_history.json` through `src/data/constructionTiming.ts`. The 44 residential parcels (42 subdivision homes and two older residences) have individually reviewed evidence and explicit gaps. **Recorded dates take priority over synthetic offsets and a fixed duration.** Permit issuance is labeled a start estimate/proxy, not a verified digging date; final zoning certificates or passed site inspections are named as such, not asserted physical completion dates. Unknown finishes remain explicitly estimated. The nine-month (`0.75` year) duration is only a fallback when dates are unavailable; temporary-only approvals get an explicitly estimated two-month site-finish tail. Foundation observations and later incomplete/passed site inspections anchor continuous, reversible progress between the stages below. Unobserved intermediate framing/roofing dates remain estimates.

### Stage 1 — Site Prep, Basement Excavation & Formwork (`p: 0.00 → 0.20`)
1. **Temporary gravel construction drive** and orange perimeter stakes appear along the lot's driveway approach.
2. **Terrain excavation cutout** opens cleanly inside the residence's GIS basement footprint (`terrain.ts` local alpha-tested mask) revealing a 3D recessed red-clay excavation pit whose floor descends as digging progresses.
3. **Articulated Backhoe / Excavator** tracks onto the lot from the street, stations at the excavation rim, and runs continuous scoop-and-swing cycles digging excavation dirt out of the basement pit.
4. **Dump Truck dirt hauling:** A tandem-axle dump truck animates driving **into** the property empty along the real GIS street network (`Africa Rd → Augusta Woods Ct → Augusta Woods Ter → lot driveway`), pauses beside the backhoe while its bed fills with excavated dirt, and drives **out** loaded carrying the dirt away.
5. **Basement Wall Formwork (`p: 0.14 → 0.20`):** Once digging finishes and the backhoe departs, inner/outer plywood-and-steel concrete wall forms assemble progressively around the entire basement perimeter.

### Stage 2 — Concrete Basement Wall Pour & Curing (`p: 0.20 → 0.36`)
1. **Concrete Mixer Truck** animates driving **into** the property along the real street network with a visibly rotating spiral-striped mixing drum.
2. Parked beside the forms, its rear discharge chute swivels and pours gray wet concrete into the basement perimeter forms; poured concrete walls and footings rise smoothly inside the forms and transition from dark wet concrete to light cured concrete.
3. The concrete truck drives **out** along the street network when pouring completes; formwork strips cleanly (`p: 0.31 → 0.35`) and perimeter backfill closes the outer excavation gap once the first floor closes over the basement.

### Stage 3 — Stick-Built Framing: Floors, Stud Walls & Roof Trusses (`p: 0.36 → 0.70`)
- **Strict Rule — Open Stick Framing Only:** Never animate solid extruded blocks during framing. Framing must be built from open, see-through pine lumber sticks (`InstancedMesh`) so daylight, studs, window/door headers, and roof trusses are clearly visible.
1. **Lumber Delivery Flatbed Truck** drives into the property loaded with strapped pine lumber bundles, drops off a staged timber stack by the driveway, and drives out empty.
2. **Animated Framing Crew** (high-vis vests & hard hats) works sequentially across the active deck, walls, and roofline.
3. **Assembly sequence:**
   - 1st-floor rim & parallel floor joists → OSB plywood subfloor sheets (`0.36 → 0.425`)
   - 1st-floor open stud walls (sill plate, individual 2×6 vertical studs, double top plate, window/door/garage rough openings with king studs & headers) (`0.42 → 0.51`)
   - 2nd-floor joists & OSB subfloor deck over the 2-story block (`0.51 → 0.56`)
   - 2nd-floor open stud walls & portico structural posts (`0.56 → 0.625`)
   - Open pitched stick roof trusses, ridge beams, hip rafters, ceiling chords, king posts, diagonal web struts, and dormer framing (`0.62 → 0.70`)

### Stage 4 — Roof Sheathing, Shingles, Elevation-Photo Siding & Finish (`p: 0.70 → 1.00`)
1. **Contractor Work Van** (with roof ladder rack) drives into the property during roofing/siding installation, makes a mid-stage supply run, and drives cleanly off the property as completion approaches (`p: 0.945 → 0.99`).
2. **Roof (`0.70 → 0.84`):** OSB roof sheathing closes over the open timber trusses (`0.70 → 0.76`), followed by the finished shingled hipped roof, white fascia trim, dormers, and roof accents matching the elevation photos (`0.76 → 0.84`).
3. **Exterior Siding & Above-Grade Foundation Cladding (`0.78 → 0.96`):** Elevation-photo-textured siding and portico/balcony trim wrap bottom-up over the inset stick-framed skeleton (1st floor → 2nd floor) with zero Z-fighting. Foundation walls exposed above finished grade continue the same elevation image down to the terrain, so no raw concrete remains exposed once completed.
4. **Site Finish (`0.91 → 1.00`):** Gravel construction drive transitions to finished residential concrete, staging/stakes clear away, lot turf restores, and the roof address badge appears.

### Vehicle Movement Standard
- All construction trucks (backhoe transport, dump truck, concrete mixer, lumber flatbed, finish contractor van) must travel along the real GIS street polyline (`TerrainRoadPath` in `src/scene/constructionVehicles.ts`), hugging USGS 3DEP terrain elevation and slope pitch with rolling wheels, turning cleanly into and out of the lot's driveway without overlapping each other in the driveway.

---

## Timeline & Scroll Cadence Standard

- **Staggered Multi-Rate Scroll Strategy (`src/scene/timeline.ts`):** Active-era bounds and step counts are derived from the construction evidence and explicitly estimated windows. The current dataset produces **261 total scroll positions** (`100px` per step); do not hardcode that count in consumers:
  - `1984.00 → 2000.34615`: **~6 months / step** (`33` steps)
  - `2000.34615 → 2006.80769` (41 main-buildout homes, covering 7504's October 12, 2006 approval): **exact 2 weeks / step** (`1 / 26` year, `168` steps)
  - `2006.80769 → 2015.57692`: **~6 months / step** (`18` steps)
  - `2015.57692 → 2016.38462` (7572's August 11, 2015 permit through its explicitly estimated finish): **exact 2 weeks / step** (`21` steps)
  - `2016.38462 → 2027.00`: **~6 months / step** (`21` steps)
- **Scroll Track & Slider Parity:** `#scrolly-track` (`TOTAL_TIMELINE_STEPS * 100px + 100vh`) and `#year-slider` (`0..TOTAL_TIMELINE_STEPS`) both map 1-to-1 onto the staggered step index so active construction eras receive high-resolution scrubbing precision while quiet stretches remain quick to traverse.
- **Continuous Playback:** `Play` advances `targetYear` every frame at a constant one step per `PLAYBACK_SECONDS_PER_STEP`, never in discrete jumps, so the playhead, scrollbar, trucks and camera do not pause between steps. Scrolling and slider dragging also land between steps; only the step buttons and arrow keys snap to whole steps. The card's previous/next arrows go to a milestone's exact date, and the `1984` and `2027` ends of the bar go to the start and end. `displayYear` eases toward `targetYear` in every case except slider dragging, which is immediate.
- **UI Controls:** Timeline slider (`#year-slider`), dynamic step buttons (`◀ -6m` / `+6m ▶` in quiet eras, `◀ -2w` / `+2w ▶` during build periods), `Play/Pause` (`Space`), and `ArrowLeft`/`ArrowRight` keys stay synchronized with the scroll track. The top bar shows the date alone (`Apr 2005 · Wk 14`), with no cadence label.
- **Small screens:** the layer and `Free Orbit` buttons (`#hud-controls`) open as a popover from the hamburger button; on larger screens the same element sits in the top bar.

### Continuous Drone Camera Choreography (`src/scene/cameraPath.ts`)
- **Never stop or dwell statically in one spot.** Camera motion across `1984–2027` uses a **C¹-continuous non-uniform cubic Hermite spline** parameterized over the staggered scroll progress (`yearToProgress(displayYear)`), evaluated every frame with critically damped smoothing and a subtle organic aerial drift.
- **Highlight active changes:** Waypoints flow chronologically to where construction occurs, using representative homes' evidence-driven progress. The 7504 orbit follows its December 2005-October 2006 window and foundation/site anchors; the 7572 orbit follows its August 2015 permit and explicitly estimated 2016 finish. Use `constructionYearAtProgress` rather than fixed calendar offsets. The flight still rises into a wide present-day panorama at the end.
- **Milestones lead the camera** (`src/scene/cameraFraming.ts`): each card's `focus` names a region or homes. The camera arrives as the card opens, holds for `MILESTONE_FOCUS_STEPS`, then widens to the homes under construction. A card about particular homes takes the whole frame; one about a region still leaves room for active builds. Cards less than about a step apart cannot each get their own view, so give them a shared frame.
- **Smooth motion:** `framedPath` averages the framed path over nearby scroll steps and limits zoom and pan per step. Do not add per-frame easing on top. Upright phones look along the neighborhood's long axis.
- **Readable distance:** being inside the frame is not enough. Haze hides anything past about 2,000 m, so `AugustaWoodsApp` thins it on wide shots. `bun scripts/check-milestone-camera.ts` enforces framing, distance, and turn, tilt, zoom and pan speed.
- **Terrain clearance:** Every camera spline evaluation enforces minimum clearance above the USGS 3DEP terrain surface so dives and orbits never clip the ground.

---

## Neighborhood Coverage & Rollout Architecture

- **Active Full-Detail Neighborhood Scope:** All **22 primary platted residences on Augusta Woods Ct and Augusta Woods Ter** are enrolled in the elevation-photo / architectural texturing, pitched hipped roof, flush foundation cladding, and evidence-timed 4-stage multi-step construction routine:
  - **7504 Augusta Woods Ter** uses the bespoke hero routine (`src/scene/construction7504.ts`) with custom portico, wrought-iron balcony, and arched front dormer; its walls use the shared elevation wrap.
  - **All 21 other primary platted homes on Augusta Woods Ct & Augusta Woods Ter** (`4802`, `4832`, `4858`, `4863`, `4882`, `4889`, `4900`, `4907`, `4918`, `7475`, `7479`, `7482`, `7483`, `7528`, `7553`, `7560`, `7566`, `7572`, `7582`, `7601`, `7604`) use the generalized flush polygon builder (`src/scene/constructionHome.ts`) paired with their verified architectural style & elevation-photo profiles (`src/scene/homeCatalog.ts`, calibrated from `/elevations/` and Google Earth).
  - **Excluded legacy parcel:** `4914 Augusta Woods Ct` (1988, older than the plat but on its Lot 3867) renders as a standard non-textured property like Frasier Rd homes (`findHomeStyleProfile` returns `null`).
  - Legacy pre-1990 home `7528 Augusta Woods Ter` (built 1985) rises plainly in the half year before its `YRBUILT`, with no build stages, because it predates the roads the trucks use; the 21 later homes follow their individual recorded and estimated construction windows and share a pooled construction vehicle fleet (`src/scene/constructionFleet.ts`, driving along real GIS street polylines via `buildLotAccessPlan`) and a unified multi-lot dynamic terrain excavation cutout layer (`src/scene/terrain.ts`).
  - Elevation filter: `PILOT_ELEVATION_STREET_NUMBERS = null` in `src/data/elevationsLoader.ts` (still guarding Frasier Rd duplicate street numbers `7566` and `7582`).
- **Expanding to Frasier Rd:** Add Frasier Rd elevation photos (`<street num>_<directional>.jpg` with parcel disambiguation) and style profiles to `homeCatalog.ts`, and extend `buildLotAccessPlan` (`src/scene/constructionVehicles.ts`) to route trucks along Frasier Rd.

---

## Pre-Development Landscape (1984–2001)

- **Two tracts:** the timeline opens in January 1984 with the two properties on the county's **1981 tax map** (Forrest Wagner 24.90 ac north, James A. Rumbaugh 25.00 ac south). Each is tinted in the color of the phase it became, and the tint fades as that phase is cleared. `FARM_LABELS` in `src/scene/preDevelopment.ts` names the owner at each date.
- **Tree cover** follows the 1980s photo. Keep the western lawn and the gap between the lanes open, the north tree belt intact and the southeast heavily wooded. Neither tract was actively farmed in this period. Call them "land" on screen. See the README for canopy sources and regeneration. Self-check with `bun scripts/check-canopy.ts`.
- **Pond by Africa Rd** (`src/scene/pond.ts`): two outlines traced from county aerials. The wide 1980s pond, still there in 1997, shows from 1984; today's narrower, longer one, first seen in 2002, replaces it while Augusta Woods Ter is graded (`2001.05 → 2001.6`, inferred). Each is about 0.84 acres. The bank slope is a guess. Self-check: `bun scripts/check-pond.ts`.
- **Neighbors' earlier owners** (`src/scene/landOwners.ts`): `HOLDINGS` gives each owner's name, color, dates and land; `ZONE_SINCE` gives the date each of today's neighbors begins. Before that date the neighbor's name, lot lines and streets stay hidden and its woods stand. Owners come from the county's 1981 and 1993 tax maps, dates from Auditor transfers and plats. Do not show a present-day name before its date. `OPEN_FIELDS` keeps trees off the fields the 1997 aerial shows on the Henderson and Westervelt land. Self-check: `bun scripts/check-land-owners.ts`.
- **Northern tract's east end** (`BLOCK_EAST_END`, 10 acres) went to M/I Schottenstein Homes for Highland Lakes. The date (`SCHOTTENSTEIN_BOUGHT = 1988.8`) is estimated from deed-book numbers; replace it if the deeds (Books 506/34 and 507/284) turn up.
- **Africa Rd edge:** the Augusta Woods plat runs to the middle of the road. `trimToRoadside` ends it at the roadside, in line with Augusta Woods 2 and the land to the south.
- **Nothing is built in January 1984.** The USGS Galena map revised from 1980 photos (source URL in `preDevelopment.ts`) shows no lane, barns or houses at these sites. Each driveway arrives with its house; the barns' arrival with the 1985 house is a guess. The same map marks one building on the northern tract by Africa Rd, near scene `(-271, -57)`, which the scene does not have.
- `src/scene/preDevelopment.ts` holds the driveways and barns that predate the subdivision, traced from the Delaware County Auditor **1997 aerial** (source URL in the file). Trace from a dated aerial; do not invent routes.
- **Blocks' lane** (Africa Rd → 7528 → two barns): the barns come down before 7482 breaks ground on barn 1's site (`2001.09`); the lane fades as Augusta Woods Ter is graded. Its second Africa Rd entrance fades out `1990 → 1998`: worn in an aerial from 1988 or later, nearly gone in the 1997 one.
- **Pingue driveway** (Africa Rd → 4914): the straight section fades as Augusta Woods Ct is graded; the wooded loop stays to 2026 as 4914's driveway.
- **4914 keeps its own color** (`EXEMPT_LOT` in `src/scene/landOwners.ts`; ground and tree crowns) from May 24, 1996, when the Pingues sold the rest, to the end. Its map label is "Pingue land · 5 ac" until the plat of April 12, 2000, then "Lot 3867". It is in the Augusta Woods plat but not under its deed restrictions, and the owner does not expect it in a new HOA. It was never graded, so its ground skips the clay and lawn stages.
- **Acreage:** the hover card shows the tract each family owned at that date (`PRE_PLAT_ACRES` in `src/data/propertyOwnership.ts`), not today's lot. Self-check: `bun scripts/check-lot-acreage.ts`.
- Barn footprints are measured. Their heights and wall color are guesses.
- Self-check: `bun scripts/check-pre-development.ts`.

---

## Sale Blips

- A small gold `$` rises and fades over a lot or home as the timeline passes each sale (`src/scene/saleBlips.ts`, styled by `.sale-blip`). Keep it a brief blip. It plays only while time moves forward, and long jumps skip it.
- Sales are the priced transfers in `ownership_history.json` from May 25, 2000 on. They match the owner's "Augusta Woods property sales" spreadsheet: 156 sales on 44 lots. Self-check: `bun scripts/check-sale-blips.ts`.

---

## Narrative Cards

- The narrative card (`ERA_CHAPTERS` in `src/data/milestones.ts`) describes only key events in the history of Augusta Woods and its two homeowners' associations. No app tips, technical notes or home descriptions.
- Each milestone's `label` (21 characters at most) names it beside the card's previous/next arrows. The arrows sit at the card's outer edges and the card is pinned by its bottom edge, so they never move as text changes.
- On larger screens the card glides to where it hides the least of the map (`placeCard` in `src/cardPlacement.ts`). It holds still under the pointer, and moves only when another spot is clearly better. Self-check: `bun scripts/check-card-placement.ts`.
- The card shows no lot status or construction progress.
- Take every date from a deed, plat, county minutes or state filing. Say "most likely" where the date is inferred, as with land clearing.
- In titles, follow "Augusta Woods" or "Augusta Woods II" with "plat" or "HOA", so it is clear which is meant.
- Do not claim a "first new home sold to a family" for the Augusta Woods plat. 7482's sale on August 15, 2002 is the first in the Augusta Woods II plat. Leave out the Shaver lot purchases and the $1M sales.
- State filings name HOA directors only at formation (December 15, 2004). Later filings change the **statutory agent**, a different role; do not call those trustee changes.
- The only HOA cancellation card is the Augusta Woods HOA's in November 2017, its last card. The owner left out the 2009 cancellation of both HOAs. The timeline ends in January 2027 on "Future: Formalize the HOA".

---

## Development & Verification Commands

- Install dependencies: `bun install`
- Dev server: `bun run dev`
- Typecheck: `bun run typecheck` (`tsc --noEmit`)
- Production build: `bun run build` (`tsc --noEmit && vite build`)
