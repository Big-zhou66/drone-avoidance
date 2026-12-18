# -*- coding: utf-8 -*-
import json
import urllib.request

UA = {"User-Agent": "Mozilla/5.0"}
for name in ("pine_sapling_medium", "fir_tree_01", "pine_tree_01"):
    files = json.load(urllib.request.urlopen(urllib.request.Request(
        "https://api.polyhaven.com/files/" + name, headers=UA)))
    g = files["gltf"]["1k"]["gltf"]
    d = json.load(urllib.request.urlopen(urllib.request.Request(g["url"], headers=UA)))
    mx = max((a.get("count", 0) for a in d.get("accessors", [])), default=0)
    bin_info = g.get("include", {}).get(name + ".bin", {})
    print(name, "verts=", format(mx, ","), "binMB=", round(bin_info.get("size", 0) / 1e6))