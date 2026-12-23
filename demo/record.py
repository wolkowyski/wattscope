"""Turns a recording of `/events` into the readings of the demo.

    curl -N http://127.0.0.1:8787/events > events.txt      (a few minutes, and Ctrl+C)
    py demo/record.py events.txt

What tells who or where somebody is stays out: the key of the phone, the smart plug, the programs
and everything that was chosen in the settings but the PC itself."""
import json
import pathlib
import sys

KEPT = ("psu", "psu_w", "cooler", "fans", "radiator", "case", "board", "skin", "lights", "slots", "card", "strips")
LONG = 180  # readings

meta, detail, readings = None, None, []
event = None
for line in pathlib.Path(sys.argv[1]).read_text(encoding="utf-8", errors="ignore").splitlines():
    if line.startswith("event: "):
        event = line[7:]
    elif line.startswith("data: "):
        try:
            data = json.loads(line[6:])
        except ValueError:
            break  # the recording was cut here
        if event == "meta":
            meta = data
        elif event == "detail":
            detail = data
        elif event is None and detail:
            readings.append([data, detail])
        event = None

for sample, _ in readings:
    for name in ("t", "used", "hour", "front"):
        sample.pop(name, None)
meta["config"] = {key: value if key in KEPT else "" for key, value in meta["config"].items()}
for name in ("history", "update", "window", "lang", "version"):
    meta.pop(name, None)
for disk in meta["disks"]:
    disk["name"] = disk["name"].replace("ProductCode", "USB")
out = pathlib.Path(__file__).with_name("readings.json")
out.write_text(json.dumps({"meta": meta, "readings": readings[-LONG:]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(readings), "readings,", out.stat().st_size // 1024, "KB")
