#!/usr/bin/env bash
# Download survey inputs outside the project. See README for sources and terms.
set -euo pipefail
cache=${1:?Usage: bash scripts/fetch-canopy.sh /path/to/local/survey-cache}
mkdir -p "$cache"
cd "$cache"

usgs=https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/legacy/OH_NORTH_2006/LAZ
for tile in 5181 5203; do
  if [[ ! -s 2006-$tile.laz ]]; then
    curl -fsSL --retry 3 "$usgs/USGS_LPC_OH_NORTH_2006_00$tile.laz" -o "$tile.part"
    mv "$tile.part" "2006-$tile.laz"
  fi
done

for tile in BN{1843,1845,1846,1847}0{175,176}; do
  if [[ ! -s $tile.laz ]]; then
    curl -fsSL --retry 3 "https://files.delco-gis.org/LiDAR/LAZ/$tile.zip" -o "$tile.zip"
    unzip -p "$tile.zip" "$tile.laz" > "$tile.part"
    mv "$tile.part" "$tile.laz"
  fi
done

# Clip just the scene and a small border from the two adjoining NAIP quarter quads.
api=https://planetarycomputer.microsoft.com/api
token=""
export GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR GDAL_HTTP_TIMEOUT=60
for year in 2013 2015 2017 2021 2023 2025; do
  for side in sw se; do
    [[ -s $year-$side.tif ]] && continue
    if [[ -z $token ]]; then
      curl -fsSL --retry 3 "$api/stac/v1/search?collections=naip&bbox=-82.9432,40.148488,-82.9308,40.15226&limit=70" -o naip.json
      token=$(curl -fsSL --retry 3 "$api/sas/v1/token/naip" | jq -er .token)
    fi
    href=$(jq -er --arg year "$year" --arg side "_${side}_" '
      .features[] | select((.properties["naip:year"] | tostring) == $year and (.id | contains($side)))
      | .assets.image.href' naip.json)
    uvx --from rasterio rio clip --geographic --bounds '[-82.94365,40.14825,-82.93035,40.15250]' \
      "/vsicurl/$href?$token" "$year-$side.part.tif" --overwrite
    mv "$year-$side.part.tif" "$year-$side.tif"
  done
done
