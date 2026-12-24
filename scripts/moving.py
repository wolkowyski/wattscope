"""Joins the frames of a picture of the README that moves: `py scripts/moving.py <folder> <file> <width> <ms>`.

`pictures.js` calls it. It needs Pillow, which nothing else here does.
"""

import sys
from pathlib import Path

from PIL import Image

folder, out, width, ms = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
frames = []
for path in sorted(folder.glob("*.webp")):
    frame = Image.open(path).convert("RGB")
    frames.append(frame.resize((width, round(frame.height * width / frame.width)), Image.LANCZOS))
frames[0].save(out, save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=68, method=4)
