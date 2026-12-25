#!/usr/bin/env python3
"""
Builds the web fonts in public/fonts/ from the original font files in fonts-src/ (not in git).

CJK fonts are far too big to ship whole (about 17 MB per weight), so each one is split into
small woff2 files, and fonts.css gives every file a `unicode-range`. The browser downloads only
the files that hold characters a page actually shows.

  1. "core"   : Latin, punctuation and every character used in the app's own text (src/, api/,
                court names). One file per weight that covers the whole UI.
  2. "common" : the rest of the Big5 level-1 characters (the ~5,400 everyday ones), in small files,
                for names, game titles and chat messages.
  3. "rare"   : everything else the font has, in larger files.

Each file holds characters in code point order, so fonts.css gives it one continuous range. The ranges overlap (the common files' ranges also cover rare characters), so
fonts.css lists rare first and core last: the browser tries the face declared last first, and moves
on to the next face when a file lacks a character. This keeps fonts.css small.

A font with `gap` is a Japanese one that lacks many Traditional Chinese characters (Dela Gothic):
with one continuous range, a character it lacks made the browser fetch every file whose range
covered it, the big rare ones too, before falling back to Chiron. Its ranges skip any run of more
than `gap` code points the file doesn't have, so those characters fetch nothing.

Run again after the app's text changes, so new UI characters go into the core file:

  python3 -m pip install fonttools brotli
  python3 scripts/build-fonts.py              # fonts + fonts.css
  python3 scripts/build-fonts.py --css-only   # only rewrite fonts.css
  python3 scripts/build-fonts.py --only=mincho # rebuild one folder (chiron / mincho / dela), keep the rest
"""
import glob
import os
import re
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'fonts-src')
OUT = os.path.join(ROOT, 'public', 'fonts')

# family: CSS font-family. weight: CSS font-weight (a range for one-weight fonts, so the browser
# never fakes a bold). split: False = keep only Latin, in one file.
# ui_core: False = the core file holds only Latin and punctuation, not the app's own text (for a font
# used only for user text, like game titles). chunk: characters per file outside the core.
FONTS = [
    dict(family='Chiron Hei HK', file='ChironHeiHK-Text-N.otf', weight='400', dir='chiron', split=True),
    dict(family='Chiron Hei HK', file='ChironHeiHK-Text-M.otf', weight='500', dir='chiron', split=True),
    dict(family='Chiron Hei HK', file='ChironHeiHK-Text-SB.otf', weight='600', dir='chiron', split=True),
    dict(family='Chiron Hei HK', file='ChironHeiHK-Text-B.otf', weight='700', dir='chiron', split=True),
    dict(family='Chiron Hei HK', file='ChironHeiHK-H.otf', weight='900', dir='chiron', split=True),
    dict(family='Shuei Mincho', file='DNPShueiNShogoMin-Hv.ttf', weight='100 900', dir='mincho', split=True, ui_core=False, chunk=60),
    # Chinese too, for what users type in it (賽事錄影's game and team names)
    dict(family='Dela Gothic One', file='DelaGothicOne-Regular.ttf', weight='100 900', dir='dela', split=True, ui_core=False, chunk=60, gap=16),
]

COMMON_CHUNK = 200
LEVEL2_CHUNK = 400
RARE_CHUNK = 1500

LATIN = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | set(range(0x2010, 0x2028)) | set(range(0x2030, 0x205F)) | {0x20AC, 0x2122}
CJK_PUNCT = set(range(0x3000, 0x3040)) | set(range(0xFF01, 0xFF5F)) | set(range(0xFE30, 0xFE50))


def app_chars():
    """Every character in the app's own source text."""
    files = []
    for pattern in ('src/**/*.ts', 'src/**/*.tsx', 'src/**/*.css', 'api/**/*.ts', 'index.html', 'db/schema.sql', 'public/*.html'):
        files += glob.glob(os.path.join(ROOT, pattern), recursive=True)
    chars = set()
    for f in files:
        with open(f, encoding='utf-8') as fh:
            chars |= {ord(c) for c in fh.read() if ord(c) > 0x7F}
    return chars


def big5_level(lo, hi):
    """Characters in a Big5 range, in Big5 order (level 1 = common, sorted by stroke count)."""
    out = []
    for lead in range(lo >> 8, (hi >> 8) + 1):
        for trail in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            code = (lead << 8) | trail
            if lo <= code <= hi:
                try:
                    out.append(ord(bytes([lead, trail]).decode('big5')))
                except UnicodeDecodeError:
                    pass
    return out


def chunks(seq, size):
    return [seq[i:i + size] for i in range(0, len(seq), size)]


def plan(font_cfg):
    """List of (index, codepoints, tier) to write for one font. Tier: 3 core, 2 common, 1 level 2, 0 rare."""
    cmap = set(TTFont(os.path.join(SRC, font_cfg['file']), lazy=True).getBestCmap())
    if not font_cfg['split']:
        return [(0, sorted(LATIN & cmap), 3)]
    core = (LATIN | CJK_PUNCT | (app_chars() if font_cfg.get('ui_core', True) else set())) & cmap
    common_size = font_cfg.get('chunk', COMMON_CHUNK)
    taken = set(core)
    tiers = [(sorted(core), 3, len(core))]
    for seq, size, tier in ((big5_level(0xA440, 0xC67E), common_size, 2), (big5_level(0xC940, 0xF9D5), max(common_size * 2, LEVEL2_CHUNK // 2), 1)):
        seq = sorted(set(seq) & cmap - taken)
        taken |= set(seq)
        tiers.append((seq, tier, size))
    tiers.append((sorted(cmap - taken), 0, RARE_CHUNK))
    out = []
    for seq, tier, size in tiers:
        for g in chunks(seq, size):
            out.append((len(out), g, tier))
    return out


def chunk_name(font_cfg, index):
    return f"{font_cfg['weight'].split()[0]}-{index:02d}.woff2"


def write_chunk(job):
    font_cfg, index, codepoints, tier = job
    font = TTFont(os.path.join(SRC, font_cfg['file']))
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.hinting = False
    opts.desubroutinize = True
    opts.layout_features += ['palt', 'halt', 'vert', 'vrt2', 'locl']
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=codepoints)
    sub.subset(font)
    name = chunk_name(font_cfg, index)
    path = os.path.join(OUT, font_cfg['dir'], name)
    font.flavor = 'woff2'
    font.save(path)
    return font_cfg, index, codepoints, tier, name, os.path.getsize(path)


def unicode_range(cps, gap=None):
    """One continuous range, or with gap: runs of code points, a hole of up to gap code points kept inside a run."""
    if not gap:
        return f'U+{min(cps):X}-{max(cps):X}'
    cps = sorted(cps)
    runs = [[cps[0], cps[0]]]
    for c in cps[1:]:
        if c - runs[-1][1] <= gap:
            runs[-1][1] = c
        else:
            runs.append([c, c])
    return ', '.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in runs)


def write_css(results, kept=None):
    css = ['/* Generated by scripts/build-fonts.py. Do not edit by hand. */']
    if kept:
        css += kept
    # rare first, core last (see the note at the top)
    order = sorted(results, key=lambda r: (r[0]['family'], r[0]['weight'], r[3], r[1]))
    for font_cfg, index, cps, tier, name, _size in order:
        rng = unicode_range(cps, font_cfg.get('gap'))
        css.append(
            '@font-face {'
            f" font-family: '{font_cfg['family']}'; font-style: normal; font-weight: {font_cfg['weight']}; font-display: swap;"
            f" src: url('/fonts/{font_cfg['dir']}/{name}') format('woff2');"
            f' unicode-range: {rng}; }}'
        )
    path = os.path.join(OUT, 'fonts.css')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(css) + '\n')
    print(f'fonts.css {os.path.getsize(path) / 1e3:.0f} KB')


def main():
    missing = [f['file'] for f in FONTS if not os.path.exists(os.path.join(SRC, f['file']))]
    if missing:
        sys.exit(f'Missing in fonts-src/: {", ".join(missing)}')

    jobs = []
    for f in FONTS:
        jobs += [(f, i, cps, tier) for i, cps, tier in plan(f)]

    only = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--only=')), None)
    if '--css-only' in sys.argv:
        only = ''
    todo = [j for j in jobs if only is None or j[0]['dir'] == only]

    def existing(job):
        f, i, cps, tier = job
        path = os.path.join(OUT, f['dir'], chunk_name(f, i))
        if not os.path.exists(path):
            sys.exit(f'{path} is missing: rebuild that folder')
        return (f, i, cps, tier, chunk_name(f, i), os.path.getsize(path))

    if only:
        # Rebuilding one folder: the other folders' files were cut from an older plan (the app's text
        # changes what goes in each Chiron file), so keep their fonts.css lines as they are.
        css_path = os.path.join(OUT, 'fonts.css')
        with open(css_path, encoding='utf-8') as fh:
            kept = [l for l in fh.read().splitlines() if l.startswith('@font-face') and f"/fonts/{only}/" not in l]
        results = []
    else:
        kept = None
        results = [existing(j) for j in jobs if j not in todo]
    for d in {j[0]['dir'] for j in todo}:
        shutil.rmtree(os.path.join(OUT, d), ignore_errors=True)
        os.makedirs(os.path.join(OUT, d))
    if todo:
        print(f'{len(todo)} files to write…', flush=True)
        # Each worker holds a whole CJK font in memory (~1 GB), so keep the pool small.
        with ProcessPoolExecutor(max_workers=int(os.environ.get('FONT_JOBS', '3'))) as pool:
            for n, r in enumerate(pool.map(write_chunk, todo), 1):
                results.append(r)
                if n % 20 == 0 or n == len(todo):
                    print(f'  {n}/{len(todo)}', flush=True)
    write_css(results, kept)

    if only:
        return
    total = {}
    for font_cfg, index, cps, tier, name, size in results:
        key = f"{font_cfg['family']} {font_cfg['weight']}"
        total[key] = total.get(key, 0) + size
    for key, size in total.items():
        core = next(r[5] for r in results if f"{r[0]['family']} {r[0]['weight']}" == key and r[1] == 0)
        print(f'{key:24s} all files {size / 1e6:6.2f} MB · core file {core / 1e3:6.0f} KB')


if __name__ == '__main__':
    main()
