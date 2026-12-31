import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readScale } from './scaleReader.js';

// Gambar sintetis mirip timbangan MINATO: casing biru, LCD terang, angka 7-segmen gelap.
const SEGMENTS = {
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
  5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
};

function renderScale(text, { width = 600, height = 900, slant = 0.08 } = {}) {
  const data = new Uint8ClampedArray(width * height * 4);
  const fill = (x0, y0, x1, y1, rgb) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(height, Math.round(y1)); y++)
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(width, Math.round(x1)); x++) {
        const i = (y * width + x) * 4;
        data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
      }
  };
  fill(0, 0, width, height, [70, 50, 35]); // latar belakang
  fill(60, 150, 540, 800, [0, 160, 235]); // casing
  fill(120, 300, 480, 470, [70, 230, 255]); // LCD

  const hs = 40, t = 8, w = 32, pitch = 62, yu = 355, yl = yu + 46;
  const ink = [5, 60, 150];
  const digits = text.replace('.', '');
  const dotAfter = text.indexOf('.') - 1;
  const xr = 440;
  // Segmen miring: geser x sesuai posisi y.
  const seg = (cx, cy, hw, hh) => {
    for (let y = cy - hh; y < cy + hh; y++) {
      const dx = slant * ((yu + yl) / 2 - y);
      fill(cx - hw + dx, y, cx + hw + dx, y + 1, ink);
    }
  };
  [...digits].forEach((ch, idx) => {
    const k = digits.length - 1 - idx;
    const r = xr - k * pitch, l = r - w, c = (r + l) / 2;
    const on = SEGMENTS[ch];
    if (on.includes('a')) seg(c, yu - 23, w / 2 - 3, t / 2);
    if (on.includes('b')) seg(r, yu, t / 2, hs / 2 - 2);
    if (on.includes('c')) seg(r, yl, t / 2, hs / 2 - 2);
    if (on.includes('d')) seg(c, yl + 23, w / 2 - 3, t / 2);
    if (on.includes('e')) seg(l, yl, t / 2, hs / 2 - 2);
    if (on.includes('f')) seg(l, yu, t / 2, hs / 2 - 2);
    if (on.includes('g')) seg(c, (yu + yl) / 2, w / 2 - 3, t / 2);
    if (idx === dotAfter) seg(r + (pitch - w) / 2, yl + 23, 4, 4);
  });
  return { data, width, height };
}

for (const text of ['18.60', '0.840', '17.60', '23.95', '4.275']) {
  test(`membaca angka sintetis ${text}`, () => {
    const r = readScale(renderScale(text));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.text, text);
    assert.equal(r.value, Number(text));
  });
}

test('gambar tanpa layar timbangan ditolak', () => {
  const width = 400, height = 600;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = seed % 256;
    data[i] = data[i + 1] = data[i + 2] = v;
    data[i + 3] = 255;
  }
  assert.equal(readScale({ data, width, height }).ok, false);
});

test('gambar polos ditolak', () => {
  const width = 300, height = 300;
  const data = new Uint8ClampedArray(width * height * 4).fill(200);
  assert.deepEqual(readScale({ data, width, height }), { ok: false, reason: 'no_display' });
});
