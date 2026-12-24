"""Generator logo PAWA — semua glyph dibangun di grid integer (stroke 3, tinggi 20)."""
import os
import re

OUT = "/Users/bravo/Documents/PORTO/docs/brand/logo"
BLACK, WHITE = "#000000", "#FFFFFF"
VARIANTS = {"black-on-white": (BLACK, WHITE), "white-on-black": (WHITE, BLACK)}

# Arah A "Grid": rectilinear, union rect
GLYPH_RECTS = {
    "P": (10, [(0, 0, 3, 20), (0, 0, 10, 3), (7, 0, 3, 11), (0, 8, 10, 3)]),
    "A": (10, [(0, 0, 3, 20), (7, 0, 3, 20), (0, 0, 10, 3), (0, 8, 10, 3)]),
    "W": (13, [(0, 0, 3, 20), (5, 8, 3, 12), (10, 0, 3, 20), (0, 17, 13, 3)]),
}

# Arah B "Chamfer": outline tunggal, potongan 45 derajat (evenodd)
GLYPH_PATHS_B = {
    "P": "M0 0H7L10 3V11H3V20H0Z M3 3V8H7V3Z",
    "W": "M0 0H3V17H5V8H8V17H10V0H13V20H3L0 17Z",
}


def rect_path(rects, ox, oy):
    return "".join(f"M{ox+x} {oy+y}h{w}v{h}h{-w}Z" for x, y, w, h in rects)


def text_path(word, ox, oy, gap=3):
    d, x = "", ox
    for ch in word:
        w, rects = GLYPH_RECTS[ch]
        d += rect_path(rects, x, oy)
        x += w + gap
    return d


def shift_path(d, ox, oy):
    """Geser path absolut sederhana (M/H/V/L/Z)."""
    parts, cmd, idx = [], None, 0
    for tok in re.findall(r"[MHVLZ]|-?\d+", d):
        if tok.isalpha():
            cmd, idx = tok, 0
            parts.append(tok)
            continue
        n = int(tok)
        if cmd == "H":
            n += ox
        elif cmd == "V":
            n += oy
        else:
            n += ox if idx % 2 == 0 else oy
            idx += 1
        parts.append(str(n))
    s = ""
    for t in parts:
        if not t.isalpha() and s and not s[-1].isalpha():
            s += " "
        s += t
    return s


def svg(w, h, bg, body, title):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" '
        f'width="{w*8}" height="{h*8}" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>\n"
        f'  <rect width="{w}" height="{h}" fill="{bg}"/>\n'
        f"{body}"
        f"</svg>\n"
    )


def write(name, content):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(content)
    print("wrote", name)


# Monogram: kanvas 32, P x3-13, W x16-29, y6-26
MONO_A = rect_path(GLYPH_RECTS["P"][1], 3, 6) + rect_path(GLYPH_RECTS["W"][1], 16, 6)
MONO_B = shift_path(GLYPH_PATHS_B["P"], 3, 6) + " " + shift_path(GLYPH_PATHS_B["W"], 16, 6)

for v, (fg, bg) in VARIANTS.items():
    # Arah A: set lengkap
    write(f"pawa-monogram-{v}.svg",
          svg(32, 32, bg, f'  <path fill="{fg}" d="{MONO_A}"/>\n', "PAWA monogram PW"))
    write(f"pawa-wordmark-{v}.svg",
          svg(64, 32, bg, f'  <path fill="{fg}" d="{text_path("PAWA", 6, 6)}"/>\n', "PAWA wordmark"))
    lockup = (f'  <rect width="32" height="32" fill="{fg}"/>\n'
              f'  <path fill="{bg}" d="{MONO_A}"/>\n'
              f'  <path fill="{fg}" d="{text_path("PAWA", 42, 6)}"/>\n')
    write(f"pawa-lockup-{v}.svg", svg(100, 32, bg, lockup, "PAWA lockup"))

    # Arah B: Chamfer
    write(f"explorations/b-chamfer-monogram-{v}.svg",
          svg(32, 32, bg, f'  <path fill="{fg}" fill-rule="evenodd" d="{MONO_B}"/>\n',
              "PAWA monogram PW chamfer"))
    # Arah C: Frame (bingkai tipis 1 unit, selaras border tipis situs)
    # kanvas 40: blok glyph 26x20 di x7 y10, bingkai 1 unit di tepi
    mono_c = rect_path(GLYPH_RECTS["P"][1], 7, 10) + rect_path(GLYPH_RECTS["W"][1], 20, 10)
    frame = (f'  <rect x="1.5" y="1.5" width="37" height="37" fill="none" stroke="{fg}" stroke-width="1"/>\n'
             f'  <path fill="{fg}" d="{mono_c}"/>\n')
    write(f"explorations/c-frame-monogram-{v}.svg", svg(40, 40, bg, frame, "PAWA monogram PW frame"))

fg, bg = VARIANTS["white-on-black"]
write("favicon.svg", svg(32, 32, bg, f'  <path fill="{fg}" d="{MONO_A}"/>\n', "PAWA"))
