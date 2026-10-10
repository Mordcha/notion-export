"""Draw the Notion Export toolbar icons."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons"


def draw_icon(size):
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    pad = max(1, size // 16)
    draw.rounded_rectangle(
        [pad, pad, size - 1 - pad, size - 1 - pad],
        radius=max(2, size // 5),
        fill=(31, 107, 74, 255),
    )
    left = int(size * 0.30)
    top = int(size * 0.20)
    right = int(size * 0.76)
    bottom = int(size * 0.82)
    draw.rounded_rectangle(
        [left, top, right, bottom],
        radius=max(1, size // 16),
        fill=(255, 252, 246, 255),
    )
    fold = max(2, size // 6)
    draw.polygon(
        [(right - fold, top), (right, top + fold), (right - fold, top + fold)],
        fill=(214, 226, 216, 255),
    )
    if size >= 32:
        inset = max(2, size // 12)
        thickness = max(1, size // 16)
        gap = max(3, size // 8)
        y = top + int(size * 0.34)
        for _ in range(3):
            draw.rectangle([left + inset, y, right - inset, y + thickness], fill=(31, 107, 74, 255))
            y += gap
    return image


def main():
    OUT.mkdir(exist_ok=True)
    for size in (16, 32, 48, 128):
        draw_icon(size).save(OUT / f"icon{size}.png")


if __name__ == "__main__":
    main()
