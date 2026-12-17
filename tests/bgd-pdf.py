"""OMR regression on the original PDF. Requires PyMuPDF and Pillow."""
import base64
import json
from pathlib import Path
import subprocess

import fitz
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
JS = """
import { readFileSync } from 'node:fs';
import { buildSheet, PAGE } from './js/layout.js';
import { decodeSheet } from './js/omr.js';
const sheet = buildSheet('bgd-2025');
if (process.argv[1] === 'layout') console.log(JSON.stringify({ sheet, PAGE }));
else {
  const { width, height, data } = JSON.parse(readFileSync(0, 'utf8'));
  const result = decodeSheet({ width, height, data: Buffer.from(data, 'base64') }, sheet);
  console.log(JSON.stringify(result));
}
"""


def run_node(mode, payload=None):
    return json.loads(subprocess.run(
        ["node", "--input-type=module", "-e", JS, mode], input=json.dumps(payload),
        encoding="utf-8", capture_output=True, check=True, cwd=ROOT,
    ).stdout)


def read_image(image):
    image = image.convert("RGBA")
    return run_node("decode", {
        "width": image.width, "height": image.height,
        "data": base64.b64encode(image.tobytes()).decode("ascii"),
    })


with fitz.open(ROOT / "assets" / "phieu-goc-bgddt-2025.pdf") as doc:
    page = doc[0]
    layout = run_node("layout")
    assert len(layout["sheet"]["bubbles"]) == 602
    marks = {
        **{("sbd", None, i): c for i, c in enumerate("01234567")},
        **{("code", None, i): c for i, c in enumerate("0102")},
        ("part1", 0, 0): "A", ("part1", 17, 0): "B", ("part1", 39, 0): "D",
        ("part2", 0, 0): "Đ", ("part2", 7, 3): "S",
        **{("part3", 5, i): c for i, c in enumerate("-1,5")},
    }

    def raster():
        pix = page.get_pixmap(matrix=fitz.Matrix(1.8, 1.8))
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)

    for mode, image in (("color", raster()), ("grayscale", ImageOps.grayscale(raster()))):
        result = read_image(image)
        assert not result["sbd"] and not result["code"] and not result["flags"], (mode, result)
        assert all(not answer for answer in result["answers"]["part1"] + result["answers"]["part3"])
        assert all(not any(row) for row in result["answers"]["part2"])
    for bubble in layout["sheet"]["bubbles"]:
        key = (bubble["section"], bubble["q"], bubble["slot"])
        if marks.get(key) != bubble["char"]:
            continue
        x = bubble["x"] / layout["PAGE"]["w"] * page.rect.width
        y = bubble["y"] / layout["PAGE"]["h"] * page.rect.height
        page.draw_circle((x, y), 3.3, width=0, fill=(0.08, 0.08, 0.08), color=None)
    for mode, image in (
        ("color", raster()),
        ("grayscale", ImageOps.grayscale(raster())),
        ("tilted", raster().rotate(2, resample=Image.Resampling.BICUBIC, expand=True, fillcolor="white")),
    ):
        result = read_image(image)
        assert result["sbd"] == "01234567" and result["code"] == "0102", (mode, result)
        a = result["answers"]
        assert {i: v for i, v in enumerate(a["part1"]) if v} == {0: "A", 17: "B", 39: "D"}, (mode, result)
        assert [i for i, v in enumerate(a["part2"]) if any(v)] == [0, 7], (mode, result)
        assert a["part2"][0][0] == "Đ" and a["part2"][7][3] == "S", (mode, result)
        assert a["part3"] == ["", "", "", "", "", "-1,5"], (mode, result)
        print(f"Official PDF OMR: {mode} OK")
