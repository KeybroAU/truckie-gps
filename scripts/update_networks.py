"""Builds the downloadable heavy vehicle network files the app checks for updates.

    pip install numpy shapely
    python scripts/update_networks.py OUT_DIR

Writes OUT_DIR/networks/<id>.json in the same format as src/data/qld-hv-network.json
(with `area` holding the state outline) and OUT_DIR/manifest.json listing each file's
SHA-256. Nothing in the output depends on when it ran, so an unchanged source gives a
byte-identical file and the scheduled job only commits real changes.

Sources, all public ArcGIS REST services that need no key:
- Western Australia: Main Roads WA HVS Networks, Tandem Drive 1-10 All Networks (CC BY 4.0).
- Tasmania: Department of State Growth HVN Freight Roads and Bridges, 23 m and 26 m B-double (CC BY 4.0).
- ACT: ACT Government B-double routes.
- State outlines: ABS ASGS 2021 states (CC BY 4.0).
"""

import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import shapely

SIMPLIFY_DEG = 0.00002
OUTLINE_SIMPLIFY_DEG = 0.0005
PROHIBITED = -1
USER_AGENT = "truckie-gps-data/1.0 (+https://github.com/KeybroAU/truckie-gps)"
ABS_STATES = "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/STE/MapServer/0"
WA = "https://gisservices.mainroads.wa.gov.au/arcgis/rest/services/OpenData/HVS_Networks_DataPortal/MapServer/78"
TAS = "https://data.stategrowth.tas.gov.au/ags/rest/services/HVN/FREIGHT_ROADSBRIDGES/MapServer"
ACT = "https://services1.arcgis.com/E5n4f1VY84i0xSjy/arcgis/rest/services/ACT_B_Double_Routes_2025/FeatureServer/0"


def get_json(url: str, params: dict, tries: int = 4):
    body = urllib.parse.urlencode({**params, "f": "json"}).encode()
    for attempt in range(tries):
        try:
            req = urllib.request.Request(f"{url}/query", data=body, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=120) as res:
                data = json.load(res)
            if "error" in data:
                raise RuntimeError(f"{url}: {data['error']}")
            return data
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(4 * 2**attempt)


def features(url: str, where: str, fields: list[str], chunk: int = 500):
    """Every feature matching `where`, fetched by object id so server paging limits don't matter."""
    ids = sorted(get_json(url, {"where": where, "returnIdsOnly": "true"}).get("objectIds") or [])
    out = []
    for i in range(0, len(ids), chunk):
        data = get_json(
            url,
            {
                "objectIds": ",".join(map(str, ids[i : i + chunk])),
                "outFields": ",".join(fields),
                "outSR": 4326,
                "geometryPrecision": 6,
                "returnGeometry": "true",
            },
        )
        out.extend(data["features"])
    if len(out) != len(ids):
        raise RuntimeError(f"{url}: expected {len(ids)} features, got {len(out)}")
    return out


def encode(coords: np.ndarray, precision: int = 5) -> str:
    """Google polyline encoding of (lon, lat) pairs, written lat first."""
    ints = np.round(coords[:, ::-1] * 10**precision).astype(np.int64)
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


def paths(feature) -> list[shapely.LineString]:
    geom = feature.get("geometry") or {}
    return [shapely.LineString(p) for p in geom.get("paths", []) if len(p) >= 2]


class Builder:
    def __init__(self):
        self.best: dict[bytes, tuple[int, shapely.LineString]] = {}
        self.texts: list[str] = []
        self.points: set[tuple] = set()

    def add(self, line: shapely.LineString, level: int):
        line = shapely.simplify(line, SIMPLIFY_DEG)
        if line.is_empty or len(line.coords) < 2:
            return
        key = shapely.to_wkb(shapely.normalize(line))
        prev = self.best.get(key)
        if prev is None or (prev[0] != PROHIBITED and level > prev[0]) or level == PROHIBITED:
            self.best[key] = (level, line)

    def condition(self, line: shapely.LineString, level: int, text: str):
        text = " ".join(text.split())
        if text not in self.texts:
            self.texts.append(text)
        mid = line.interpolate(0.5, normalized=True)
        self.points.add((round(mid.y, 5), round(mid.x, 5), level, 0, self.texts.index(text)))

    def segments(self) -> dict[str, list[str]]:
        by_level: dict[int, list[str]] = {}
        for level, line in self.best.values():
            by_level.setdefault(level, []).append(encode(np.asarray(line.coords)))
        return {str(level): sorted(segs) for level, segs in sorted(by_level.items())}

    def restrictions(self):
        return {"types": ["General Access"], "texts": self.texts, "points": [list(p) for p in sorted(self.points)]}


def outline(state: str) -> list[str]:
    data = get_json(
        ABS_STATES,
        {
            "where": f"state_name_2021 = '{state}'",
            "outFields": "state_name_2021",
            "outSR": 4326,
            "maxAllowableOffset": OUTLINE_SIMPLIFY_DEG,
            "geometryPrecision": 5,
        },
    )
    rings = data["features"][0]["geometry"]["rings"]
    polys = [shapely.Polygon(r) for r in rings]
    # Islands smaller than about 50 km² carry no network. Holes are rings too, but no
    # state outline has a hole big enough to matter here.
    return [encode(np.asarray(p.exterior.coords)) for p in sorted(polys, key=lambda p: -p.area) if p.area > 0.005]


def western_australia():
    # Tandem Drive networks: 1 is 19 m semi-trailers, 2-4 are 27.5 m B-doubles,
    # 5-8 are 36.5 m combinations and 9-10 are 53.5 m road trains (MRWA design guide, table 5.2.2).
    level_for = {**dict.fromkeys(range(2, 5), 2), **dict.fromkeys(range(5, 9), 3), 9: 4, 10: 4}
    b = Builder()
    for f in features(WA, "MAX_NETWORK >= 2", ["MAX_NETWORK"]):
        level = level_for.get(int(f["attributes"]["MAX_NETWORK"] or 0))
        if level:
            for line in paths(f):
                b.add(line, level)
    return {
        "name": "Restricted Access Vehicle networks - Western Australia",
        "region": "WA",
        "attribution": "© Main Roads Western Australia, CC BY 4.0. WA boundary © Australian Bureau of Statistics, CC BY 4.0.",
        "note": "Tandem drive networks 2 to 10. Network conditions, tri drive, concessional and PBS networks are not included.",
        "segments": b.segments(),
        "area": outline("Western Australia"),
    }


def tasmania():
    b = Builder()
    for layer, level in ((92, 1), (89, 2)):
        for f in features(f"{TAS}/{layer}", "1=1", ["RDACCESS", "COMMENTS"]):
            access = (f["attributes"].get("RDACCESS") or "").lower()
            comment = (f["attributes"].get("COMMENTS") or "").strip()
            for line in paths(f):
                if access.startswith("restricted"):
                    if level == 1:
                        b.add(line, PROHIBITED)
                    continue
                b.add(line, level)
                if access.startswith("conditionally") and comment:
                    b.condition(line, level, comment)
    return {
        "name": "B-double networks - Tasmania",
        "region": "TAS",
        "attribution": "© State of Tasmania (Department of State Growth), CC BY 4.0. TAS boundary © Australian Bureau of Statistics, CC BY 4.0.",
        "note": "23 m and 26 m B-double networks. Road trains are not permitted in Tasmania.",
        "segments": b.segments(),
        "restrictions": b.restrictions(),
        "area": outline("Tasmania"),
    }


def act():
    b = Builder()
    for f in features(ACT, "1=1", ["OBJECTID"]):
        for line in paths(f):
            b.add(line, 2)
    return {
        "name": "B-double routes - ACT",
        "region": "ACT",
        "attribution": "© ACT Government. ACT boundary © Australian Bureau of Statistics, CC BY 4.0.",
        "note": "B-double routes up to 26 m.",
        "segments": b.segments(),
        "area": outline("Australian Capital Territory"),
    }


DATA_README = """# Truckie GPS map data

Built by `scripts/update_networks.py` on the main branch and refreshed every 4 hours by
the "Update map data" workflow, which commits here only when a source changed. The app
downloads `manifest.json` and any network file whose SHA-256 differs from its copy.

| File | Source | Licence |
| --- | --- | --- |
| `networks/wa.json` | Main Roads Western Australia, Tandem Drive 1-10 All Networks | CC BY 4.0 |
| `networks/tas.json` | Tasmanian Department of State Growth, B-double 23 m and 26 m networks | CC BY 4.0 |
| `networks/act.json` | ACT Government, B-double routes | ACT Government |

State outlines from the Australian Bureau of Statistics ASGS 2021, CC BY 4.0.
"""


def main(out_dir: str):
    out = Path(out_dir)
    (out / "networks").mkdir(parents=True, exist_ok=True)
    (out / "README.md").write_text(DATA_README)
    manifest_path = out / "manifest.json"
    old = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"datasets": []}
    previous = {d["id"]: d for d in old.get("datasets", [])}
    datasets = []
    failed = []
    for ident, build in (("wa", western_australia), ("tas", tasmania), ("act", act)):
        path = out / "networks" / f"{ident}.json"
        try:
            data = build()
        except Exception as e:  # noqa: BLE001 - one state being down must not drop the others
            print(f"{ident}: source failed, keeping the previous file: {e}", file=sys.stderr)
            failed.append(ident)
            if ident in previous and path.exists():
                datasets.append(previous[ident])
            continue
        body = json.dumps({"id": ident, **data}, separators=(",", ":"), sort_keys=True).encode()
        digest = hashlib.sha256(body).hexdigest()
        if previous.get(ident, {}).get("sha256") != digest:
            path.write_bytes(body)
            print(f"{ident}: updated ({len(body) / 1e6:.2f} MB)")
        else:
            print(f"{ident}: unchanged")
        datasets.append(
            {
                "id": ident,
                "region": data["region"],
                "name": data["name"],
                "file": f"networks/{ident}.json",
                "sha256": digest,
                "bytes": len(body),
            }
        )
    manifest = {"schema": 1, "datasets": datasets}
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
    if len(failed) == 3:
        sys.exit("every source failed")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
