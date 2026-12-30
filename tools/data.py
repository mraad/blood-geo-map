"""Usage: uv run tools/data.py POLYGONS.parquet POINTS.parquet [COUNT]

Makes web/data/zones.parquet (one multipolygon for each time zone) and web/data/points.parquet (COUNT random points, default
1,000,000) for the map, and web/data/labels.bin with the zone of each point from the input, for the test.
Both are GeoParquet with GZIP: the ParquetLayer reads only GZIP, Snappy or no compression, and engine/pages.blood reads this layout.
"""
# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==1.5.*", "pyarrow", "numpy", "pytz"]
# ///
import json, os, sys
import duckdb, numpy as np, pyarrow as pa, pyarrow.parquet as pq

polygons, points, count = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1_000_000
out = os.path.join(os.path.dirname(__file__), "..", "web", "data")
os.makedirs(out, exist_ok=True)
db = duckdb.connect()
db.execute("install spatial; load spatial")


def write(name, columns, kind, bbox):
    fields = [pa.field(n, a.type, nullable=False) for n, a in columns]
    geo = {"version": "1.1.0", "primary_column": "Shape",
           "columns": {"Shape": {"encoding": "WKB", "geometry_types": [kind], "bbox": bbox}}}
    table = pa.table([a for _, a in columns], schema=pa.schema(fields, metadata={"geo": json.dumps(geo)}))
    pq.write_table(table, f"{out}/{name}.parquet", compression="gzip", use_dictionary=False, write_statistics=False,
                   data_page_version="1.0", row_group_size=250_000)


zones = db.execute(f"""select TZID, ST_AsWKB(g), ST_XMin(g), ST_YMin(g), ST_XMax(g), ST_YMax(g) from
    (select TZID, ST_Union_Agg(Shape::GEOMETRY) g from '{polygons}' group by 1) order by 1""").fetchall()
write("zones", [("OBJECTID", pa.array(range(1, len(zones) + 1), pa.int32())), ("TZID", pa.array([z[0] for z in zones], pa.string())),
                ("Shape", pa.array([bytes(z[1]) for z in zones], pa.binary()))], "MultiPolygon",
      [min(z[2] for z in zones), min(z[3] for z in zones), max(z[4] for z in zones), max(z[5] for z in zones)])

p = db.execute(f"""select ST_X(Shape::GEOMETRY) x, ST_Y(Shape::GEOMETRY) y, coalesce(TZID, '') t from '{points}'
    using sample reservoir({count} rows) repeatable (1)""").fetchnumpy()
xy = np.column_stack([p["x"], p["y"]]).astype("<f8")
wkb = np.zeros((len(xy), 21), np.uint8)
wkb[:, 0:2] = 1
wkb[:, 5:] = xy.view(np.uint8).reshape(-1, 16)
write("points", [("OBJECTID", pa.array(np.arange(1, len(xy) + 1), pa.int32())),
                 ("Shape", pa.array([bytes(w) for w in wkb], pa.binary()))], "Point",
      [*map(float, xy.min(0)), *map(float, xy.max(0))])
index = {z[0]: i for i, z in enumerate(zones)}
np.array([index.get(t, 0xFFFFFFFF) for t in p["t"]], "<u4").tofile(f"{out}/labels.bin")
for f in ("zones.parquet", "points.parquet"):
    print(f, os.path.getsize(f"{out}/{f}"), "bytes")
print(len(zones), "zones,", len(xy), "points")
