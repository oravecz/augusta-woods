# AGENTS.md — Augusta Woods 3D Scrollytelling Guide

This repository reconstructs the **1984–2026** development of the **Augusta Woods** subdivision (Genoa Township, Delaware County, Ohio) as a Three.js WebGPU (with WebGL2 fallback) interactive 3D scrollytelling experience built from real GIS vector layers, USGS 3DEP DEM elevation data, and property elevation imagery.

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

Every home enrolled in the detailed construction routine must follow this **9-month (`0.75` year = 39 weeks = 19.5 two-week steps)** multi-stage build standard, ending at its Delaware County Auditor `YRBUILT` timestamp (`buildStart = yearBuilt - 0.75`, `buildEnd = yearBuilt`):

### Stage 1 — Site Prep, Basement Excavation & Formwork (`p: 0.00 → 0.20`, ~8 weeks)
1. **Temporary gravel construction drive** and orange perimeter stakes appear along the lot's driveway approach.
2. **Terrain excavation cutout** opens cleanly inside the residence's GIS basement footprint (`terrain.ts` local alpha-tested mask) revealing a 3D recessed red-clay excavation pit whose floor descends as digging progresses.
3. **Articulated Backhoe / Excavator** tracks onto the lot from the street, stations at the excavation rim, and runs continuous scoop-and-swing cycles digging excavation dirt out of the basement pit.
4. **Dump Truck dirt hauling:** A tandem-axle dump truck animates driving **into** the property empty along the real GIS street network (`Africa Rd → Augusta Woods Ct → Augusta Woods Ter → lot driveway`), pauses beside the backhoe while its bed fills with excavated dirt, and drives **out** loaded carrying the dirt away.
5. **Basement Wall Formwork (`p: 0.14 → 0.20`):** Once digging finishes and the backhoe departs, inner/outer plywood-and-steel concrete wall forms assemble progressively around the entire basement perimeter.

### Stage 2 — Concrete Basement Wall Pour & Curing (`p: 0.20 → 0.36`, ~6 weeks)
1. **Concrete Mixer Truck** animates driving **into** the property along the real street network with a visibly rotating spiral-striped mixing drum.
2. Parked beside the forms, its rear discharge chute swivels and pours gray wet concrete into the basement perimeter forms; poured concrete walls and footings rise smoothly inside the forms and transition from dark wet concrete to light cured concrete.
3. The concrete truck drives **out** along the street network when pouring completes; formwork strips cleanly (`p: 0.31 → 0.35`) and perimeter backfill closes the outer excavation gap once the first floor closes over the basement.

### Stage 3 — Stick-Built Framing: Floors, Stud Walls & Roof Trusses (`p: 0.36 → 0.70`, ~13 weeks)
- **Strict Rule — Open Stick Framing Only:** Never animate solid extruded blocks during framing. Framing must be built from open, see-through pine lumber sticks (`InstancedMesh`) so daylight, studs, window/door headers, and roof trusses are clearly visible.
1. **Lumber Delivery Flatbed Truck** drives into the property loaded with strapped pine lumber bundles, drops off a staged timber stack by the driveway, and drives out empty.
2. **Animated Framing Crew** (high-vis vests & hard hats) works sequentially across the active deck, walls, and roofline.
3. **Assembly sequence:**
   - 1st-floor rim & parallel floor joists → OSB plywood subfloor sheets (`0.36 → 0.425`)
   - 1st-floor open stud walls (sill plate, individual 2×6 vertical studs, double top plate, window/door/garage rough openings with king studs & headers) (`0.42 → 0.51`)
   - 2nd-floor joists & OSB subfloor deck over the 2-story block (`0.51 → 0.56`)
   - 2nd-floor open stud walls & portico structural posts (`0.56 → 0.625`)
   - Open pitched stick roof trusses, ridge beams, hip rafters, ceiling chords, king posts, diagonal web struts, and dormer framing (`0.62 → 0.70`)

### Stage 4 — Roof Sheathing, Shingles, Elevation-Photo Siding & Finish (`p: 0.70 → 1.00`, ~12 weeks)
1. **Contractor Work Van** (with roof ladder rack) drives into the property during roofing/siding installation, makes a mid-stage supply run, and drives cleanly off the property as completion approaches (`p: 0.945 → 0.99`).
2. **Roof (`0.70 → 0.84`):** OSB roof sheathing closes over the open timber trusses (`0.70 → 0.76`), followed by the finished shingled hipped roof, white fascia trim, dormers, and roof accents matching the elevation photos (`0.76 → 0.84`).
3. **Exterior Siding & Above-Grade Foundation Cladding (`0.78 → 0.96`):** Elevation-photo-textured siding and portico/balcony trim wrap bottom-up over the inset stick-framed skeleton (1st floor → 2nd floor) with zero Z-fighting. Foundation walls exposed above finished grade continue the same elevation image down to the terrain, so no raw concrete remains exposed once completed.
4. **Site Finish (`0.91 → 1.00`):** Gravel construction drive transitions to finished residential concrete, staging/stakes clear away, lot turf restores, and the roof address badge appears.

### Vehicle Movement Standard
- All construction trucks (backhoe transport, dump truck, concrete mixer, lumber flatbed, finish contractor van) must travel along the real GIS street polyline (`TerrainRoadPath` in `src/scene/constructionVehicles.ts`), hugging USGS 3DEP terrain elevation and slope pitch with rolling wheels, turning cleanly into and out of the lot's driveway without overlapping each other in the driveway.

---

## Timeline & Scroll Cadence Standard

- **Staggered Multi-Rate Scroll Strategy (`src/scene/timeline.ts`):** Because multi-year stretches have little or no residential construction, scroll speed adapts automatically to real subdivision activity across **274 total scroll positions** (`100px` per step):
  - `1984.00 → 1999.25` (Two tracts: Wagner and Rumbaugh, then Block and Pingue): **~6 months / step** (`30` steps)
  - `1999.25 → 2006.17` (Phase 1 & 2 active home buildout — 41 homes including 7504): **exact 2 weeks / step** (`1 / 26` year, `180` steps — ~19.5 steps per 9-month home build)
  - `2006.17 → 2014.15` (Quiet post-buildout maturation): **~6 months / step** (`16` steps)
  - `2014.15 → 2015.15` (Final lot infill build — 7572 Augusta Woods Ter): **exact 2 weeks / step** (`1 / 26` year, `26` steps)
  - `2015.15 → 2026.00` (Canopy maturation to present day): **~6 months / step** (`22` steps)
- **Scroll Track & Slider Parity:** `#scrolly-track` (`TOTAL_TIMELINE_STEPS * 100px + 100vh`) and `#year-slider` (`0..TOTAL_TIMELINE_STEPS`) both map 1-to-1 onto the staggered step index so active construction eras receive high-resolution scrubbing precision while quiet stretches remain quick to traverse.
- **Continuous Playback:** `Play` advances `targetYear` every frame at a constant one step per `PLAYBACK_SECONDS_PER_STEP`, never in discrete jumps, so the playhead, scrollbar, trucks and camera do not pause between steps. Scrolling and slider dragging also land between steps; only the step buttons, arrow keys and era jumps snap to whole steps. `displayYear` eases toward `targetYear` in every case except slider dragging, which is immediate.
- **UI Controls:** Timeline slider (`#year-slider`), dynamic step buttons (`◀ -6m` / `+6m ▶` in quiet eras, `◀ -2w` / `+2w ▶` during build periods), `Play/Pause` (`Space`), and `ArrowLeft`/`ArrowRight` keys stay synchronized with the scroll track and display the active cadence (`2 wks/step · Home Build` vs `~6 mos/step · Quiet Era`) alongside month/week (`Apr 2005 · Wk 14`).

### Continuous Drone Camera Choreography (`src/scene/cameraPath.ts`)
- **Never stop or dwell statically in one spot.** Camera motion across `1984–2026` uses a **C¹-continuous non-uniform cubic Hermite spline** parameterized over the staggered scroll progress (`yearToProgress(displayYear)`), evaluated every frame with critically damped smoothing and a subtle organic aerial drift.
- **Highlight active changes:** Waypoints flow chronologically to where construction actually occurs — sweeping from the wooded overview into Frasier Rd (2000–2001 Phase 1 boom) → Augusta Woods Ct & Terrace (2002–2004 Phase 2) → diving along Augusta Woods Ter into a continuous ~150° close-up orbit around **7504 Augusta Woods Ter** (`2005.25 → 2006.05`) → pulling back over the established subdivision → sweeping around **7572 Augusta Woods Ter** (2014–2015 final infill) → rising into a wide present-day panorama (2026).
- **Terrain clearance:** Every camera spline evaluation enforces minimum clearance above the USGS 3DEP terrain surface so dives and orbits never clip the ground.

---

## Neighborhood Coverage & Rollout Architecture

- **Active Full-Detail Neighborhood Scope:** All **22 primary platted residences on Augusta Woods Ct and Augusta Woods Ter** are enrolled in the elevation-photo / architectural texturing, pitched hipped roof, flush foundation cladding, and 9-month 4-stage multi-step construction routine:
  - **7504 Augusta Woods Ter** uses the bespoke hero routine (`src/scene/construction7504.ts`) with custom portico, wrought-iron balcony, and arched front dormer; its walls use the shared elevation wrap.
  - **All 21 other primary platted homes on Augusta Woods Ct & Augusta Woods Ter** (`4802`, `4832`, `4858`, `4863`, `4882`, `4889`, `4900`, `4907`, `4918`, `7475`, `7479`, `7482`, `7483`, `7528`, `7553`, `7560`, `7566`, `7572`, `7582`, `7601`, `7604`) use the generalized flush polygon builder (`src/scene/constructionHome.ts`) paired with their verified architectural style & elevation-photo profiles (`src/scene/homeCatalog.ts`, calibrated from `/elevations/` and Google Earth).
  - **Excluded legacy parcel:** `4914 Augusta Woods Ct` (1988, outside the platted subdivision) renders as a standard non-textured property like Frasier Rd homes (`findHomeStyleProfile` returns `null`).
  - Legacy pre-1990 home `7528 Augusta Woods Ter` (built 1985) rises plainly in the half year before its `YRBUILT`, with no build stages, because it predates the roads the trucks use; the 21 homes built from 2000–2015 stagger naturally within their Auditor `YRBUILT` years and share a pooled construction vehicle fleet (`src/scene/constructionFleet.ts`, driving along real GIS street polylines via `buildLotAccessPlan`) and a unified multi-lot dynamic terrain excavation cutout layer (`src/scene/terrain.ts`).
  - Elevation filter: `PILOT_ELEVATION_STREET_NUMBERS = null` in `src/data/elevationsLoader.ts` (still guarding Frasier Rd duplicate street numbers `7566` and `7582`).
- **Expanding to Frasier Rd:** Add Frasier Rd elevation photos (`<street num>_<directional>.jpg` with parcel disambiguation) and style profiles to `homeCatalog.ts`, and extend `buildLotAccessPlan` (`src/scene/constructionVehicles.ts`) to route trucks along Frasier Rd.

---

## Pre-Development Landscape (1984–2001)

- **Two tracts:** the timeline opens in January 1984 with the two properties on the county's **1981 tax map** (Forrest Wagner 24.90 ac north, James A. Rumbaugh 25.00 ac south). Each is tinted in the color of the phase it became, and the tint fades as that phase is cleared. `FARM_LABELS` in `src/scene/preDevelopment.ts` names the owner at each date.
- **Tree cover** follows the 1980s photo. Keep the western lawn and the gap between the lanes open, the north tree belt intact and the southeast heavily wooded. Neither tract was actively farmed in this period. Call them "land" on screen. See the README for canopy sources and regeneration. Self-check with `bun scripts/check-canopy.ts`.
- **Pond by Africa Rd** (`src/scene/pond.ts`): two outlines traced from county aerials. The wide 1980s pond, still there in 1997, shows from 1984; today's narrower, longer one, first seen in 2002, replaces it while Augusta Woods Ter is graded (`2001.05 → 2001.6`, inferred). Each is about 0.84 acres. The bank slope is a guess. Self-check: `bun scripts/check-pond.ts`.
- **Neighbors' earlier owners** (`src/scene/landOwners.ts`): `HOLDINGS` gives each owner's name, color, dates and land; `ZONE_SINCE` gives the date each of today's neighbors begins. Before that date the neighbor's name, lot lines, streets and legend entry stay hidden and its woods stand. Owners come from the county's 1981 and 1993 tax maps, dates from Auditor transfers and plats. Do not show a present-day name before its date. `OPEN_FIELDS` keeps trees off the fields the 1997 aerial shows on the Henderson and Westervelt land. Self-check: `bun scripts/check-land-owners.ts`.
- **Northern tract's east end** (`BLOCK_EAST_END`, 10 acres) went to M/I Schottenstein Homes for Highland Lakes. The date (`SCHOTTENSTEIN_BOUGHT = 1988.8`) is estimated from deed-book numbers; replace it if the deeds (Books 506/34 and 507/284) turn up.
- **Africa Rd edge:** the Augusta Woods plat runs to the middle of the road. `trimToRoadside` ends it at the roadside, in line with Augusta Woods 2 and the land to the south.
- **Nothing is built in January 1984.** The USGS Galena map revised from 1980 photos (source URL in `preDevelopment.ts`) shows no lane, barns or houses at these sites. Each driveway arrives with its house; the barns' arrival with the 1985 house is a guess. The same map marks one building on the northern tract by Africa Rd, near scene `(-271, -57)`, which the scene does not have.
- `src/scene/preDevelopment.ts` holds the driveways and barns that predate the subdivision, traced from the Delaware County Auditor **1997 aerial** (source URL in the file). Trace from a dated aerial; do not invent routes.
- **Blocks' lane** (Africa Rd → 7528 → two barns): the barns come down before 7482 breaks ground on barn 1's site (`2001.09`); the lane fades as Augusta Woods Ter is graded. Its second Africa Rd entrance fades out `1990 → 1998`: worn in an aerial from 1988 or later, nearly gone in the 1997 one.
- **Pingue driveway** (Africa Rd → 4914): the straight section fades as Augusta Woods Ct is graded; the wooded loop stays to 2026 as 4914's driveway.
- **Acreage:** the hover card shows the tract each family owned at that date (`PRE_PLAT_ACRES` in `src/data/propertyOwnership.ts`), not today's lot. Self-check: `bun scripts/check-lot-acreage.ts`.
- Barn footprints are measured. Their heights and wall color are guesses.
- Self-check: `bun scripts/check-pre-development.ts`.

---

## Narrative Cards

- The narrative card (`ERA_CHAPTERS` in `src/main.ts`) describes only key events in the history of Augusta Woods and its two homeowners' associations. No app tips, technical notes or home descriptions.
- Take every date from a deed, plat, county minutes or state filing. Say "most likely" where the date is inferred, as with land clearing.
- "First new home" excludes Frasier Rd. Leave out the Shaver lot purchases and the $1M sales.

---

## Development & Verification Commands

- Install dependencies: `bun install`
- Dev server: `bun run dev`
- Typecheck: `bun run typecheck` (`tsc --noEmit`)
- Production build: `bun run build` (`tsc --noEmit && vite build`)
