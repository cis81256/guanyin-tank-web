#!/usr/bin/env python3
"""
build_gis_chunk.py
Build a decoupled 2400m x 2400m Guanyin (Taoyuan) full coastal-to-inland GIS chunk:
Inland farmland & village -> Highway 15 / 61 -> Coastal dunes -> Baishajia Lighthouse -> Guanyin Beach -> Taiwan Strait.
"""
import argparse
import io
import json
import math
import random
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
NLSC_WMTS_URL = "https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}"
TIMEOUT = 22
MASK_SIZE = 1024
HEIGHT_SIZE = 384


def latlon_to_local(lat, lon, c_lat, c_lon):
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(c_lat))
    return (lon - c_lon) * m_lon, -(lat - c_lat) * m_lat


def poly_area(pts):
    if len(pts) < 3:
        return 0.0
    a = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


def fetch_osm_real(lat, lon, size_m):
    """Fetch real Guanyin OSM roads, buildings, farmlands, waterways."""
    dlat, dlon = deg_per_meter(lat)
    half = size_m * 0.52
    s, n = lat - half * dlat, lat + half * dlat
    w, e = lon - half * dlon, lon + half * dlon
    bbox = f"{s:.6f},{w:.6f},{n:.6f},{e:.6f}"
    query = (
        f"[out:json][timeout:20];("
        f'way["highway"~"motorway|trunk|primary|secondary|tertiary|unclassified|residential|service"]({bbox});'
        f'way["landuse"~"farmland|paddy|meadow|orchard|farmyard"]({bbox});'
        f'way["building"]({bbox});'
        f'way["waterway"~"river|stream|canal|ditch|drain"]({bbox});'
        f");(._;>;);out body;"
    )
    headers = {
        "User-Agent": "GuanyinTankSimulator/1.0 (https://cis81256.github.io/guanyin-tank-web/)",
        "Accept": "application/json",
    }
    for url in OVERPASS_URLS:
        try:
            r = requests.post(url, data={"data": query}, headers=headers, timeout=TIMEOUT)
            r.raise_for_status()
            data = r.json()
            els = data.get("elements", [])
            if len(els) > 20:
                print(f"[OSM] Fetched {len(els)} REAL Guanyin elements from {url}")
                return data
        except Exception as exc:
            print(f"[OSM] {url} failed ({exc})")
    return None


def parse_real_osm(data, c_lat, c_lon, size_m):
    nodes = {}
    for el in data.get("elements", []):
        if el.get("type") == "node":
            nodes[el["id"]] = latlon_to_local(el["lat"], el["lon"], c_lat, c_lon)

    roads, farmlands, waterways, buildings = [], [], [], []
    half = size_m * 0.52

    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        pts = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
        if len(pts) < 2:
            continue

        if "highway" in tags:
            hw = tags["highway"]
            width = 13.0 if hw in ("motorway", "trunk") else (10.5 if hw in ("primary", "secondary") else (8.0 if hw in ("tertiary", "unclassified") else 5.8))
            is_main = hw in ("motorway", "trunk", "primary", "secondary", "tertiary")
            # Decimate long polylines lightly for crisp WebGL rendering
            clipped = [[round(x, 1), round(z, 1)] for x, z in pts if abs(x) <= half and abs(z) <= half]
            if len(clipped) >= 2:
                roads.append({"pts": clipped, "width": width, "main": is_main, "name": tags.get("name", "")})
        elif tags.get("landuse") in ("farmland", "paddy", "meadow", "orchard", "farmyard"):
            if len(pts) >= 3:
                farmlands.append([[round(x, 1), round(z, 1)] for x, z in pts])
        elif "waterway" in tags:
            ww = tags["waterway"]
            width = 12.0 if ww in ("river", "canal") else (7.0 if ww == "stream" else 4.2)
            waterways.append({"pts": [[round(x, 1), round(z, 1)] for x, z in pts], "width": width})
        elif "building" in tags and len(pts) >= 3:
            area = poly_area(pts)
            if area < 14.0 or area > 8000.0:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            if abs(cx) > size_m * 0.48 or abs(cz) > size_m * 0.48:
                continue
            try:
                levels = float(tags.get("building:levels", 1))
            except ValueError:
                levels = 1.0
            btype = tags.get("building", "yes")
            is_light = btype in ("shed", "barn", "greenhouse", "hut", "garage", "roof")
            is_heavy = btype in ("apartments", "industrial", "commercial", "warehouse", "school", "public")
            destructible = (is_light or area <= 65.0) and (levels < 2.0) and (not is_heavy)
            height = max(3.2, min(22.0, levels * 3.4)) if not destructible else min(3.6, max(2.6, levels * 3.0))
            buildings.append({
                "pts": [[round(x, 1), round(z, 1)] for x, z in pts[:12]],
                "height": round(height, 1),
                "area": round(area, 1),
                "destructible": destructible,
                "material": "tin" if (destructible and btype in ("shed", "greenhouse", "roof")) else ("brick" if destructible else "rc"),
                "kind": btype,
            })

    # Cap buildings to 220 closest/largest so mobile WebGL stays 60fps
    if len(buildings) > 220:
        buildings.sort(key=lambda b: (0 if not b["destructible"] else 1, -b["area"]))
        buildings = buildings[:220]
    # Keep top 90 roads (prioritize main highways & village roads)
    if len(roads) > 90:
        roads.sort(key=lambda r: (0 if r["main"] else 1, -len(r["pts"])))
        roads = roads[:90]

    print(f"[OSM] Parsed REAL Guanyin: {len(roads)} roads, {len(buildings)} buildings, {len(farmlands)} farmlands, {len(waterways)} waterways.")
    return roads, farmlands, waterways, buildings


def deg_per_meter(lat_deg):
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(lat_deg))
    return 1.0 / m_lat, 1.0 / m_lon


def local_to_px(x, z, size_m, img_size):
    u = (x + size_m * 0.5) / size_m
    v = (z + size_m * 0.5) / size_m
    return u * (img_size - 1), v * (img_size - 1)


def coast_dist(x, z, size_m):
    """
    Signed distance inland from Guanyin NW shoreline (m).
    Coastline runs SW-to-NE on the NW side (-X, -Z):
      d < 0      : Taiwan Strait ocean
      0..140     : Guanyin sandy beach (觀音海灘)
      140..280   : Caota coastal sand dunes & windbreaks (草漯沙丘)
      d > 280    : Inland Guanyin coastal highway, village & rice paddies
    """
    shore_offset = -size_m * 0.28  # shoreline sits ~670m NW of center on a 2400m map
    return (x + z) * 0.70710678 - shore_offset


def build_guanyin_coastal_features(size_m):
    half = size_m * 0.5
    # Roads: Highway 61 coastal road (parallel to beach), Highway 15 inland, village cross roads, beach access road
    roads = [
        # 台61線 西濱沿海幹道 (parallel to NW shoreline, ~330m inland from water)
        {"pts": [(-half, 680), (-420, 100), (100, -420), (680, -half)], "width": 13.0, "main": True, "name": "台61線西濱"},
        # 台15線 觀音主幹道 (further inland, parallel to coast)
        {"pts": [(-half + 320, half), (40, 360), (420, -20), (half, -400)], "width": 11.5, "main": True, "name": "台15線"},
        # 觀音市區往白沙岬燈塔與海灘主軸 (SE -> NW straight to beach!)
        {"pts": [(760, 760), (320, 320), (0, 0), (-260, -260), (-485, -485)], "width": 10.0, "main": True, "name": "中正路往海灘"},
        # 南側農路 (connecting Highway 15 to south farmlands)
        {"pts": [(-780, 620), (-120, 560), (480, 520), (half, 480)], "width": 8.0, "main": False},
        # 東北農田聯絡道
        {"pts": [(280, -half), (320, -320), (380, 260), (440, half)], "width": 8.0, "main": False},
        # 草漯沙丘支線
        {"pts": [(-480, 380), (-560, 140), (-640, -120)], "width": 7.5, "main": False},
    ]

    # Farmland / muddy rice paddy blocks (strictly inland, d > 360m)
    farmlands = [
        [(60, 110), (330, 110), (330, 470), (60, 470)],
        [(430, 80), (960, 80), (960, 450), (430, 450)],
        [(430, -460), (980, -460), (980, -80), (430, -80)],
        [(-320, 420), (180, 420), (180, 960), (-320, 960)],
        [(440, 560), (980, 560), (980, 980), (440, 980)],
        [(60, -240), (290, -240), (290, -30), (60, -30)],
        [(-240, 120), (-30, 120), (-30, 360), (-240, 360)],
    ]

    # Guanyin irrigation canals flowing SE -> NW toward the Taiwan Strait
    waterways = [
        # 觀音溪 (main coastal creek emptying into the sea near Baishajia Lighthouse!)
        {"pts": [(half, 210), (480, 140), (160, -120), (-180, -340), (-580, -680)], "width": 12.0},
        # 南側灌溉大排
        {"pts": [(880, 860), (380, 620), (-120, 320), (-420, 80), (-780, -160)], "width": 7.5},
    ]

    buildings = []
    # Guanyin town / village RC townhouses along main road & Highway 15
    townhouses = [
        (95, 40, 18, 13, 11.0, "commercial"), (125, 65, 16, 12, 13.5, "apartments"),
        (160, 100, 18, 13, 10.5, "commercial"), (55, 130, 16, 12, 10.0, "residential"),
        (210, 165, 20, 14, 12.8, "commercial"), (245, 200, 17, 13, 10.2, "residential"),
        (-65, 85, 18, 13, 10.5, "apartments"), (-95, 125, 16, 12, 13.0, "commercial"),
        (360, 340, 22, 15, 11.2, "industrial"), (410, 385, 20, 14, 10.5, "commercial"),
        (460, 310, 24, 16, 11.0, "industrial"), (340, -180, 22, 15, 10.4, "industrial"),
        (520, -240, 26, 18, 11.5, "industrial"), (180, 560, 18, 13, 10.2, "residential"),
        (-180, 520, 18, 13, 10.5, "apartments"), (620, 580, 20, 14, 10.8, "residential"),
    ]
    for cx, cz, w, d, h, kind in townhouses:
        buildings.append({
            "pts": [[cx - w/2, cz - d/2], [cx + w/2, cz - d/2], [cx + w/2, cz + d/2], [cx - w/2, cz + d/2]],
            "height": h, "destructible": False, "material": "rc", "kind": kind,
        })

    # Destructible rural sheds, barns, greenhouses & coastal shacks
    sheds = [
        (190, 280, 9, 6, 3.2, "tin", "shed"), (260, 360, 8, 6, 3.1, "brick", "barn"),
        (540, 220, 10, 7, 3.2, "tin", "greenhouse"), (680, 340, 9, 6, 3.0, "brick", "barn"),
        (580, -320, 10, 7, 3.2, "tin", "shed"), (140, -160, 8, 6, 3.0, "brick", "hut"),
        (-130, 260, 9, 6, 3.2, "tin", "greenhouse"), (-260, 620, 9, 6, 3.1, "brick", "barn"),
        (680, 720, 10, 7, 3.2, "tin", "shed"), (-220, -110, 8, 6, 3.1, "tin", "hut"),
        (-360, 120, 8, 6, 3.0, "brick", "shed"), (220, -440, 9, 6, 3.2, "tin", "greenhouse"),
    ]
    for cx, cz, w, d, h, mat, kind in sheds:
        buildings.append({
            "pts": [[cx - w/2, cz - d/2], [cx + w/2, cz - d/2], [cx + w/2, cz + d/2], [cx - w/2, cz + d/2]],
            "height": h, "destructible": True, "material": mat, "kind": kind,
        })

    # Low destructible brick walls / tin fences
    fences = [
        ((75, 195), (105, 195), 1.5, "brick", "low_wall"),
        ((270, 250), (300, 250), 1.6, "tin", "tin_fence"),
        ((-145, 185), (-115, 185), 1.5, "brick", "low_wall"),
        ((470, 145), (470, 175), 1.6, "tin", "tin_fence"),
    ]
    for (x1, z1), (x2, z2), h, mat, kind in fences:
        dx, dz = x2 - x1, z2 - z1
        L = math.hypot(dx, dz) or 1.0
        nx, nz = -dz / L * 0.45, dx / L * 0.45
        buildings.append({
            "pts": [[round(x1+nx, 1), round(z1+nz, 1)], [round(x2+nx, 1), round(z2+nz, 1)],
                    [round(x2-nx, 1), round(z2-nz, 1)], [round(x1-nx, 1), round(z1-nz, 1)]],
            "height": h, "destructible": True, "material": mat, "kind": kind,
        })

    return roads, farmlands, waterways, buildings


def seg_intersect(a1, a2, b1, b2):
    x1, y1 = a1; x2, y2 = a2; x3, y3 = b1; x4, y4 = b2
    denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    if abs(denom) < 1e-6:
        return None
    t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
    u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom
    if 0.0 <= t <= 1.0 and 0.0 <= u <= 1.0:
        return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))
    return None


def detect_bridges(roads, waterways):
    bridges = []
    for rd in roads:
        rpts = rd["pts"]
        for i in range(len(rpts) - 1):
            a1, a2 = rpts[i], rpts[i + 1]
            dx, dz = a2[0] - a1[0], a2[1] - a1[1]
            rlen = math.hypot(dx, dz)
            if rlen < 1e-3:
                continue
            ux, uz = dx / rlen, dz / rlen
            for ww in waterways:
                wpts = ww["pts"]
                for j in range(len(wpts) - 1):
                    hit = seg_intersect(a1, a2, wpts[j], wpts[j + 1])
                    if hit:
                        cx, cz = hit
                        if any(math.hypot((b["start"][0]+b["end"][0])*0.5 - cx, (b["start"][1]+b["end"][1])*0.5 - cz) < 25 for b in bridges):
                            continue
                        span = max(18.0, ww["width"] * 2.4)
                        btype = "culvert" if ww["width"] <= 8.0 else "bridge"
                        bridges.append({
                            "start": [round(cx - ux * span * 0.5, 1), round(cz - uz * span * 0.5, 1)],
                            "end": [round(cx + ux * span * 0.5, 1), round(cz + uz * span * 0.5, 1)],
                            "width": round(rd["width"] + 1.2, 1),
                            "deck_height": 1.35 if btype == "bridge" else 1.05,
                            "type": btype,
                        })
    return bridges


def build_heightmap(waterways, size_m):
    """Heightmap encoded into 8-bit PNG: range [-4.0m, +8.0m]."""
    grid = np.zeros((HEIGHT_SIZE, HEIGHT_SIZE), dtype=np.float32)
    ys, xs = np.mgrid[0:HEIGHT_SIZE, 0:HEIGHT_SIZE]
    wx = (xs / (HEIGHT_SIZE - 1) - 0.5) * size_m
    wz = (ys / (HEIGHT_SIZE - 1) - 0.5) * size_m

    shore_offset = -size_m * 0.28
    d = (wx + wz) * 0.70710678 - shore_offset  # >0 inland, <0 ocean

    # Inland plain (~1.1m) + gentle undulation
    inland_h = 1.15 + 0.28 * np.sin(wx * 0.008) * np.cos(wz * 0.008) + 0.14 * np.sin((wx - wz) * 0.015)

    # Coastal Caota Sand Dunes (草漯沙丘) band at d in [130, 270]
    dune_env = np.exp(-((d - 195.0) / 58.0) ** 2)
    dune_ripples = 1.0 + 0.38 * np.sin((wx - wz) * 0.025) * np.cos(d * 0.04)
    dunes = dune_env * 2.6 * dune_ripples

    # Beach slope from d=140 (+1.4m) down to d=0 (0.0m) down to ocean seabed (-3.2m)
    beach_t = np.clip((d + 220.0) / 360.0, 0.0, 1.0)
    coastal_base = -3.2 + beach_t * 4.35  # -3.2m deep sea -> 0.0m waterline -> +1.15m inland
    blend_inland = np.clip((d - 80.0) / 160.0, 0.0, 1.0)
    grid = coastal_base * (1.0 - blend_inland) + inland_h * blend_inland + dunes

    # Keep beach access road corridor flat through the dunes (around x - z ≈ 0)
    corridor = np.exp(-((wx - wz) / 28.0) ** 2) * dune_env
    grid -= corridor * dunes * 0.88

    # Carve inland waterways
    carve_img = Image.new("L", (HEIGHT_SIZE, HEIGHT_SIZE), 0)
    draw = ImageDraw.Draw(carve_img)
    for ww in waterways:
        pxs = [local_to_px(x, z, size_m, HEIGHT_SIZE) for x, z in ww["pts"]]
        w_px = max(3, int(ww["width"] / size_m * HEIGHT_SIZE))
        if len(pxs) >= 2:
            draw.line(pxs, fill=235 if ww["width"] > 9 else 185, width=w_px, joint="curve")
    carve_img = carve_img.filter(ImageFilter.GaussianBlur(radius=1.4))
    carve_arr = np.asarray(carve_img, dtype=np.float32) / 255.0
    grid -= carve_arr * 2.4

    norm = np.clip((grid + 4.0) / 12.0 * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(norm, mode="L")


def build_surface_mask(roads, farmlands, waterways, size_m):
    """
    RGB 1024x1024 surface physics mask:
      R=250, G=0,   B=0   : Asphalt road (100%)
      R=250, G=220, B=40  : Beach sand & dunes (68%, yellow)
      R=0,   G=240, B=20  : Muddy farmland (40%, green)
      R=0,   G=255, B=255 : Ocean / surf / canal water (30%, cyan)
      R=0,   G=0,   B=220 : Grass / embankment (80%, blue)
    """
    ys, xs = np.mgrid[0:MASK_SIZE, 0:MASK_SIZE]
    wx = (xs / (MASK_SIZE - 1) - 0.5) * size_m
    wz = (ys / (MASK_SIZE - 1) - 0.5) * size_m
    shore_offset = -size_m * 0.28
    d = (wx + wz) * 0.70710678 - shore_offset

    arr = np.zeros((MASK_SIZE, MASK_SIZE, 3), dtype=np.uint8)
    # Default grass (B)
    arr[:, :, 2] = 220

    # Beach & coastal sand dunes (d in [-15, 275]) -> Yellow (R=250, G=220, B=40)
    sand_mask = (d >= -15.0) & (d <= 275.0)
    arr[sand_mask] = (250, 220, 40)

    # Taiwan Strait ocean (d < -15) -> Cyan (R=0, G=255, B=255)
    sea_mask = d < -15.0
    arr[sea_mask] = (0, 255, 255)

    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img)

    # Farmland mud zones (G)
    for poly in farmlands:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in poly]
        if len(pxs) >= 3:
            draw.polygon(pxs, fill=(0, 240, 20))

    # Waterways (Cyan)
    for ww in waterways:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in ww["pts"]]
        w_px = max(5, int(ww["width"] / size_m * MASK_SIZE))
        if len(pxs) >= 2:
            draw.line(pxs, fill=(0, 255, 255), width=w_px, joint="curve")

    # Asphalt roads on top (Red)
    for rd in roads:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in rd["pts"]]
        w_px = max(6, int(rd["width"] / size_m * MASK_SIZE))
        if len(pxs) >= 2:
            draw.line(pxs, fill=(250, 0, 0), width=w_px, joint="curve")

    return img


def latlon_to_tile(lat, lon, z):
    lat_r = math.radians(lat)
    n = 2.0 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n
    return x, y


def fetch_nlsc_ortho(lat, lon, size_m):
    z = 15 if size_m >= 1600 else (16 if size_m > 650 else 17)
    dlat, dlon = deg_per_meter(lat)
    half = size_m * 0.5
    x0, y0 = latlon_to_tile(lat + half * dlat, lon - half * dlon, z)
    x1, y1 = latlon_to_tile(lat - half * dlat, lon + half * dlon, z)
    tx0, tx1 = int(math.floor(x0)), int(math.floor(x1))
    ty0, ty1 = int(math.floor(y0)), int(math.floor(y1))
    if (tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 25:
        return None

    mosaic = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    headers = {"User-Agent": "GuanyinTankWebMVP/1.0"}
    try:
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                url = NLSC_WMTS_URL.format(z=z, y=ty, x=tx)
                r = requests.get(url, headers=headers, timeout=TIMEOUT)
                r.raise_for_status()
                tile = Image.open(io.BytesIO(r.content)).convert("RGB")
                mosaic.paste(tile, ((tx - tx0) * 256, (ty - ty0) * 256))
        cx0 = int((x0 - tx0) * 256)
        cy0 = int((y0 - ty0) * 256)
        cx1 = int((x1 - tx0) * 256)
        cy1 = int((y1 - ty0) * 256)
        cropped = mosaic.crop((cx0, cy0, max(cx0 + 4, cx1), max(cy0 + 4, cy1)))
        print(f"[NLSC] Stitched real {size_m:.0f}m Guanyin coastal ortho imagery (z={z}).")
        return cropped.resize((2048, 2048), Image.Resampling.LANCZOS)
    except Exception as exc:
        print(f"[NLSC] WMTS fetch failed ({exc}); synthesizing coastal ortho fallback.")
        return None


def blend_coastal_sand_and_sea(ortho_img, mask_img):
    """Subtly enhance beach sand and sea alignment with the 3D coastline while keeping real NLSC inland imagery."""
    o = np.asarray(ortho_img.resize((MASK_SIZE, MASK_SIZE), Image.Resampling.LANCZOS), dtype=np.float32)
    m = np.asarray(mask_img, dtype=np.float32)
    is_sand = (m[:, :, 0] > 200) & (m[:, :, 1] > 180)
    is_sea = (m[:, :, 1] > 235) & (m[:, :, 2] > 235) & (m[:, :, 0] < 80)

    rng = np.random.default_rng(1234)
    grain = rng.normal(0.0, 6.0, (MASK_SIZE, MASK_SIZE)).astype(np.float32)
    # Warm golden Guanyin beach sand blend
    sand_col = np.stack([204 + grain, 184 + grain, 142 + grain], axis=-1)
    o[is_sand] = o[is_sand] * 0.42 + sand_col[is_sand] * 0.58
    # Deep coastal Taiwan Strait tint
    sea_col = np.stack([32 + grain * 0.4, 72 + grain * 0.4, 96 + grain * 0.4], axis=-1)
    o[is_sea] = o[is_sea] * 0.35 + sea_col[is_sea] * 0.65

    return Image.fromarray(np.clip(o, 0, 255).astype(np.uint8), mode="RGB").resize((2048, 2048), Image.Resampling.LANCZOS)


def synthesize_ortho_from_mask(mask_img):
    arr = np.asarray(mask_img, dtype=np.float32)
    h, w, _ = arr.shape
    rng = np.random.default_rng(2026)
    noise = rng.normal(0.0, 8.0, (h, w)).astype(np.float32)

    is_sand = (arr[:, :, 0] > 200) & (arr[:, :, 1] > 180)
    is_road = (arr[:, :, 0] > 180) & (~is_sand)
    is_water = (arr[:, :, 1] > 235) & (arr[:, :, 2] > 235) & (arr[:, :, 0] < 80)
    is_mud = (arr[:, :, 1] > 180) & (~is_water) & (~is_road) & (~is_sand)

    out = np.zeros((h, w, 3), dtype=np.float32)
    out[:, :, 0] = 88 + noise; out[:, :, 1] = 114 + noise; out[:, :, 2] = 64 + noise
    out[is_mud] = np.stack([92 + noise[is_mud], 108 + noise[is_mud], 56 + noise[is_mud]], axis=-1)
    out[is_sand] = np.stack([206 + noise[is_sand], 186 + noise[is_sand], 144 + noise[is_sand]], axis=-1)
    out[is_water] = np.stack([34 + noise[is_water]*0.4, 78 + noise[is_water]*0.4, 98 + noise[is_water]*0.4], axis=-1)
    out[is_road] = np.stack([62 + noise[is_road]*0.5, 64 + noise[is_road]*0.5, 68 + noise[is_road]*0.5], axis=-1)

    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--lat", type=float, default=25.0410)
    parser.add_argument("--lon", type=float, default=121.0790)
    parser.add_argument("--size", type=float, default=2400.0)
    parser.add_argument("--out", type=str, default="public/chunks/chunk_0_0")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    osm = fetch_osm_real(args.lat, args.lon, args.size)
    p_roads, p_farmlands, p_waterways, p_buildings = build_guanyin_coastal_features(args.size)
    if osm:
        r_roads, r_farmlands, r_waterways, r_buildings = parse_real_osm(osm, args.lat, args.lon, args.size)
        roads = r_roads if len(r_roads) >= 8 else p_roads
        farmlands = r_farmlands if len(r_farmlands) >= 3 else p_farmlands
        waterways = r_waterways if len(r_waterways) >= 1 else p_waterways
        buildings = r_buildings if len(r_buildings) >= 10 else p_buildings
        osm_source = "real_osm"
    else:
        roads, farmlands, waterways, buildings = p_roads, p_farmlands, p_waterways, p_buildings
        osm_source = "procedural_fallback"
    bridges = detect_bridges(roads, waterways)

    height_img = build_heightmap(waterways, args.size)
    height_img.save(out_dir / "terrain_height.png")

    mask_img = build_surface_mask(roads, farmlands, waterways, args.size)
    mask_img.save(out_dir / "surface_mask.png")

    nlsc = fetch_nlsc_ortho(args.lat, args.lon, args.size)
    ortho_img = blend_coastal_sand_and_sea(nlsc, mask_img) if nlsc else synthesize_ortho_from_mask(mask_img)
    ortho_img.save(out_dir / "ortho_texture.jpg", quality=86)

    with open(out_dir / "buildings.json", "w", encoding="utf-8") as f:
        json.dump(buildings, f, ensure_ascii=False, indent=2)
    with open(out_dir / "bridges.json", "w", encoding="utf-8") as f:
        json.dump(bridges, f, ensure_ascii=False, indent=2)

    dlat, dlon = deg_per_meter(args.lat)
    half = args.size * 0.5
    # 10 iconic Guanyin coastal wind turbines lined along the shore!
    turbines = []
    for k in range(-4, 6):
        # Line parallel to coastline at d ≈ 140m (right on the coastal sand dunes!)
        along = k * 195.0
        # d = 140 => (x+z)*0.707 = -672 + 140 = -532 => x+z = -752
        # x - z = along * 1.414
        x = (-752.0 + along * 1.414) * 0.5
        z = (-752.0 - along * 1.414) * 0.5
        if abs(x) < half - 80 and abs(z) < half - 80:
            turbines.append({"x": round(x, 1), "z": round(z, 1)})

    meta = {
        "chunkId": out_dir.name,
        "osmSource": osm_source,
        "center": {"lat": args.lat, "lon": args.lon},
        "sizeMeters": args.size,
        "heightRange": {"min": -4.0, "max": 8.0},
        "coastOffset": round(-args.size * 0.28, 1),
        "bounds": {
            "north": round(args.lat + half * dlat, 6),
            "south": round(args.lat - half * dlat, 6),
            "west": round(args.lon - half * dlon, 6),
            "east": round(args.lon + half * dlon, 6),
        },
        "roads": [{"pts": [[round(x, 1), round(z, 1)] for x, z in rd["pts"]], "width": rd["width"], "main": bool(rd.get("main"))} for rd in roads],
        "playerSpawn": {"x": 45.0, "z": 45.0, "yaw": math.pi * 0.25},  # Facing NW right toward the lighthouse & beach!
        "pvpSpawns": [
            {"x": 120.0, "z": 120.0, "yaw": math.pi * 0.25},
            {"x": -420.0, "z": -420.0, "yaw": -math.pi * 0.75},
        ],
        "lighthouse": {"x": -295.0, "z": -395.0},  # 白沙岬燈塔 on the coastal bluff
        "windTurbines": turbines,
        "enemySpawns": [
            # Coastal beach anti-landing targets (海灘反登陸靶車)
            {"id": "B-1", "x": -485.0, "z": -435.0, "type": "target_tank", "patrol": True},
            {"id": "B-2", "x": -620.0, "z": -280.0, "type": "target_tank", "patrol": True},
            {"id": "B-3", "x": -280.0, "z": -630.0, "type": "target_tank", "patrol": True},
            {"id": "B-4", "x": -780.0, "z": -120.0, "type": "bunker_target", "patrol": False},
            {"id": "B-5", "x": -110.0, "z": -790.0, "type": "bunker_target", "patrol": False},
            # Highway 61 & dunes defense targets (西濱與沙丘防線)
            {"id": "C-1", "x": -180.0, "z": -180.0, "type": "target_tank", "patrol": False},
            {"id": "C-2", "x": -390.0, "z": 40.0, "type": "target_tank", "patrol": True},
            {"id": "C-3", "x": 45.0, "z": -395.0, "type": "target_tank", "patrol": True},
            # Inland farmland & village targets (觀音農田與聚落)
            {"id": "T-1", "x": 220.0, "z": 310.0, "type": "target_tank", "patrol": True},
            {"id": "T-2", "x": 580.0, "z": 260.0, "type": "bunker_target", "patrol": False},
            {"id": "T-3", "x": 560.0, "z": -260.0, "type": "target_tank", "patrol": True},
            {"id": "T-4", "x": -120.0, "z": 680.0, "type": "target_tank", "patrol": False},
        ],
    }
    with open(out_dir / "chunk_meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print(f"[DONE] 2.4km Guanyin coastal chunk written to {out_dir} ({len(buildings)} buildings, {len(bridges)} bridges, {len(turbines)} turbines)")


if __name__ == "__main__":
    main()
