"""Turns the official 80 PLUS export into assets/psus.txt and prints the ranges per rating.

1. https://www.clearesult.com/80plus/certified-psus/all-certified-psus > Export Data > ALL
2. py scripts/psu_list.py <All_certified_psus.xlsx>

Only the standard library is needed. The printed table is the one in src/hardware/psu.rs.
"""

import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
LOADS = ("2%", "5%", "10%", "20%", "50%", "100%")
RATINGS = {"Standard": "W", "Bronze": "B", "Silver": "S", "Gold": "G", "Platinum": "P", "Titanium": "T", "Ruby": "R"}
RACK = re.compile(r"\b[1-4]U\b|EPS[12]U|CRPS|^PS3$", re.I)  # servers and consoles
# The brand people know, when the list uses the company name.
BRANDS = {
    "Sea Sonic Electronics Co., Ltd.": "Seasonic",
    "Micro-Star International Co., Ltd.": "MSI",
    "Channel Well Technology Co.": "CWT",
    "Hanmi Micronics Inc.": "Micronics",
    "FSP Technology Inc.": "FSP",
    "Be Quiet": "be quiet!",
    "ADATA": "ADATA XPG",
    "HP, Inc.": "HP",
}
COMPANY = re.compile(
    r"[ ,.]+(co|corp|corporation|ltd|limited|inc|llc|technology|technologies|electronics?|"
    r"industrial|international|enterprise|supply|power supply)\.?$",
    re.I,
)
# Manufacturer datasheets at 230 V: https://www.bequiet.com/en/powersupply/4109
DATASHEETS = [
    ("be quiet!", f"Straight Power 12 {watts}W", watts, "P", "m", curve)
    for watts, curve in (
        (750, (65, None, 88.3, 92.6, 93.8, 92.9)),
        (850, (61, None, 89.2, 93.1, 94, 92.3)),
        (1000, (64, None, 88.1, 92.2, 93.9, 91.8)),
        (1200, (65, None, 89, 93.1, 93.7, 92.4)),
        (1500, (65, None, 90.5, 93.1, 93.9, 91.9)),
    )
]


def cells(path):
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for item in ElementTree.fromstring(z.read("xl/sharedStrings.xml")):
                shared.append("".join(t.text or "" for t in item.iter(NS + "t")))
        sheet = ElementTree.fromstring(z.read("xl/worksheets/sheet1.xml"))
    for row in sheet.iter(NS + "row"):
        out = {}
        for c in row:
            column = re.match("[A-Z]+", c.get("r")).group()
            value = c.find(NS + "v")
            text = "".join(t.text or "" for t in c.iter(NS + "t"))
            if value is not None:
                text = shared[int(value.text)] if c.get("t") == "s" else value.text
            out[column] = text.strip()
        yield out


def percent(text):
    """None for blanks and for typos such as 906.65."""
    try:
        value = float(text.rstrip("%"))
    except ValueError:
        return None
    value = value * 100 if value <= 1 else value
    return value if 20 < value < 99 else None


def brand(name):
    if name in BRANDS:
        return BRANDS[name]
    while (short := COMPANY.sub("", name)) != name and len(short) > 2:
        name = short
    return name


def supplies(path):
    rows = cells(path)
    head = {title: column for column, title in next(rows).items()}
    for row in rows:
        get = lambda title: row.get(head[title], "")
        volts = {"115V Internal": "", "230V EU Internal": "e"}.get(get("Voltage"))
        curve = tuple(percent(get(load)) for load in LOADS)
        watts = get("Wattage")
        if volts is None or get("Rating") not in RATINGS or not watts.replace(".", "").isdigit():
            continue
        if not 150 <= float(watts) <= 3500 or None in curve[3:] or RACK.search(get("Form Factor")):
            continue
        model = get("Model #").replace("|", "/")
        if model:
            yield brand(get("Manufacturer")), model, int(float(watts)), RATINGS[get("Rating")], volts, curve


def main(path):
    listed = list(supplies(path))
    print(len(listed), "supplies")
    by_brand = defaultdict(dict)
    for maker, model, watts, rating, volts, curve in listed + DATASHEETS:
        by_brand[maker].setdefault((model, watts, volts), (rating, curve))  # newest first
    lines = []
    for maker in sorted(by_brand, key=str.lower):
        lines.append("#" + maker)
        for (model, watts, volts), (rating, curve) in sorted(by_brand[maker].items(), key=lambda i: i[0][0].lower()):
            values = ",".join("" if v is None else str(round(v * 10)) for v in curve)
            lines.append(f"{model}|{watts}|{rating}{volts}|{values}")
    out = Path(__file__).parent.parent / "assets" / "psus.txt"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(out.stat().st_size, "bytes,", len(by_brand), "brands")

    for rating, letter in RATINGS.items():
        columns = zip(*(s[5] for s in listed if s[3] == letter), strict=True)
        ranges = []
        for column in columns:
            values = sorted(v for v in column if v)
            n = len(values)
            ranges.append(f"({values[n // 10] / 100:.3f}, {values[n * 9 // 10] / 100:.3f})" if n >= 20 else "-")
        print(f"{rating:9}", ", ".join(ranges))


if __name__ == "__main__":
    main(sys.argv[1])
