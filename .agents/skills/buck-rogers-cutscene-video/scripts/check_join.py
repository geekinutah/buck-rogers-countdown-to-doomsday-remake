#!/usr/bin/python3
"""Compare the last frame of one clip with the first frame of the next."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageStat


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: check_join.py <before.png> <after.png>", file=sys.stderr)
        return 2
    before = Image.open(sys.argv[1]).convert("RGB")
    after = Image.open(sys.argv[2]).convert("RGB")
    if before.size != after.size:
        after = after.resize(before.size, Image.Resampling.BICUBIC)
    diff = ImageChops.difference(before, after)
    mean = sum(ImageStat.Stat(diff).mean) / 3.0
    print(f"mean_abs_diff={mean:.2f} size={before.size[0]}x{before.size[1]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
