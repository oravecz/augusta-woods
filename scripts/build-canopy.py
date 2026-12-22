# /// script
# requires-python = ">=3.11"
# dependencies = ["laspy[lazrs]", "numpy", "pyproj", "rasterio", "scipy", "shapely"]
# ///
"""Offline reconstruction. Run uv run scripts/build-canopy.py /path/to/local/survey-cache."""

import json
import sys
from pathlib import Path

import laspy
import numpy as np
import rasterio
import shapely
from pyproj import Transformer
from rasterio.warp import Resampling, reproject
from scipy.ndimage import gaussian_filter, maximum_filter, uniform_filter
from scipy.spatial import cKDTree
from shapely.geometry import Polygon, shape

DATA = Path(__file__).resolve().parents[1] / "data/processed"
SITE = json.loads((DATA / "subdivision-manifest.json").read_text())
LON, LAT = SITE["centerWgs84"]
DX = SITE["coordinateConvention"]["metersPerDegLon"]
DZ = SITE["coordinateConvention"]["metersPerDegLat"]
W, D = 529, 210  # integer-meter grid with (0, 0) at the scene origin
# Approximate flight dates from the NAIP asset names. Use the later date
# where SW and SE were flown separately (June and September 2017).
SUMMERS = (2013.64, 2015.58, 2017.73, 2021.75, 2023.39, 2025.48)


def laser(cache, modern):
    # Interpolate bare earth within each flight. Never subtract the scene's exaggerated DEM.
    crs = 3753 if modern else 3734
    origin = Transformer.from_crs(4326, crs, always_xy=True).transform(LON, LAT)
    files = (
        [f"BN{x}0{y}.laz" for x in (1843, 1845, 1846, 1847) for y in (175, 176)]
        if modern
        else ["2006-5181.laz", "2006-5203.laz"]
    )
    samples = []
    for name in files:
        p = laspy.read(cache / name)
        use = (
            (abs(p.x - origin[0]) < 1820)
            & (abs(p.y - origin[1]) < 745)
            & ~np.asarray(p.withheld, bool)
            & np.isin(p.classification, (2, 5))
        )
        samples.append(np.column_stack([np.asarray(a)[use] for a in (p.x, p.y, p.z, p.classification)]))
    points = np.concatenate(samples)
    ground = points[points[:, 3] == 2]
    leaves = points[points[:, 3] == 5]
    tree = cKDTree(ground[:, :2])
    distance, near = tree.query(leaves[:, :2], 3, workers=4)
    above = (leaves[:, 2] - ground[near, 2].mean(axis=1)) * 1200 / 3937
    transform = Transformer.from_crs(crs, 4326, always_xy=True)

    def cells(points):
        lon, lat = transform.transform(points[:, 0], points[:, 1])
        return np.rint((LAT - lat) * DZ + D).astype(int), np.rint((lon - LON) * DX + W).astype(int)

    rows, cols = cells(leaves)
    valid = (
        (rows >= 0)
        & (rows < D * 2)
        & (cols >= 0)
        & (cols < W * 2)
        & (above > 2)
        & (above < 40)
        & (distance[:, 0] < 24)
    )
    heights = np.zeros((D * 2, W * 2), np.float32)
    np.maximum.at(heights, (rows[valid], cols[valid]), above[valid])
    # A dense winter crown intercepts more pulses than bare branches do.
    r, c = cells(ground)
    counts = np.histogram2d(r, c, bins=(D * 2, W * 2), range=((0, D * 2), (0, W * 2)))[0]
    return heights, uniform_filter(counts, 5)


def foliage(cache, year):
    # Read the fourth NAIP band as near infrared, not transparency.
    bands = np.zeros((4, D * 2, W * 2), np.float32)
    for side in ("sw", "se"):
        with rasterio.open(cache / f"{year}-{side}.tif") as src:
            reproject(
                src.read(),
                bands,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=rasterio.Affine(
                    1 / DX, 0, LON - (W + 0.5) / DX, 0, -1 / DZ, LAT + (D + 0.5) / DZ
                ),
                dst_crs="EPSG:4326",
                init_dest_nodata=False,
                resampling=Resampling.average,
            )
    red, green, _, infrared = bands
    ndvi = (infrared - red) / (infrared + red + 1)
    # Contrast separates textured crowns from smooth, equally green turf. Normalize per flight.
    contrast = np.sqrt(np.maximum(0, uniform_filter(green**2, 5) - uniform_filter(green, 5) ** 2))
    vegetation = ndvi > np.percentile(ndvi, 38)
    textured = (contrast > np.percentile(contrast[vegetation], 35)) | (green < np.percentile(green, 24))
    return uniform_filter((vegetation & textured).astype(np.float32), 5)


# Interpreted boundaries in scene meters, from the 1980s photo and the 1997 and 2002 aerials.
# The opening runs right up to the old lane. The field south of the estate is separate.
# fmt: off
WOODS = shapely.union_all([Polygon(ring) for ring in [
    [(-411,-178),(-128,-163),(492,-137),(535,-142),(535,215),(42,215),(-18,96),
     (-116,86),(-216,72),(-181,43),(-175,22),(-159,6),(-152,-59),(-31,-64),
     (-62,-104),(-120,-142),(-238,-147),(-295,-151),(-365,-147)],
    [(-328,-54),(-292,-63),(-254,-52),(-216,-44),(-234,-17),(-223,4),(-268,9)],
    [(-272,11),(-221,3),(-146,5),(-142,23),(-240,29)],
    [(-410,-175),(-352,-220),(-301,-220),(-320,-166)],
    [(-535,-215),(-435,-215),(-419,-178),(-535,-185)],
    [(-535,62),(-266,78),(-217,110),(-331,158),(-535,128)],
    [(-535,143),(-340,170),(-180,146),(-160,215),(-535,215)],
]])
# Isolated crowns identifiable in the early photographs, including the two conifers east of the pond.
SPECIMENS = [(-267,-141),(-252,-131),(-264,-112),(-282,-92),(-236,-97),(-240,-74),
             (-209,-137),(-193,-102),(-172,-92),(-145,-140),(-115,-108),(-99,-144)]
# fmt: on


def peaks(surface, spacing):
    smoothed = gaussian_filter(maximum_filter(surface, 3), 1.15)
    peak = maximum_filter(smoothed, spacing)
    r, c = np.nonzero((smoothed == peak) & (smoothed > 2.5))
    h = maximum_filter(surface, 5)[r, c]
    primary = sorted(zip(h.tolist(), r.tolist(), c.tolist()), reverse=True)
    if spacing == 7:
        # Closed stands can have a single dominant peak. Fit smaller crowns in
        # remaining holes only where high returns also support a canopy.
        r, c = np.nonzero(
            (surface > 5) & (smoothed > 5) & (uniform_filter((surface > 3).astype(float), 9) > 0.42)
        )
        primary.extend(sorted(zip(surface[r, c].tolist(), r.tolist(), c.tolist()), reverse=True))
    return primary


def reconstruct(cache):
    recent, ground = laser(cache, True)
    past, _ = laser(cache, False)
    summers = np.stack([foliage(cache, int(y)) for y in SUMMERS])
    green = summers[-2:].max(axis=0)
    old_top = maximum_filter(past, 9)
    cover = uniform_filter((maximum_filter(recent, 3) > 3).astype(np.float32), 11)
    leaf_cover = uniform_filter(green, 9)
    parcels = json.loads((DATA / "parcels_meters.geojson").read_text())["features"]
    lots = [shape(f["geometry"]) for f in parcels]
    index = shapely.STRtree(lots)
    houses = shapely.union_all(
        [
            shape(f["geometry"])
            for f in json.loads((DATA / "buildings_meters.geojson").read_text())["features"]
        ]
    ).buffer(1.6)
    shapely.prepare(houses)
    shapely.prepare(WOODS)
    rng = np.random.default_rng(43082)
    crowns = []
    # Reserve space around a fitted crown before fitting smaller neighbors.
    occupied = np.zeros_like(recent)
    historic = np.zeros_like(recent)
    offsets = np.arange(-10, 11)
    distances = np.hypot(offsets[:, None], offsets)

    def reserve(grid, r, c, radius):
        window = grid[r - 10 : r + 11, c - 10 : c + 11]
        np.maximum(window, radius - distances, out=window)

    def site(r, c):
        x, z = c - W, r - D
        point = shapely.Point(x, z)
        ids = index.query(point, predicate="within")
        props = parcels[ids[0]]["properties"] if len(ids) else {}
        return x, z, props.get("YRBUILT") or 0, WOODS.contains(point), len(ids) > 0

    def add(x, z, old, height, radius, start, end, form):
        crowns.append(
            [x, z, round(old, 1), round(height, 1), round(radius, 1), round(start, 2), round(end, 2), form]
        )

    for height, r, c in peaks(recent, 7):
        if not (10 <= c < 2 * W - 10 and 10 <= r < 2 * D - 10) or occupied[r, c] > 0 or height < 3.5:
            continue
        x, z, built, wooded, parcel = site(r, c)
        if not parcel or shapely.contains_xy(houses, x, z) or (green[r, c] < 0.08 and cover[r, c] < 0.35):
            continue
        # Estimate crown size from local canopy closure and height, then split crowded peaks.
        closure = 0.65 * cover[r, c] + 0.35 * leaf_cover[r, c]
        radius = np.clip(1.1 + 0.165 * height + 1.6 * closure, 1.5, 8)
        evergreen = ground[r, c] < 1.45 and height < 22 and cover[r, c] > 0.24
        if evergreen:
            radius *= 0.72
        form = 2 if evergreen else int(height > 14 and closure > 0.56)
        reserve(occupied, r, c, radius * 1.03 + 0.85)
        old = min(height, float(old_top[r, c]))
        if old < 4 or (height < 8 and old_top[r, c] > height * 1.6):
            old = 0
        if old >= 8 and (wooded or x < -340 or any(np.hypot(x - a, z - b) < 7 for a, b in SPECIMENS)):
            start = 1984
        else:
            # The first textured summer is an upper bound on establishment. Allow a
            # sapling several years below image resolution, bounded by the lot build.
            visible = [y for y, score in zip(SUMMERS, summers[:, r, c]) if score > 0.32]
            first = visible[0] if visible else SUMMERS[-1]
            start = min(first - 2, 2026 - (height - 1.8) / 0.65)
            if old:
                start = min(start, 2006 - (old - 1.8) / 0.65)
            start = max(1985, built, start + rng.uniform(-1, 0.3))
            if start >= 2006:
                old = 0
        if start <= 2006:
            reserve(historic, r, c, max(4, radius + 1))
        add(x, z, old, height, float(radius), start, 0, form)

    # Trees still present at buildout but lost by 2026. A single dull summer cannot
    # establish removal. Look for the last supported crown and interpolate to the next flight.
    for height, r, c in peaks(past, 9):
        if not (10 <= c < 2 * W - 10 and 10 <= r < 2 * D - 10) or height < 7 or historic[r, c] > 0:
            continue
        x, z, built, wooded, parcel = site(r, c)
        if (
            cover[r, c] > 0.35
            or not parcel
            or shapely.contains_xy(houses, x, z)
            or (not wooded and height < 10)
        ):
            continue
        seen = [y for y, score in zip(SUMMERS, summers[:, r, c]) if score > 0.34]
        last = seen[-1] if seen else 2006
        # The scene eases out a crown over 0.18 years. Keep it intact through
        # its final positive observation, even in the last growing season.
        end = rng.uniform(last + 0.2, next(y for y in (*SUMMERS, 2026) if y > last) - 0.05)
        radius = min(7, 1.6 + 0.2 * height)
        reserve(historic, r, c, radius + 1.5)
        add(x, z, height, height, radius, 1984 if wooded else 1986, end, int(height > 14))

    # Backfill only parts of the traced stands where development removed the old canopy.
    # 2006 is an upper bound for these losses. The scene refines it by road, phase and lot.
    for i, (x, z) in enumerate(SPECIMENS):
        if historic[z + D, x + W] == 0:
            add(x, z, 14, 14, 3.6 if i < 2 else 5, 1984, 2006, 2 if i < 2 else 0)
            reserve(historic, z + D, x + W, 7)
    for r, c in rng.integers([10, 10], [2 * D - 10, 2 * W - 10], size=(48000, 2)).tolist():
        if historic[r, c] > 0 or not shapely.contains_xy(WOODS, c - W, r - D):
            continue
        x, z, built, _, _ = site(r, c)
        if old_top[r, c] > 9 or (built and built < 1984):
            continue
        height = rng.uniform(15, 26)
        reserve(historic, r, c, 7.4)
        add(x, z, height, height, rng.uniform(4.8, 6.6), 1984, 2006, 1)

    return crowns


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: uv run scripts/build-canopy.py /path/to/local/survey-cache")
    rows = reconstruct(Path(sys.argv[1]))
    (DATA / "canopy.json").write_text(
        "[\n" + ",\n".join(json.dumps(row, separators=(",", ":")) for row in rows) + "\n]\n"
    )
    print(f"{len(rows)} estimated crowns, {sum(not row[6] for row in rows)} before 2026 site exclusions")
