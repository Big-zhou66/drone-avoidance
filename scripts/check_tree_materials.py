# -*- coding: utf-8 -*-
import json
import urllib.request

UA = {"User-Agent": "Mozilla/5.0"}
files = json.load(urllib.request.urlopen(urllib.request.Request(
    "https://api.polyhaven.com/files/tree_small_02", headers=UA)))
orig = json.load(urllib.request.urlopen(urllib.request.Request(
    files["gltf"]["1k"]["gltf"]["url"], headers=UA)))
low = json.load(open(
    r"C:\Users\zhou.yubing\Desktop\drone-avoidance\frontend\public\models\tree_small_02\tree_small_02_low.gltf",
    encoding="utf-8"))

for label, d in (("original", orig), ("low", low)):
    mats = [(m.get("name"), m.get("alphaMode", "OPAQUE")) for m in d.get("materials", [])]
    prims = sum(len(m.get("primitives", [])) for m in d.get("meshes", []))
    tris = sum((d["accessors"][p["indices"]]["count"] // 3) for m in d.get("meshes", []) for p in m.get("primitives", []) if p.get("indices") is not None)
    print(label, "materials=", mats)
    print("   primitives=", prims, "triangles=", format(tris, ","))
    print("   accessors=", len(d.get("accessors", [])))