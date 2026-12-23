# augusta-woods

## GitHub Pages

Run `bun install --frozen-lockfile` and `bun run build:pages` to build the site in `dist/`. The Pages build omits source maps and uses relative URLs so the scene, terrain and photos load under `/augusta-woods/`. The build uses the checked-in data and needs no GIS downloads.

The [GitHub Pages workflow](.github/workflows/pages.yml) checks pull requests into `develop`. Once **Settings → Pages → Build and deployment → Source** is set to **GitHub Actions**, pushes to `develop` publish the site. To publish without another push, run **Actions → GitHub Pages → Run workflow** on `develop`. Deployment is skipped while Pages is disabled.

Publishing makes the site's files, including parcel records, ownership history and elevation photos, publicly accessible on this account. Review the county terms below before enabling Pages.

## Spatial Data Artifacts & Pipeline Role

To reconstruct the 1984–2027 transformation of the **Augusta Woods subdivision** (Augusta Woods Ct, Augusta Woods Ter, and Frasier Rd; ZIP `43082`, Genoa Township, Delaware County, Ohio), this project combines GIS vector layers, a ground elevation model and historical imagery. The canopy reconstruction uses a separate local survey cache.

### 1. Vector & Parcel Artifacts (`/data/raw/*.geojson`)
Fetched automatically from the [Delaware County GIS REST MapServer](https://delco-gis.org) via `fetch-augusta-woods.ts` (reprojected from native `EPSG:3734` to `WGS84` / `EPSG:4326` before local meter conversion):

* **`subdivisions.geojson` (Layer 9):** Official recorded polygon boundaries for all Augusta Woods phases. Used to define the master spatial clipping mask and determine phase-by-phase land-clearing sequence.
* **`parcels.geojson` (Layer 0):** Individual lot boundaries and Delaware County Auditor attributes (including `Year Built`, parcel IDs, and structural metadata). Drives the chronological start and completion timestamps for each home's construction animation.
* **`addresses.geojson` (Layer 1):** Geocoded situs address points for Augusta Woods Ct, Augusta Woods Ter, and Frasier Rd. Used for spatial verification, camera waypoint targeting, and linking Auditor property records to 3D house meshes.
* **`streets.geojson` (Layer 2):** Road centerline geometry and right-of-way alignments. Used to cut and texture the road network during the 2002 infrastructure development keyframe.
* **`buildings.geojson` (Layer 3):** 2D structural footprints of completed residences. Used to align and ground-truth the 3D house meshes reconstructed from 2026 oblique aerial photography, as well as generate excavated basement and foundation shells.
* **`contours_2ft.geojson` (Layer 4):** High-resolution 2-foot elevation contour lines. Used alongside LiDAR DEMs to verify lot grading, drainage swales, and retention pond geometry.

### Construction chronology

The homes use [reviewed permit and compliance evidence](docs/construction-history.md) through `src/data/constructionTiming.ts`, rather than synthetic within-year offsets. The offline [chronology](data/processed/construction_history.json) covers all 44 residences: 35 of the 42 subdivision homes have dated permit evidence, and 21 have a documented final zoning certificate or passed original site inspection. Other endpoints remain explicitly estimated. A permit is a start proxy, not an observed first digging date; zoning approval is identified separately from physical completion.

Recorded foundation and site inspections anchor the animation, trucks, excavation, canopy clearance and camera. The inspector shows each date's basis and flags estimates. Timeline cadence is derived from the same windows, including 7504 through October 2006 and 7572's August 2015 permit through its estimated 2016 finish. Intermediate stages without observations remain estimates.

See the chronology guide for the original files, complete per-home table, uncertainty, source corrections and regeneration commands. Verification includes `bun scripts/check-construction-timing.ts`, `bun scripts/check-construction-camera.ts` and `bun scripts/check-construction-rendering.ts`.

### Drive A and Drive B

The [Augusta Woods II plat](https://files.delco-gis.org/plats/C2586.pdf), recorded August 28, 2001, names two private common-access drives. Drive A serves lots 5604–5607 (today 7572, 7566 and 7560 Augusta Woods Terrace); Drive B serves lots 5612–5614 (7475, 7479 and 7483). Sheet 2 cites their maintenance agreements, instruments 200100030301 and 200100030302, and explicitly keeps the drives private.

As confirmed by the owner on December 23, 2026, each of lots 5604–5607 carries a **1/4 share** of Drive A's maintenance costs; each of lots 5612–5614 carries a **1/3 share** of Drive B's. These shares follow the original platted lots. The home at 7566 occupies both lots 5605 and 5606, which together carry a 1/2 share of Drive A's costs.

`src/data/sharedDrives.ts` holds their approximate narrow track centerlines, traced from the county's spring 2002 aerial and checked against the plat. The model estimates their appearance alongside Terrace grading in early to mid-2001; the plat date governs their labels and narrative, and is not asserted as a construction or paving date. Both surfaces follow the DEM, clear trees at grading and carry the affected homes' construction traffic. The Streets control hides their surfaces and labels. Verification is included in `check-construction-rendering.ts` and `check-canopy.ts`.

### 2. Ground elevation and tree cover

The USGS 3DEP bare-earth DEM supplies the ground surface. The scene uses the same terrain sampler for trees and homes. Only the ground relief is exaggerated.

* The 1980s photo shows a broad open lawn east of the pond, scattered trees, a narrow belt along the north edge, a second opening between the lanes and dense woods to the southeast. The [1997](https://www.arcgis.com/home/item.html?id=b2e38253a87b42da9d7ced260c6c4ab9) and [2002](https://www.arcgis.com/home/item.html?id=3747913b5f074d48ade1e952845adb99) county aerials help locate those edges against the pond, lanes and buildings. The late 1980s pattern is an estimate for the January 1984 opening.
* The [2006 USGS Ohio North survey](https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/legacy/OH_NORTH_2006/LAZ/) and [2026 county LiDAR](https://www.arcgis.com/home/item.html?id=cf97022b81744d82a38c2937aee1d207) provide heights above nearby ground returns. The model fits crown centers to local high points and estimates neighboring crowns in continuous stands.
* [USDA NAIP growing-season imagery](https://planetarycomputer.microsoft.com/dataset/naip) from 2013, 2015, 2017, 2021, 2023 and 2025 helps distinguish crowns from lawns using near-infrared response and local texture. A bare winter photograph alone never triggers a removal.

`data/processed/canopy.json` stores rows of `[x, z, height2006, height, radius, start, end, form]` in scene meters and decimal years. Zero in the 2006 height or end column means no earlier estimate or no known loss, respectively. Form 0 is open-grown broadleaf, 1 is woodland broadleaf and 2 is conifer. The year 2006 in the end column marks pre-survey losses within traced stands. Their precise clearance follows grading and construction in `src/scene/forest.ts`.

The positions represent approximate crown centers. Trunk locations, crown widths, forms and dates between observations are inferred. A fixed seed fills gaps within the historic woodland boundaries where development removed the trees. Scrubbing preserves surviving trees and introduces later landscaping. Site exclusions protect the pond, roads, buildings, active lanes and truck routes.

### Rebuilding the canopy

The app and production build use the included JSON. Only regeneration requires Bash, curl, unzip, jq and [uv](https://docs.astral.sh/uv/). Run from the repository root with the processed GIS layers in place. The download step reuses existing files in the cache.

```sh
cache="$HOME/.cache/augusta-woods/canopy"
bash scripts/fetch-canopy.sh "$cache"
uv run scripts/build-canopy.py "$cache"
bun scripts/check-canopy.ts
```

The Delaware County, Ohio Auditor's GIS Office provided the county aerials and 2026 LiDAR used for reference. Keep the survey files outside the project. The [county terms](https://www.arcgis.com/home/item.html?id=cf97022b81744d82a38c2937aee1d207) restrict sale and distribution of its data and services. Review those terms before publishing derived work.
