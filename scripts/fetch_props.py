#!/usr/bin/env python3
"""
fetch_props.py
Lightweight open-source prop fetcher for nvidia/simready-assets (max 2 lightweight items).
Records CC-BY-4.0 attribution; falls back cleanly to procedural Three.js props if unavailable.
"""
import argparse
import json
from pathlib import Path
import requests

HF_REPO = "nvidia/simready-assets"
HF_API = f"https://huggingface.co/api/datasets/{HF_REPO}/tree/main"
TIMEOUT = 15


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=str, default="public/chunks/chunk_0_0")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    props_dir = out_dir / "props"
    props_dir.mkdir(parents=True, exist_ok=True)

    manifest = {
        "source": HF_REPO,
        "license": "CC-BY-4.0",
        "mode": "procedural_fallback",
        "downloaded": [],
        "proceduralProps": [
            {"id": "barrier_1", "kind": "concrete_barrier", "x": -18, "z": 45, "rotY": 0.1},
            {"id": "barrier_2", "kind": "concrete_barrier", "x": 18, "z": -32, "rotY": -0.2},
            {"id": "crate_1", "kind": "supply_crate", "x": 42, "z": 24, "rotY": 0.4},
            {"id": "crate_2", "kind": "supply_crate", "x": -78, "z": -18, "rotY": 0.0},
            {"id": "barrier_3", "kind": "concrete_barrier", "x": 88, "z": -55, "rotY": 1.5},
            {"id": "crate_3", "kind": "supply_crate", "x": -105, "z": 52, "rotY": 0.7},
        ],
    }

    try:
        try:
            from huggingface_hub import HfApi  # type: ignore
            api = HfApi()
            files = [f for f in api.list_repo_files(HF_REPO, repo_type="dataset") if f.lower().endswith(".glb")]
        except Exception:
            r = requests.get(HF_API, timeout=TIMEOUT)
            r.raise_for_status()
            files = [it["path"] for it in r.json() if it.get("path", "").lower().endswith(".glb")]

        picked = [f for f in files if any(k in f.lower() for k in ("crate", "box", "barrier", "block"))][:2]
        for rel in picked:
            url = f"https://huggingface.co/datasets/{HF_REPO}/resolve/main/{rel}"
            resp = requests.get(url, timeout=TIMEOUT)
            resp.raise_for_status()
            if len(resp.content) > 4 * 1024 * 1024:
                continue
            fname = Path(rel).name
            (props_dir / fname).write_bytes(resp.content)
            manifest["downloaded"].append({"file": f"props/{fname}", "upstream": rel, "license": "CC-BY-4.0"})

        if manifest["downloaded"]:
            manifest["mode"] = "glb_plus_procedural"
            print(f"[PROPS] Downloaded {len(manifest['downloaded'])} lightweight GLB asset(s) from {HF_REPO}.")
        else:
            print(f"[PROPS] No lightweight .glb directly available in {HF_REPO}; using Three.js procedural props & Guanyin wind turbines.")
    except Exception as exc:
        print(f"[PROPS] HF query skipped/failed ({exc}); using Three.js procedural fallback.")

    with open(out_dir / "props_manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"[DONE] Props manifest written to {out_dir / 'props_manifest.json'}")


if __name__ == "__main__":
    main()
