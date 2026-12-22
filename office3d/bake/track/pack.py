"""Turns the bake's float arrays into the light images the page loads.

  python pack.py <bake folder> <office3d/assets/house>

Each image holds (light / range) ** (1 / 2.2), so the page reads it as an ordinary sRGB texture.
"""
import sys, json, os
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; meta = json.load(open(f'{src}/house-raw.json')); os.makedirs(out, exist_ok=True)
load = lambda n: np.load(f'{src}/{n}.npy').astype('float32')
noise = np.random.default_rng(1)
info = {'sun': meta['sun'], 'areas': {k: meta[k] for k in ('floor', 'terrain', 'probe')}, 'range': {}}
def smooth(a):  # furniture tops block the odd probe: a small blur hides them
    k = np.array([1, 4, 6, 4, 1], 'f') / 16
    for ax in (0, 1): a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 2, 'edge'), k, 'valid'), ax, a)
    return a
for time in ('day', 'night'):
    for layer in ('floor', 'terrain', 'static', 'probe'):
        parts = ['probe_up', 'probe_down'] if layer == 'probe' else [layer]; tiles = []
        for p in parts:
            a = load(f'{p}-{time}') + (load(f'{p}-sun') if time == 'day' else 0); tiles.append(smooth(smooth(a)) if layer == 'probe' else a)
        # strips right beside a lamp may clip
        a = np.concatenate(tiles, 1); lit = a[a.max(2) > 0]; top = min(float(np.percentile(lit.max(1), 99.8)), {'static-day': 1.8, 'static-night': 3.6}.get(f'{layer}-{time}', 9)); info['range'][f'{layer}-{time}'] = round(top, 4)
        v = np.clip(a / top, 0, 1); v = np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055) * 255 + noise.uniform(-.5, .5, v.shape)
        im = Image.fromarray(np.clip(np.round(v), 0, 255).astype('uint8')); im.save(f'{out}/{layer}-{time}.webp', quality=90 if layer != 'probe' else 98, method=6)
        if layer == 'static': im.resize((2048, 2048), Image.LANCZOS).save(f'{out}/{layer}-{time}-small.webp', quality=88, method=6)
        print(layer, time, im.size, round(top, 3), os.path.getsize(f'{out}/{layer}-{time}.webp') // 1024, 'KB')
json.dump(info, open(f'{out}/light.json', 'w'), separators=(',', ':'))
