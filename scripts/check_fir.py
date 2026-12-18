# -*- coding: utf-8 -*-
import json
import urllib.request

UA = {"User-Agent": "Mozilla/5.0"}
files = json.load(urllib.request.urlopen(urllib.request.Request(
    "https://api.polyhaven.com/files/fir_tree_01", headers=UA)))
d = json.load(urllib.request.urlopen(urllib.request.Request(
    files["gltf"]["1k"]["gltf"]["url"], headers=UA)))
print("meshes", len(d.get("meshes", [])), "materials", [m.get("name") for m in d.get("materials", [])])
acc = d["accessors"]
for i, mesh in enumerate(d.get("meshes", [])):
    mins = [1e9, 1e9, 1e9]
    maxs = [-1e9, -1e9, -1e9]
    for p in mesh.get("primitives", []):
        a = acc[p["attributes"]["POSITION"]]
        for k in range(3):
            mins[k] = min(mins[k], a["min"][k])
            maxs[k] = max(maxs[k], a["max"][k])
    print(f"mesh{i} {mesh.get('name')} h={maxs[1]-mins[1]:.2f} w={maxs[0]-mins[0]:.2f} tris={sum(acc[p['indices']]['count']//3 for p in mesh['primitives'] if p.get('indices') is not None):,}")