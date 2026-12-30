#!/usr/bin/env python3
"""
build_gis_chunk.py
Build a decoupled 500m x 500m GIS chunk for Guanyin, Taoyuan.
Outputs: chunk_meta.json, buildings.json, bridges.json,
         terrain_height.png, surface_mask.png (1024x1024), ortho_texture.jpg
"""
import argparse
import io
import json
import math
import os
import random
import sys
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
NLSC_WMTS_URL = "https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}"
TIMEOUT = 15
MASK_SIZE = 1024
HEIGHT_SIZE = 256


def deg_per_meter(lat_deg):
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(lat_deg))
    return 1.0 / m_lat, 1.0 / m_lon


def latlon_to_local(lat, lon, c_lat, c_lon):
    """Local meters: +X east, +Z south (so north is -Z in Three.js)."""
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(c_lat))
    x = (lon - c_lon) * m_lon
    z = -(lat - c_lat) * m_lat
    return x, z


def local_to_px(x, z, size_m, img_size):
    u = (x + size_m * 0.5) / size_m
    v = (z + size_m * 0.5) / size_m
    return u * (img_size - 1), v * (img_size - 1)


def poly_area(pts):
    if len(pts) < 3:
        return 0.0
    a = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


def seg_intersect(a1, a2, b1, b2):
    x1, y1 = a1
    x2, y2 = a2
    x3, y3 = b1
    x4, y4 = b2
    denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    if abs(denom) < 1e-6:
        return None
    t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
    u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom
    if 0.0 <= t <= 1.0 and 0.0 <= u <= 1.0:
        return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))
    return None


def fetch_osm(lat, lon, size_m):
    dlat, dlon = deg_per_meter(lat)
    half = size_m * 0.55
    s, n = lat - half * dlat, lat + half * dlat
    w, e = lon - half * dlon, lon + half * dlon
    bbox = f"{s:.6f},{w:.6f},{n:.6f},{e:.6f}"
    query = f"""
    [out:json][timeout:{TIMEOUT}];
    (
      way["highway"]({bbox});
      way["landuse"~"farmland|paddy|meadow|farmyard"]({bbox});
      way["building"]({bbox});
      way["waterway"~"stream|canal|ditch|drain"]({bbox});
    );
    (._;>;);
    out body;
    """
    try:
        r = requests.post(OVERPASS_URL, data={"data": query}, timeout=TIMEOUT)
        r.raise_for_status()
        data = r.json()
        print(f"[OSM] Fetched {len(data.get('elements', []))} elements from Overpass API.")
        return data
    except Exception as exc:
        print(f"[OSM] Overpass failed ({exc}); using procedural Guanyin fallback.")
        return None


def build_procedural_features(size_m):
    half = size_m * 0.5
    s = size_m / 500.0
    roads = [
        # Main E-W Highway (台15線風格主幹道)
        {"pts": [(-half, 24 * s), (-180 * s, 18 * s), (0, 10 * s), (180 * s, -6 * s), (half, -18 * s)], "width": 11.0, "bridge": False, "main": True},
        # Secondary E-W County Road (北側農路)
        {"pts": [(-half, -145 * s), (-120 * s, -140 * s), (80 * s, -135 * s), (half, -130 * s)], "width": 8.0, "bridge": False},
        # Secondary E-W South Road (南側聚落道路)
        {"pts": [(-half, 150 * s), (-60 * s, 148 * s), (120 * s, 142 * s), (half, 138 * s)], "width": 8.0, "bridge": False},
        # Main N-S Road (中正路／觀音主幹)
        {"pts": [(-18 * s, -half), (-14 * s, -120 * s), (-10 * s, 10 * s), (-4 * s, 140 * s), (8 * s, half)], "width": 9.5, "bridge": False, "main": True},
        # East N-S Road (工業／農田聯絡道)
        {"pts": [(135 * s, -half), (132 * s, -80 * s), (136 * s, 90 * s), (142 * s, half)], "width": 7.5, "bridge": False},
        # West N-S Coastal Road (西側濱海路)
        {"pts": [(-155 * s, -half), (-152 * s, -60 * s), (-148 * s, 100 * s), (-145 * s, half)], "width": 7.0, "bridge": False},
    ]
    farmlands = [
        [(-235 * s, -235 * s), (-165 * s, -235 * s), (-165 * s, -155 * s), (-235 * s, -155 * s)],
        [(-140 * s, -125 * s), (-28 * s, -125 * s), (-28 * s, -2 * s), (-140 * s, -2 * s)],
        [(8 * s, -125 * s), (120 * s, -125 * s), (120 * s, -6 * s), (8 * s, -6 * s)],
        [(150 * s, -120 * s), (238 * s, -120 * s), (238 * s, -22 * s), (150 * s, -22 * s)],
        [(-140 * s, 32 * s), (-25 * s, 32 * s), (-25 * s, 136 * s), (-140 * s, 136 * s)],
        [(10 * s, 28 * s), (120 * s, 28 * s), (120 * s, 132 * s), (10 * s, 132 * s)],
        [(150 * s, 18 * s), (238 * s, 18 * s), (238 * s, 128 * s), (150 * s, 128 * s)],
        [(-140 * s, 162 * s), (120 * s, 162 * s), (120 * s, 238 * s), (-140 * s, 238 * s)],
    ]
    waterways = [
        {"pts": [(-half, -82 * s), (-90 * s, -78 * s), (55 * s, -74 * s), (180 * s, -70 * s), (half, -66 * s)], "width": 8.0},
        {"pts": [(185 * s, -half), (182 * s, -70 * s), (178 * s, 60 * s), (172 * s, half)], "width": 5.0},
        {"pts": [(-half, 95 * s), (-120 * s, 98 * s), (30 * s, 94 * s), (half, 90 * s)], "width": 4.4},
    ]
    # Village townhouses (RC) + rural sheds/barns (destructible) across 1000m
    buildings = []
    # Main intersection village cluster (台灣透天厝聚落)
    townhouses = [
        (-58, -32, 16, 12, 10.2, "apartments"), (-38, -32, 14, 12, 13.0, "commercial"),
        (-58, 38, 15, 11, 9.8, "residential"), (-38, 38, 14, 11, 10.5, "commercial"),
        (26, -34, 16, 12, 12.8, "commercial"), (48, -34, 15, 12, 9.6, "residential"),
        (26, 36, 18, 13, 10.4, "industrial"), (52, 36, 15, 12, 9.8, "apartments"),
        (-138, 42, 18, 14, 9.6, "industrial"), (160, -110, 22, 16, 10.5, "industrial"),
        (165, 48, 18, 13, 9.8, "residential"), (-130, -120, 16, 12, 10.0, "apartments"),
        (38, 168, 16, 12, 10.2, "residential"), (-46, 168, 16, 12, 12.6, "commercial"),
    ]
    for cx, cz, w, d, h, kind in townhouses:
        x0, z0 = cx * s, cz * s
        buildings.append({
            "pts": [[round(x0 - w/2, 1), round(z0 - d/2, 1)], [round(x0 + w/2, 1), round(z0 - d/2, 1)],
                    [round(x0 + w/2, 1), round(z0 + d/2, 1)], [round(x0 - w/2, 1), round(z0 + d/2, 1)]],
            "height": h, "destructible": False, "material": "rc", "kind": kind,
        })
    sheds = [
        (-95, 58, 8, 6, 3.2, "tin", "shed"), (78, -50, 7, 6, 3.0, "brick", "barn"),
        (-185, -45, 9, 6, 3.0, "tin", "greenhouse"), (110, 68, 7, 6, 3.1, "tin", "hut"),
        (-98, -110, 8, 6, 3.2, "brick", "shed"), (82, 118, 8, 6, 3.1, "tin", "greenhouse"),
        (-190, 115, 7, 6, 3.0, "brick", "barn"), (195, -45, 8, 6, 3.2, "tin", "shed"),
        (15, -175, 8, 6, 3.0, "brick", "barn"), (-88, 185, 9, 6, 3.1, "tin", "greenhouse"),
    ]
    for cx, cz, w, d, h, mat, kind in sheds:
        x0, z0 = cx * s, cz * s
        buildings.append({
            "pts": [[round(x0 - w/2, 1), round(z0 - d/2, 1)], [round(x0 + w/2, 1), round(z0 - d/2, 1)],
                    [round(x0 + w/2, 1), round(z0 + d/2, 1)], [round(x0 - w/2, 1), round(z0 + d/2, 1)]],
            "height": h, "destructible": True, "material": mat, "kind": kind,
        })
    return roads, farmlands, waterways, buildings


def parse_osm(data, c_lat, c_lon, size_m):
    nodes = {}
    for el in data.get("elements", []):
        if el.get("type") == "node":
            nodes[el["id"]] = latlon_to_local(el["lat"], el["lon"], c_lat, c_lon)

    roads, farmlands, waterways, buildings = [], [], [], []
    explicit_bridges = []

    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        pts = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
        if len(pts) < 2:
            continue

        if "highway" in tags:
            hw = tags["highway"]
            if hw in ("footway", "path", "steps", "cycleway"):
                continue
            width = 9.0 if hw in ("primary", "secondary", "trunk") else (7.0 if hw in ("tertiary", "unclassified") else 5.5)
            is_bridge = tags.get("bridge") == "yes"
            roads.append({"pts": pts, "width": width, "bridge": is_bridge})
            if is_bridge:
                explicit_bridges.append({"start": list(pts[0]), "end": list(pts[-1]), "width": width + 1.2, "type": "bridge"})
        elif tags.get("landuse") in ("farmland", "paddy", "meadow", "farmyard"):
            if len(pts) >= 3:
                farmlands.append(pts)
        elif "waterway" in tags:
            ww = tags["waterway"]
            width = 6.5 if ww in ("canal", "stream") else 3.8
            waterways.append({"pts": pts, "width": width, "culvert": tags.get("tunnel") == "culvert"})
        elif "building" in tags and len(pts) >= 3:
            area = poly_area(pts)
            if area < 6.0:
                continue
            try:
                levels = float(tags.get("building:levels", 1))
            except ValueError:
                levels = 1.0
            btype = tags.get("building", "yes")
            is_light_tag = btype in ("shed", "barn", "greenhouse", "hut", "garage", "roof")
            is_heavy_tag = btype in ("apartments", "industrial", "commercial", "warehouse", "school", "public")
            destructible = (is_light_tag or area <= 60.0) and (levels < 2.0) and (not is_heavy_tag)
            height = max(2.8, levels * 3.2) if not destructible else min(3.6, max(2.5, levels * 3.0))
            buildings.append({
                "pts": [[round(x, 2), round(z, 2)] for x, z in pts],
                "height": round(height, 2),
                "area": round(area, 1),
                "destructible": destructible,
                "material": "tin" if (destructible and btype in ("shed", "greenhouse", "roof")) else ("brick" if destructible else "rc"),
                "kind": btype,
            })

    return roads, farmlands, waterways, buildings, explicit_bridges


def add_edge_fences_and_walls(buildings, size_m, seed=42):
    """Supplement destructible low brick walls and tin fences along field edges."""
    rng = random.Random(seed)
    half = size_m * 0.42
    extras = [
        ((-65, 28), (-42, 28), 1.4, "brick", "low_wall"),
        ((26, -24), (50, -24), 1.6, "tin", "tin_fence"),
        ((-120, -20), (-96, -20), 1.4, "brick", "low_wall"),
        ((118, -32), (118, -8), 1.7, "tin", "tin_fence"),
        ((-26, 75), (-26, 102), 1.5, "brick", "low_wall"),
        ((78, 70), (78, 95), 1.6, "tin", "tin_fence"),
    ]
    for (x1, z1), (x2, z2), h, mat, kind in extras:
        if abs(x1) > half or abs(z1) > half:
            continue
        dx, dz = x2 - x1, z2 - z1
        L = math.hypot(dx, dz) or 1.0
        nx, nz = -dz / L * 0.45, dx / L * 0.45
        pts = [
            [round(x1 + nx, 2), round(z1 + nz, 2)],
            [round(x2 + nx, 2), round(z2 + nz, 2)],
            [round(x2 - nx, 2), round(z2 - nz, 2)],
            [round(x1 - nx, 2), round(z1 - nz, 2)],
        ]
        buildings.append({
            "pts": pts,
            "height": h,
            "area": round(L * 0.9, 1),
            "destructible": True,
            "material": mat,
            "kind": kind,
        })
    return buildings


def detect_bridges(roads, waterways, explicit_bridges, size_m):
    bridges = []
    for eb in explicit_bridges:
        bridges.append({
            "start": [round(eb["start"][0], 2), round(eb["start"][1], 2)],
            "end": [round(eb["end"][0], 2), round(eb["end"][1], 2)],
            "width": round(eb["width"], 2),
            "deck_height": 0.45,
            "type": "bridge",
        })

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
                        if any(math.hypot((b["start"][0] + b["end"][0]) * 0.5 - cx, (b["start"][1] + b["end"][1]) * 0.5 - cz) < 18.0 for b in bridges):
                            continue
                        span = max(12.0, ww["width"] * 2.2)
                        btype = "culvert" if (ww.get("culvert") or ww["width"] <= 4.5) else "bridge"
                        bridges.append({
                            "start": [round(cx - ux * span * 0.5, 2), round(cz - uz * span * 0.5, 2)],
                            "end": [round(cx + ux * span * 0.5, 2), round(cz + uz * span * 0.5, 2)],
                            "width": round(rd["width"] + 1.0, 2),
                            "deck_height": 0.45 if btype == "bridge" else 0.15,
                            "type": btype,
                        })

    # Ensure at least 1 concrete bridge & 1 culvert if OSM missed waterways
    if not any(b["type"] == "bridge" for b in bridges):
        bridges.append({
            "start": [-12.0, -108.0],
            "end": [-12.0, -90.0],
            "width": 8.6,
            "deck_height": 0.45,
            "type": "bridge",
        })
    if not any(b["type"] == "culvert" for b in bridges):
        bridges.append({
            "start": [140.0, -6.0],
            "end": [156.0, -8.0],
            "width": 9.2,
            "deck_height": 0.15,
            "type": "culvert",
        })
    return bridges


def build_heightmap(waterways, size_m):
    """Heightmap encoded into 8-bit PNG: value 128 = 0.0m, range [-4.0m, +4.0m]."""
    grid = np.zeros((HEIGHT_SIZE, HEIGHT_SIZE), dtype=np.float32)
    ys, xs = np.mgrid[0:HEIGHT_SIZE, 0:HEIGHT_SIZE]
    wx = (xs / (HEIGHT_SIZE - 1) - 0.5) * size_m
    wz = (ys / (HEIGHT_SIZE - 1) - 0.5) * size_m

    # Gentle coastal plain undulation (Guanyin farmland is mostly flat, +/-0.45m)
    grid += 0.25 * np.sin(wx * 0.015) * np.cos(wz * 0.014) + 0.15 * np.sin((wx + wz) * 0.028)

    # Carve waterways 1.5 ~ 2.5m deep
    carve_img = Image.new("L", (HEIGHT_SIZE, HEIGHT_SIZE), 0)
    draw = ImageDraw.Draw(carve_img)
    for ww in waterways:
        pxs = [local_to_px(x, z, size_m, HEIGHT_SIZE) for x, z in ww["pts"]]
        w_px = max(3, int(ww["width"] / size_m * HEIGHT_SIZE))
        depth_val = 230 if ww["width"] > 5.0 else 175
        if len(pxs) >= 2:
            draw.line(pxs, fill=depth_val, width=w_px, joint="curve")
    carve_img = carve_img.filter(ImageFilter.GaussianBlur(radius=1.6))
    carve_arr = np.asarray(carve_img, dtype=np.float32) / 255.0
    grid -= carve_arr * 2.35  # 1.5~2.35m deep channel

    # Normalize [-4, +4] -> [0, 255]
    norm = np.clip((grid + 4.0) / 8.0 * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(norm, mode="L")


def build_surface_mask(roads, farmlands, waterways, size_m):
    """
    RGB 1024x1024 surface physics mask:
      R = asphalt road (100% speed)
      G = muddy farmland / paddy (40% speed, sink, mud spray)
      B = grass / dirt / embankment (normal off-road)
      Waterway bed = G=255, B=255, R=0 (extreme drag)
    """
    img = Image.new("RGB", (MASK_SIZE, MASK_SIZE), (0, 0, 220))  # default B = grass/dirt
    draw = ImageDraw.Draw(img)

    # Farmland mud zones (G)
    for poly in farmlands:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in poly]
        if len(pxs) >= 3:
            draw.polygon(pxs, fill=(0, 240, 20))

    # Waterway bed (high-resistance mud/water: G=255, B=255)
    for ww in waterways:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in ww["pts"]]
        w_px = max(6, int(ww["width"] / size_m * MASK_SIZE))
        if len(pxs) >= 2:
            draw.line(pxs, fill=(0, 255, 255), width=w_px, joint="curve")

    # Asphalt roads on top (R)
    for rd in roads:
        pxs = [local_to_px(x, z, size_m, MASK_SIZE) for x, z in rd["pts"]]
        w_px = max(8, int(rd["width"] / size_m * MASK_SIZE))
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
    """Fetch NLSC PHOTO2 WMTS tiles and crop exact size_m x size_m."""
    z = 16 if size_m > 650 else 17
    dlat, dlon = deg_per_meter(lat)
    half = size_m * 0.5
    x0, y0 = latlon_to_tile(lat + half * dlat, lon - half * dlon, z)  # NW
    x1, y1 = latlon_to_tile(lat - half * dlat, lon + half * dlon, z)  # SE
    tx0, tx1 = int(math.floor(x0)), int(math.floor(x1))
    ty0, ty1 = int(math.floor(y0)), int(math.floor(y1))
    if (tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 16:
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
        print("[NLSC] Stitched real ortho imagery from NLSC WMTS.")
        return cropped.resize((1024, 1024), Image.Resampling.LANCZOS)
    except Exception as exc:
        print(f"[NLSC] WMTS fetch failed ({exc}); synthesizing realistic ortho fallback.")
        return None


def synthesize_ortho_from_mask(mask_img):
    """Realistic synthetic farmland + asphalt + irrigation canal ortho texture."""
    arr = np.asarray(mask_img, dtype=np.float32)
    h, w, _ = arr.shape
    rng = np.random.default_rng(2026)
    noise = rng.normal(0.0, 1.0, (h, w)).astype(np.float32)
    # Field plot stripes
    yy, xx = np.mgrid[0:h, 0:w]
    stripes = (np.sin(xx * 0.25) * 0.5 + 0.5) * 14.0
    plot_var = ((xx // 96 + yy // 72) % 3) * 10.0

    is_road = arr[:, :, 0] > 180
    is_water = (arr[:, :, 1] > 245) & (arr[:, :, 2] > 245)
    is_mud = (arr[:, :, 1] > 180) & (~is_water) & (~is_road)

    out = np.zeros((h, w, 3), dtype=np.float32)
    # Default grass/embankment
    out[:, :, 0] = 92 + noise * 9
    out[:, :, 1] = 114 + noise * 11
    out[:, :, 2] = 66 + noise * 7

    # Farmland / muddy paddy
    out[is_mud, 0] = 84 + stripes[is_mud] * 0.6 + plot_var[is_mud] + noise[is_mud] * 8
    out[is_mud, 1] = 96 + stripes[is_mud] * 0.9 + plot_var[is_mud] * 0.6 + noise[is_mud] * 9
    out[is_mud, 2] = 56 + noise[is_mud] * 6

    # Waterway
    out[is_water, 0] = 44 + noise[is_water] * 5
    out[is_water, 1] = 68 + noise[is_water] * 6
    out[is_water, 2] = 62 + noise[is_water] * 6

    # Asphalt road
    out[is_road, 0] = 64 + noise[is_road] * 6
    out[is_road, 1] = 66 + noise[is_road] * 6
    out[is_road, 2] = 70 + noise[is_road] * 6

    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")
    return img


def main():
    parser = argparse.ArgumentParser(description="Build 500m x 500m GIS chunk for Guanyin Tank Web MVP")
    parser.add_argument("--lat", type=float, default=25.0355)
    parser.add_argument("--lon", type=float, default=121.0880)
    parser.add_argument("--size", type=float, default=500.0)
    parser.add_argument("--out", type=str, default="public/chunks/chunk_0_0")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    osm = fetch_osm(args.lat, args.lon, args.size)
    explicit_bridges = []
    if osm:
        roads, farmlands, waterways, buildings, explicit_bridges = parse_osm(osm, args.lat, args.lon, args.size)
        if not roads or not farmlands:
            p_roads, p_farm, p_water, p_bld = build_procedural_features(args.size)
            roads = roads or p_roads
            farmlands = farmlands or p_farm
            waterways = waterways or p_water
            buildings = buildings or p_bld
        if not waterways:
            _, _, p_water, _ = build_procedural_features(args.size)
            waterways = p_water
    else:
        roads, farmlands, waterways, buildings = build_procedural_features(args.size)

    buildings = add_edge_fences_and_walls(buildings, args.size)
    bridges = detect_bridges(roads, waterways, explicit_bridges, args.size)

    height_img = build_heightmap(waterways, args.size)
    height_img.save(out_dir / "terrain_height.png")

    mask_img = build_surface_mask(roads, farmlands, waterways, args.size)
    mask_img.save(out_dir / "surface_mask.png")

    ortho_img = fetch_nlsc_ortho(args.lat, args.lon, args.size) or synthesize_ortho_from_mask(mask_img)
    ortho_img.save(out_dir / "ortho_texture.jpg", quality=88)

    with open(out_dir / "buildings.json", "w", encoding="utf-8") as f:
        json.dump(buildings, f, ensure_ascii=False, indent=2)

    with open(out_dir / "bridges.json", "w", encoding="utf-8") as f:
        json.dump(bridges, f, ensure_ascii=False, indent=2)

    dlat, dlon = deg_per_meter(args.lat)
    half = args.size * 0.5
    sc = args.size / 500.0
    meta = {
        "chunkId": out_dir.name,
        "center": {"lat": args.lat, "lon": args.lon},
        "sizeMeters": args.size,
        "heightRange": {"min": -4.0, "max": 4.0},
        "bounds": {
            "north": round(args.lat + half * dlat, 6),
            "south": round(args.lat - half * dlat, 6),
            "west": round(args.lon - half * dlon, 6),
            "east": round(args.lon + half * dlon, 6),
        },
        "roads": [{"pts": [[round(x, 1), round(z, 1)] for x, z in rd["pts"]], "width": rd["width"], "main": bool(rd.get("main"))} for rd in roads],
        "playerSpawn": {"x": round(-10.0 * sc, 1), "z": round(115.0 * sc, 1), "yaw": 0.0},
        "pvpSpawns": [
            {"x": round(-10.0 * sc, 1), "z": round(140.0 * sc, 1), "yaw": 0.0},
            {"x": round(135.0 * sc, 1), "z": round(-140.0 * sc, 1), "yaw": math.pi},
        ],
        "windTurbines": [
            {"x": round(-220.0 * sc, 1), "z": round(-210.0 * sc, 1)},
            {"x": round(-130.0 * sc, 1), "z": round(-225.0 * sc, 1)},
            {"x": round(-20.0 * sc, 1), "z": round(-230.0 * sc, 1)},
            {"x": round(115.0 * sc, 1), "z": round(-220.0 * sc, 1)},
            {"x": round(215.0 * sc, 1), "z": round(-205.0 * sc, 1)},
            {"x": round(-225.0 * sc, 1), "z": round(-85.0 * sc, 1)},
        ],
        "enemySpawns": [
            {"id": "T-1", "x": round(-12.0 * sc, 1), "z": round(-48.0 * sc, 1), "type": "target_tank", "patrol": False},
            {"id": "T-2", "x": round(72.0 * sc, 1), "z": round(-108.0 * sc, 1), "type": "target_tank", "patrol": True},
            {"id": "T-3", "x": round(-110.0 * sc, 1), "z": round(-112.0 * sc, 1), "type": "target_tank", "patrol": True},
            {"id": "T-4", "x": round(165.0 * sc, 1), "z": round(-55.0 * sc, 1), "type": "bunker_target", "patrol": False},
            {"id": "T-5", "x": round(-165.0 * sc, 1), "z": round(45.0 * sc, 1), "type": "target_tank", "patrol": False},
            {"id": "T-6", "x": round(145.0 * sc, 1), "z": round(105.0 * sc, 1), "type": "target_tank", "patrol": True},
            {"id": "T-7", "x": round(28.0 * sc, 1), "z": round(-185.0 * sc, 1), "type": "bunker_target", "patrol": False},
            {"id": "T-8", "x": round(-180.0 * sc, 1), "z": round(-175.0 * sc, 1), "type": "target_tank", "patrol": True},
            {"id": "T-9", "x": round(195.0 * sc, 1), "z": round(185.0 * sc, 1), "type": "bunker_target", "patrol": False},
            {"id": "T-10", "x": round(-75.0 * sc, 1), "z": round(195.0 * sc, 1), "type": "target_tank", "patrol": True},
        ],
    }
    with open(out_dir / "chunk_meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print(f"[DONE] Chunk written to {out_dir} ({len(buildings)} buildings, {len(bridges)} bridges/culverts)")


if __name__ == "__main__":
    main()
