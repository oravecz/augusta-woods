# augusta-woods

## Spatial Data Artifacts & Pipeline Role

To reconstruct the 1990–2026 transformation of the **Augusta Woods subdivision** (Augusta Woods Ct, Augusta Woods Ter, and Frasier Rd; ZIP `43082`, Genoa Township, Delaware County, Ohio), this project ingests raw GIS vector layers, elevation datasets, and historical imagery into `/data/raw/`.

### 1. Vector & Parcel Artifacts (`/data/raw/*.geojson`)
Fetched automatically from the [Delaware County GIS REST MapServer](https://delco-gis.org) via `fetch-augusta-woods.ts` (reprojected from native `EPSG:3734` to `WGS84` / `EPSG:4326` before local meter conversion):

* **`subdivisions.geojson` (Layer 9):** Official recorded polygon boundaries for all Augusta Woods phases. Used to define the master spatial clipping mask and determine phase-by-phase land-clearing sequence.
* **`parcels.geojson` (Layer 0):** Individual lot boundaries and Delaware County Auditor attributes (including `Year Built`, parcel IDs, and structural metadata). Drives the chronological start and completion timestamps for each home's construction animation.
* **`addresses.geojson` (Layer 1):** Geocoded situs address points for Augusta Woods Ct, Augusta Woods Ter, and Frasier Rd. Used for spatial verification, camera waypoint targeting, and linking Auditor property records to 3D house meshes.
* **`streets.geojson` (Layer 2):** Road centerline geometry and right-of-way alignments. Used to cut and texture the road network during the 2002 infrastructure development keyframe.
* **`buildings.geojson` (Layer 3):** 2D structural footprints of completed residences. Used to align and ground-truth the 3D house meshes reconstructed from 2026 oblique aerial photography, as well as generate excavated basement and foundation shells.
* **`contours_2ft.geojson` (Layer 4):** High-resolution 2-foot elevation contour lines. Used alongside LiDAR DEMs to verify lot grading, drainage swales, and retention pond geometry.

### 2. Elevation & Canopy Artifacts (LiDAR / DEM)
Sourced from the [OGRIP Data Download Portal](https://ohio.gov) and [Delaware County GIS](https://delaware.oh.us):

* **Bare-Earth Digital Elevation Model (DEM):** Provides the baseline terrain surface (`ground.tif`), smoothed for the 1990s pre-development topography and morphed into graded lot pads and road cuts for the 2002–2026 states.
* **Classified LiDAR Point Clouds (`LAS`/`LAZ`):** Used to extract exact roof ridge elevations, validate 2026 building heights, and measure surviving mature tree heights along ravine and perimeter buffers.

### 3. Historical Orthoimagery & Plats
Sourced from the [Delaware County GIS Data Hub](https://arcgis.com), [DALIS Archives](https://dalisproject.org), and [Delaware County Plat & Survey Finder](https://delaware.oh.us):

* **1991 & 1997 Historical Orthophotos:** Ground-truth aerial imagery of the pre-development farmland and woodlots. Converted into vegetation density masks to procedurally scatter native Ohio hardwood trees (`InstancedMesh`) prior to clearing.
* **2002 & 2006 Historical Orthophotos:** Mid-timeline visual keyframes capturing initial road grading, utility trenching, active home framing, and progressive lot completion.
* **Recorded Subdivision Plats:** Engineering plat drawings confirming exact section phasing, utility easements, and original lot grading contours.


