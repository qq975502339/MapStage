#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MapStage 历史疆域多边形拼装工具（离线开发工具，不引入运行时依赖）。

从仓库自带的 China 省市库（region-isolate-data.js）或外部 GeoJSON（Natural Earth 10m、
historical-basemaps、jiangshan-map、DataV）按一份极简配方 JSON 合并 / 裁切 / 抽稀，
输出可供 story.json `regions[].geojson` 直接引用的标准 WGS84 GeoJSON。

依赖：Python 3 + shapely（`pip install shapely`）

用法：
  python mapstage/runtime/build-regions.py --recipe recipe.json --out geo/

recipe.json 示例：
{
  "sources": {
    "builtin": "mapstage/tuner/assets/region-isolate-data.js",
    "ne": "path/to/ne_10m_admin_0_countries.geojson"
  },
  "outputs": [
    {
      "id": "ningxia-1929",
      "union": [
        { "source": "builtin", "ids": ["c3307138", "c3307098", "c3307137", "c2793622", "c2752743"] }
      ],
      "simplify": 0.01
    },
    {
      "id": "ussr-1950",
      "union": [
        { "source": "ne", "field": "ADM0_A3", "values": ["RUS","UKR","BLR","KAZ","UZB","TKM","KGZ","TJK","ARM","AZE","GEO","MDA","EST","LVA","LTU"] }
      ],
      "diff": [
        { "source": "ne", "field": "ADM0_A3", "values": ["POL"] }
      ],
      "simplify": 0.02
    }
  ]
}
"""
import argparse
import json
import os
import re
import sys

try:
    from shapely.geometry import box, mapping, shape
    from shapely.ops import unary_union
except ImportError:
    sys.stderr.write("缺少 shapely，请先安装：pip install shapely\n")
    sys.exit(1)


def load_source(path):
    """载入 GeoJSON 或 region-isolate-data.js，返回标准 Feature 列表。"""
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    if path.endswith(".js"):
        m = re.search(r"window\.REGION_ISOLATE_DATA\s*=\s*(\{[\s\S]*\})\s*;?\s*$", text)
        if not m:
            raise ValueError("无法从 JS 解析 REGION_ISOLATE_DATA：" + path)
        data = json.loads(m.group(1))
        feats = []
        for reg in data.get("regions", []):
            feat = dict(reg["feature"])
            props = dict(feat.get("properties") or {})
            props["id"] = reg["id"]
            props["label"] = reg.get("label", "")
            feat["properties"] = props
            feats.append(feat)
        return feats
    data = json.loads(text)
    if data.get("type") == "FeatureCollection":
        return data.get("features", [])
    if data.get("type") == "Feature":
        return [data]
    return [{"type": "Feature", "properties": {}, "geometry": data}]


def select_geoms(spec, loaded_sources):
    feats = loaded_sources[spec["source"]]
    geoms = []
    if "ids" in spec:
        wanted = set(spec["ids"])
        for ft in feats:
            p = ft.get("properties") or {}
            if p.get("id") in wanted or ft.get("id") in wanted:
                geoms.append(shape(ft["geometry"]).buffer(0))
    elif "field" in spec and "values" in spec:
        field = spec["field"]
        wanted = set(spec["values"])
        for ft in feats:
            p = ft.get("properties") or {}
            if p.get(field) in wanted:
                geoms.append(shape(ft["geometry"]).buffer(0))
    else:
        for ft in feats:
            geoms.append(shape(ft["geometry"]).buffer(0))
    return geoms


def round_coords(obj, nd=4):
    if isinstance(obj, list):
        if len(obj) == 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
            return [round(obj[0], nd), round(obj[1], nd)]
        return [round_coords(x, nd) for x in obj]
    return obj


def build(recipe_path, out_dir):
    recipe_dir = os.path.dirname(os.path.abspath(recipe_path))
    with open(recipe_path, "r", encoding="utf-8") as f:
        recipe = json.load(f)

    loaded = {}
    for key, rel in recipe.get("sources", {}).items():
        p = rel if os.path.isabs(rel) else os.path.normpath(os.path.join(recipe_dir, rel))
        loaded[key] = load_source(p)

    os.makedirs(out_dir, exist_ok=True)
    for item in recipe.get("outputs", []):
        oid = item["id"]
        parts = []
        for s in item.get("union", []):
            parts.extend(select_geoms(s, loaded))
        if not parts:
            raise ValueError(f"output {oid} 没有匹配到任何多边形")
        geom = unary_union(parts).buffer(0)

        for d in item.get("diff", []):
            sub = select_geoms(d, loaded)
            if sub:
                geom = geom.difference(unary_union(sub).buffer(0)).buffer(0)

        if "bbox" in item:
            b = item["bbox"]
            geom = geom.intersection(box(b[0], b[1], b[2], b[3])).buffer(0)

        tol = item.get("simplify", 0.01)
        if tol and tol > 0:
            geom = geom.simplify(tol, preserve_topology=True)

        gj = mapping(geom)
        gj["coordinates"] = round_coords(gj["coordinates"], item.get("precision", 4))
        feature = {
            "type": "Feature",
            "properties": {"id": oid, **(item.get("properties") or {})},
            "geometry": gj,
        }
        out_path = os.path.join(out_dir, f"{oid}.geojson")
        with open(out_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(feature, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
        kb = os.path.getsize(out_path) / 1024
        print(f"OK  {oid}.geojson ({kb:.1f} KB)")


def main():
    ap = argparse.ArgumentParser(description="MapStage 历史疆域多边形拼装工具")
    ap.add_argument("--recipe", required=True, help="配方 JSON 路径")
    ap.add_argument("--out", required=True, help="输出 GeoJSON 目录")
    args = ap.parse_args()
    build(args.recipe, args.out)


if __name__ == "__main__":
    main()
