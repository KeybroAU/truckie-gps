"""Builds src/data/qld-hv-network.json from TMR's "Heavy Vehicle Routes - Queensland"
(TMR.QLD_HV_ROUTES) and "Heavy Vehicle Routes Restrictions - Queensland"
(TMR.QLD_HV_ROUTES_RESTRICTIONS) file geodatabases from QSpatial, and the ABS ASGS 2021
state boundaries.

    pip install pyogrio shapely
    python scripts/build_qld_network.py path/to/routes.gdb path/to/restrictions.gdb

Only the multi-combination networks the app checks are kept: 23 m and 25/26 m
B-doubles, type 1 and type 2 road trains, and the "no road trains or B-doubles" roads.
"""

import json
import sys
import tempfile
import urllib.request
from pathlib import Path

import numpy as np
import pyogrio
import shapely

# Each network also admits every smaller combination ("and lower").
LEVELS = {"B23": 1, "B25": 2, "RT1": 3, "RT2": 4, "NORTBD": -1}
# About 2 m. Centrelines are matched to the route within tens of metres, so finer detail is wasted.
SIMPLIFY_DEG = 0.00002
ABS_STATES = (
    "https://www.abs.gov.au/statistics/standards/"
    "australian-statistical-geography-standard-asgs-edition-3/jul2021-jun2026/"
    "access-and-downloads/digital-boundary-files/STE_2021_AUST_SHP_GDA2020.zip"
)
# About 50 m. Routes are only checked inside Queensland, so the border needs to be close, not exact.
OUTLINE_SIMPLIFY_DEG = 0.0005
OUT = Path(__file__).resolve().parent.parent / "src" / "data" / "qld-hv-network.json"


def encode(coords: np.ndarray, precision: int = 5) -> str:
    """Google polyline encoding of (lon, lat) pairs, written lat first."""
    factor = 10**precision
    ints = np.round(coords[:, ::-1] * factor).astype(np.int64)
    deltas = np.diff(ints, axis=0, prepend=[[0, 0]])
    out = []
    for value in deltas.ravel():
        v = int(value) << 1
        if value < 0:
            v = ~v
        while v >= 0x20:
            out.append(chr((0x20 | (v & 0x1F)) + 63))
            v >>= 5
        out.append(chr(v + 63))
    return "".join(out)


def lines(geom):
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    return list(geom.geoms)


def queensland_outline():
    with tempfile.TemporaryDirectory() as tmp:
        zip_path = Path(tmp) / "states.zip"
        urllib.request.urlretrieve(ABS_STATES, zip_path)
        states = pyogrio.read_dataframe(f"/vsizip/{zip_path}", where="STE_NAME21 = 'Queensland'")
    shape = states.geometry.iloc[0].simplify(OUTLINE_SIMPLIFY_DEG)
    polys = [shape] if shape.geom_type == "Polygon" else list(shape.geoms)
    # Islands smaller than about 50 km² carry no network.
    polys = [p for p in polys if p.area > 0.005]
    return [encode(np.asarray(p.exterior.coords)) for p in polys]


def restrictions(gdb: str):
    codes = ",".join(f"'{c}'" for c in LEVELS)
    df = pyogrio.read_dataframe(gdb, where=f"route_impact IN ({codes})")
    types: list[str] = []
    texts: list[str] = []
    points: list[list] = []
    seen = set()
    for kind, impact, desc, geom in zip(df["restr_type"], df["route_impact"], df["restr_desc"], df.geometry):
        text = " ".join(desc.split()) if isinstance(desc, str) else ""
        if not text or geom is None or geom.is_empty:
            continue
        lat, lon = round(geom.y, 5), round(geom.x, 5)
        key = (lat, lon, impact, text)
        if key in seen:
            continue
        seen.add(key)
        if kind not in types:
            types.append(kind)
        if text not in texts:
            texts.append(text)
        points.append([lat, lon, LEVELS[impact], types.index(kind), texts.index(text)])
    return {"types": types, "texts": texts, "points": points}


def main(gdb: str, restrictions_gdb: str):
    codes = ",".join(f"'{c}'" for c in LEVELS)
    df = pyogrio.read_dataframe(gdb, columns=["route_code"], where=f"route_code IN ({codes})")
    # GDA94 and WGS84 differ by under 2 m, well inside the matching distance.
    best: dict[bytes, tuple[int, object]] = {}
    for code, geom in zip(df["route_code"], df.geometry):
        level = LEVELS[code]
        for line in lines(shapely.simplify(geom, SIMPLIFY_DEG)):
            key = shapely.to_wkb(shapely.normalize(line))
            prev = best.get(key)
            if prev is None or (prev[0] != -1 and level > prev[0]) or level == -1:
                best[key] = (level, line)

    by_level: dict[int, list[str]] = {}
    for level, line in best.values():
        coords = np.asarray(line.coords)
        if len(coords) >= 2:
            by_level.setdefault(level, []).append(encode(coords))

    data = {
        "name": "Heavy Vehicle Routes - Queensland",
        "id": "TMR.QLD_HV_ROUTES",
        "attribution": "© The State of Queensland (Department of Transport and Main Roads) 2025, CC BY 3.0 AU. "
        "Queensland boundary © Australian Bureau of Statistics, CC BY 4.0.",
        "frozen": "2024-04-05",
        "note": "Static since 5 April 2024. The NHVR National Network Map is the current source.",
        "levels": {code: level for code, level in LEVELS.items()},
        "segments": {str(level): segs for level, segs in sorted(by_level.items())},
        "restrictions": restrictions(restrictions_gdb),
        "queensland": queensland_outline(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":")))
    counts = {k: len(v) for k, v in data["segments"].items()}
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB), segments by level: {counts}")
    r = data["restrictions"]
    print(f"restrictions: {len(r['points'])} points, {len(r['texts'])} distinct texts")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
