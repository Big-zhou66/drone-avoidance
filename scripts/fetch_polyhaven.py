# -*- coding: utf-8 -*-
"""Download CC0 models from Poly Haven (gltf 1k + textures) into frontend/public/models."""

import json
import os
import sys
import urllib.request

ROOT = r"C:\Users\zhou.yubing\Desktop\drone-avoidance\frontend\public\models"
ASSETS = sys.argv[1:] or ["boulder_01"]
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}


def fetch_json(url: str):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def download(url: str, dest: str) -> None:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as f:
        f.write(resp.read())
    print("ok", os.path.relpath(dest, ROOT), os.path.getsize(dest))


for asset in ASSETS:
    files = fetch_json(f"https://api.polyhaven.com/files/{asset}")
    g = files["gltf"]["1k"]["gltf"]
    outdir = os.path.join(ROOT, asset)
    os.makedirs(outdir, exist_ok=True)

    download(g["url"], os.path.join(outdir, f"{asset}.gltf"))
    for rel, info in g.get("include", {}).items():
        download(info["url"], os.path.join(outdir, rel))

print("done")