"""Reads the main colour of every wearable item from its own picture (public/thumbs/items-*.webp) and writes
src/game/items/tints.ts, so the figure on the map wears what the backpack shows. Run after dev/items.cjs:
  npx tsx -e "import {TALL,SMALL} from './src/components/items/itemSprites';console.log(JSON.stringify({TALL,SMALL}))" > /tmp/lists.json
  python3 dev/item-tints.py /tmp/lists.json"""
import colorsys, json, sys
from PIL import Image
lists = json.load(open(sys.argv[1])); out = {}
for sheet, key, h in (('tall', 'TALL', 176), ('small', 'SMALL', 96)):
    im = Image.open(f'public/thumbs/items-{sheet}.webp').convert('RGBA')
    for i, k in enumerate(lists[key]):
        x, y = i % 24 * 96, i // 24 * h
        px = [p for p in im.crop((x, y, x + 96, y + h)).getdata() if p[3] > 200]
        if not px: continue
        # the most common colour family, not the average of cloth and gold
        bins = {}
        for r, g, b, _ in px:
            hh, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v < 0.06: continue
            bins.setdefault((int(hh * 12) if s > 0.16 else -1), []).append((r, g, b))
        best = sorted(max(bins.values(), key=len), key=sum); mid = best[int(len(best) * 0.62)]
        out[k] = '%02x%02x%02x' % mid
rows = {}
for k, c in out.items():
    b, _, q = k.partition('#'); rows.setdefault(b, []).append(c)
with open('src/game/items/tints.ts', 'w') as f:
    f.write('/** Made by dev/item-tints.py: the main colour of every item picture – plain, fine, ornate; uniques have one. */\nexport const TINTS: Record<string, string> = {\n')
    for b, c in rows.items(): f.write(f"  '{b}': '{' '.join(c)}',\n")
    f.write('};\n')
