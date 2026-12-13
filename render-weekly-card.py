"""Render the Quant Gold weekly results as a Telegram-ready PNG."""

import argparse
from pathlib import Path
import re

from PIL import Image, ImageDraw, ImageFilter, ImageFont


WIDTH, HEIGHT = 1080, 1350
GUTTER = 70
GOLD = "#76501F"
WHITE = "#FFFFFF"
PAPER = "#EFEFEF"
TITLE = "#1B150E"
INK = "#1F2428"
MUTED = "#4B5358"
DIVIDER = "#D3D7D8"
PANEL = (GUTTER, 371, WIDTH - GUTTER, 826)

FONT_PAIRS = (
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"),
    ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
)
MONO_FONTS = (
    ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 0),
    ("/usr/share/fonts/truetype/liberation2/LiberationMono-Bold.ttf", 0),
    ("/System/Library/Fonts/Menlo.ttc", 1),
    ("/System/Library/Fonts/Supplemental/Courier New Bold.ttf", 0),
)


def select_fonts():
    mono = next(((font, index) for font, index in MONO_FONTS if Path(font).is_file()), None)
    for regular, bold in FONT_PAIRS:
        if Path(regular).is_file() and Path(bold).is_file():
            return regular, bold, mono or (bold, 0)
    raise RuntimeError("Install DejaVu Sans or Liberation Sans to render the card.")


def background():
    gradient_height = 558
    width, height = 108, 56
    gold_left = (148, 109, 66)
    gold_right = (132, 84, 32)
    fade_to = (248, 248, 248)
    pixels = []
    for y in range(height):
        fade = y / (height - 1)
        for x in range(width):
            across = x / (width - 1)
            color = (
                round((left + (right - left) * across) * (1 - fade) + neutral * fade)
                for left, right, neutral in zip(gold_left, gold_right, fade_to)
            )
            pixels.append(tuple(color))

    gradient = Image.new("RGB", (width, height))
    gradient.putdata(pixels)
    image = Image.new("RGB", (WIDTH, HEIGHT), PAPER)
    image.paste(gradient.resize((WIDTH, gradient_height), Image.Resampling.BICUBIC), (0, 0))
    return image


def fit_text(draw, xy, text, font_path, size, max_width, fill, anchor="ls", font_index=0):
    font = ImageFont.truetype(font_path, size, index=font_index)
    while font.getlength(text) > max_width and size > 1:
        size -= 1
        font = ImageFont.truetype(font_path, size, index=font_index)
    draw.text(xy, text, font=font, fill=fill, anchor=anchor)


def render(period, performance, trades, output, sample=False):
    plain, bold, (mono, mono_index) = select_fonts()
    right = WIDTH - GUTTER
    content_left, content_right = GUTTER + 46, right - 46
    label_font = ImageFont.truetype(mono, 28, index=mono_index)
    small_label = ImageFont.truetype(mono, 25, index=mono_index)
    image = background()

    shadow = Image.new("L", image.size)
    ImageDraw.Draw(shadow).rounded_rectangle(
        (PANEL[0], PANEL[1] + 20, PANEL[2], PANEL[3] + 20), radius=20, fill=39
    )
    image.paste(INK, (0, 0, WIDTH, HEIGHT), shadow.filter(ImageFilter.GaussianBlur(24)))
    draw = ImageDraw.Draw(image)

    draw.text((GUTTER, 103), "Trix Trend", font=ImageFont.truetype(bold, 40), fill=WHITE, anchor="ls")
    header = "SAMPLE / WEEKLY RESULTS" if sample else "WEEKLY RESULTS"
    draw.text((right, 98), header, font=small_label, fill=WHITE, anchor="rs")
    draw.text((GUTTER, 243), "Quant Gold", font=ImageFont.truetype(bold, 94), fill=TITLE, anchor="ls")
    fit_text(draw, (GUTTER + 4, 316), period.strip().upper(), mono, 30, right - GUTTER - 4, INK,
             font_index=mono_index)

    draw.rounded_rectangle(PANEL, radius=18, fill=WHITE)
    draw.text((content_left, 460), "WEEKLY RETURN", font=label_font, fill=MUTED, anchor="ls")
    fit_text(draw, (content_left - 4, 629), performance.replace("-", "−", 1),
             bold, 154, content_right - content_left, GOLD)
    draw.line((content_left, 684, content_right, 684), fill=DIVIDER, width=2)
    draw.text((content_left, 755), "Closed trades", font=ImageFont.truetype(plain, 36), fill=MUTED, anchor="ls")
    fit_text(draw, (content_right, 756), f"{trades:,}", bold, 41, 410, INK, anchor="rs")

    draw.text((GUTTER, 949), "RETURN BASIS", font=label_font, fill=GOLD, anchor="ls")
    draw.text((GUTTER, 1013), "Closed trades, net of commissions and swap",
              font=ImageFont.truetype(bold, 34), fill=INK, anchor="ls")

    draw.line((GUTTER, 1189, right, 1189), fill=DIVIDER, width=2)
    footer = "trixtrend.com" if sample else "Live account · trixtrend.com"
    draw.text((GUTTER, 1246), footer, font=small_label, fill=MUTED, anchor="ls")
    draw.text((GUTTER, 1285), "Past performance does not guarantee future results.",
              font=ImageFont.truetype(plain, 22), fill=MUTED, anchor="ls")

    image.save(output, format="PNG", optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--period", required=True)
    parser.add_argument("--performance", required=True, help="For example, --performance=+1.29%% or --performance=-1.29%%")
    parser.add_argument("--trades", required=True, type=int)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--sample", action="store_true", help="Mark the card as a sample")
    args = parser.parse_args()

    if not args.period.strip() or not re.fullmatch(r"[+-]?[0-9]{1,10}\.[0-9]{2}%", args.performance) or args.trades < 0:
        parser.error("Provide a period, a percentage with two decimal places, and a non-negative trade count.")

    render(args.period, args.performance, args.trades, args.output, args.sample)


if __name__ == "__main__":
    main()
