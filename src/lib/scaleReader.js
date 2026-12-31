/**
 * Pembaca angka layar timbangan digital 7-segmen (LCD) dari foto.
 *
 * Murni JavaScript tanpa DOM, berjalan sepenuhnya di perangkat:
 * gambar tidak dikirim ke mana pun dan tidak disimpan.
 *
 * Masukan : { data: Uint8ClampedArray RGBA, width, height }
 * Keluaran: { ok: true, value, text, digits, decimals, confidence, warnings }
 *        | { ok: false, reason: 'no_display' | 'unreadable' }
 *
 * Cara kerja singkat:
 * 1. Gambar diperkecil dan diambil channel hijau (paling kontras untuk LCD biru/cyan).
 * 2. Threshold adaptif: piksel yang jauh lebih gelap dari sekitarnya = "goresan".
 * 3. Segmen tegak (b, c, e, f) muncul sebagai gumpalan sempit-tinggi yang
 *    tersusun dua tingkat; kelompok terbaik dianggap sebagai baris angka.
 * 4. Kemiringan foto (tilt) dan huruf miring (slant) diperkirakan dari segmen itu.
 * 5. Posisi digit dicocokkan ke grid (jarak antardigit & lebar digit),
 *    lalu 7 segmen tiap digit diuji, dan titik desimal dicari di antara digit.
 */

// Pola segmen → digit. Urutan bit: a b c d e f g.
const PATTERNS = {
  '1111110': '0',
  '0110000': '1',
  '0000110': '1', // "1" di kolom kiri
  '1101101': '2',
  '1111001': '3',
  '0110011': '4',
  '1011011': '5',
  '1011111': '6',
  '0011111': '6', // 6 tanpa garis atas
  '1110000': '7',
  '1110010': '7', // 7 dengan kaki kiri atas
  '1111111': '8',
  '1111011': '9',
  '1110011': '9', // 9 tanpa garis bawah
};
const PATTERN_KEYS = Object.keys(PATTERNS);

// Ukuran kerja (lebar, piksel) dan kekuatan threshold yang dicoba.
// Beberapa ukuran agar layar yang kecil (foto jauh) maupun besar (close-up) terbaca.
const WORK_WIDTHS = [300, 200, 420, 130];
const DARK_RATIOS = [0.7, 0.8];
// Di bawah ini hasil dianggap tidak terbaca.
const MIN_CONFIDENCE = 0.45;

let DEBUG = null;
/** Hanya untuk pengujian: fungsi yang menerima objek diagnosis. */
export function setDebug(fn) {
  DEBUG = fn;
}

export function readScale(image) {
  if (!image || !image.data || !image.width || !image.height) return { ok: false, reason: 'no_display' };

  // Kumpulkan pembacaan dari beberapa skala/threshold, lalu ambil konsensus.
  const votes = new Map();
  let sawRow = false;
  for (const w of WORK_WIDTHS) {
    const pre = preprocess(image, w);
    for (const ratio of DARK_RATIOS) {
      const P = { ...pre, mask: makeMask(pre, ratio) };
      const comps = components(P);
      const row = findDigitRow(comps, P);
      if (!row) continue;
      sawRow = true;
      const res = decodeRow(row, comps, P);
      DEBUG?.({ w, ratio, res });
      if (!res.ok) continue;
      const v = votes.get(res.text) ?? { res, score: 0, count: 0 };
      v.score += res.confidence;
      v.count++;
      if (res.confidence > v.res.confidence) v.res = { ...res };
      votes.set(res.text, v);
    }
    // Cukup jika dua pembacaan sudah sepakat dengan yakin.
    const top = [...votes.values()].sort((a, b) => b.score - a.score)[0];
    if (top && top.count >= 2 && top.score >= 1.4 && votes.size === 1) break;
  }

  if (!votes.size) return { ok: false, reason: sawRow ? 'unreadable' : 'no_display' };
  const ranked = [...votes.values()].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const res = { ...best.res, warnings: [...best.res.warnings] };
  const total = ranked.reduce((sum, v) => sum + v.score, 0);
  const agreement = best.score / total;
  if (ranked.length > 1) {
    res.warnings.push('ambiguous');
    res.alternatives = ranked.slice(1, 3).map((v) => v.res.text);
  }
  res.confidence = Math.round(res.confidence * (0.5 + 0.5 * agreement) * 100) / 100;
  // Hanya satu pembacaan yang berhasil: kurang meyakinkan.
  if (best.count === 1) res.confidence *= 0.8;
  res.confidence = Math.round(res.confidence * 100) / 100;
  if (res.confidence < MIN_CONFIDENCE) return { ok: false, reason: 'unreadable' };
  return res;
}

// ---------- 1 & 2: perkecil + threshold adaptif ----------

function preprocess({ data, width, height }, targetW) {
  const s = Math.max(1, width / targetW);
  const W = Math.max(1, Math.round(width / s));
  const H = Math.max(1, Math.round(height / s));
  const g = new Float32Array(W * H);
  // Rata-rata kotak (area averaging) pada channel hijau.
  for (let y = 0; y < H; y++) {
    const sy0 = Math.floor(y * s), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * s));
    for (let x = 0; x < W; x++) {
      const sx0 = Math.floor(x * s), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * s));
      let sum = 0, n = 0;
      for (let yy = sy0; yy < sy1 && yy < height; yy++) {
        let i = (yy * width + sx0) * 4 + 1;
        for (let xx = sx0; xx < sx1 && xx < width; xx++, i += 4) { sum += data[i]; n++; }
      }
      g[y * W + x] = n ? sum / n : 0;
    }
  }
  // Integral image untuk rata-rata lokal.
  const W1 = W + 1;
  const ii = new Float64Array(W1 * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += g[y * W + x];
      ii[(y + 1) * W1 + x + 1] = ii[y * W1 + x + 1] + row;
    }
  }
  return { W, H, g, ii };
}

function makeMask({ W, H, g, ii }, ratio) {
  const W1 = W + 1;
  const r = Math.max(4, Math.round(Math.max(W, H) / 28));
  const mask = new Uint8Array(W * H);
  const minDiff = ratio <= 0.7 ? 20 : 12;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const mean = (ii[y1 * W1 + x1] - ii[y0 * W1 + x1] - ii[y1 * W1 + x0] + ii[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
      const v = g[y * W + x];
      mask[y * W + x] = v < mean * ratio && mean - v > minDiff ? 1 : 0;
    }
  }
  return mask;
}

function components({ W, H, mask }) {
  const lab = new Int32Array(W * H);
  const comps = [];
  const stack = [];
  for (let p = 0; p < W * H; p++) {
    if (!mask[p] || lab[p]) continue;
    const c = { id: comps.length + 1, x0: W, y0: H, x1: -1, y1: -1, area: 0, sx: 0, sy: 0 };
    lab[p] = c.id;
    stack.push(p);
    while (stack.length) {
      const q = stack.pop();
      const x = q % W, y = (q / W) | 0;
      c.area++; c.sx += x; c.sy += y;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      if (x > 0 && mask[q - 1] && !lab[q - 1]) { lab[q - 1] = c.id; stack.push(q - 1); }
      if (x < W - 1 && mask[q + 1] && !lab[q + 1]) { lab[q + 1] = c.id; stack.push(q + 1); }
      if (y > 0 && mask[q - W] && !lab[q - W]) { lab[q - W] = c.id; stack.push(q - W); }
      if (y < H - 1 && mask[q + W] && !lab[q + W]) { lab[q + W] = c.id; stack.push(q + W); }
    }
    c.w = c.x1 - c.x0 + 1;
    c.h = c.y1 - c.y0 + 1;
    c.cx = c.sx / c.area;
    c.cy = c.sy / c.area;
    comps.push(c);
  }
  return comps;
}

// ---------- 3 & 4: cari baris angka ----------

const median = (arr) => {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function findDigitRow(comps, P) {
  const verts = comps.filter(
    (c) => c.h >= 6 && c.h <= P.H * 0.45 && c.h >= c.w * 1.8 && c.area >= c.w * c.h * 0.3,
  );
  let best = null;
  for (const seed of verts) {
    const hc = seed.h;
    const group = verts.filter(
      (k) =>
        Math.abs(k.h - hc) <= 0.4 * hc &&
        Math.abs(k.cx - seed.cx) <= 7 * hc &&
        Math.abs(k.cy - seed.cy) <= 1.7 * hc + 0.15 * Math.abs(k.cx - seed.cx),
    );
    const row = analyzeGroup(group);
    if (row && (!best || row.score > best.score)) best = row;
  }
  return best;
}

function analyzeGroup(group) {
  if (group.length < 3) return null;
  const hs = median(group.map((c) => c.h));

  // Tilt: kemiringan garis tingkat, dari pasangan segmen setingkat.
  const slopes = [];
  for (let i = 0; i < group.length; i++)
    for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      const dx = b.cx - a.cx;
      if (Math.abs(dx) > hs && Math.abs(b.cy - a.cy) < 0.45 * hs) slopes.push((b.cy - a.cy) / dx);
    }
  const tilt = slopes.length ? median(slopes) : 0;
  if (Math.abs(tilt) > 0.25) return null;
  const x0 = median(group.map((c) => c.cx));
  const ry = (c) => c.cy - tilt * (c.cx - x0);

  // Dua tingkat: pisahkan pada celah terbesar posisi vertikal.
  const ys = group.map(ry).sort((a, b) => a - b);
  let gap = 0, split = 0;
  for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > gap) { gap = ys[i] - ys[i - 1]; split = (ys[i] + ys[i - 1]) / 2; }
  if (gap < 0.55 * hs) return null;
  const upper = group.filter((c) => ry(c) < split);
  const lower = group.filter((c) => ry(c) >= split);
  if (!upper.length || !lower.length) return null;
  const yu = median(upper.map(ry));
  const yl = median(lower.map(ry));
  const d = yl - yu;
  if (d < 0.8 * hs || d > 1.6 * hs) return null;

  // Anggota harus dekat dengan salah satu tingkat.
  const members = group.filter((c) => {
    const y = ry(c);
    return Math.abs(y - yu) <= 0.35 * hs || Math.abs(y - yl) <= 0.35 * hs;
  });
  if (members.length < 3) return null;
  const isUpper = (c) => Math.abs(ry(c) - yu) < Math.abs(ry(c) - yl);

  // Slant: geser horizontal segmen atas terhadap segmen bawah di kolom yang sama.
  const shifts = [];
  for (const u of members.filter(isUpper))
    for (const l of members.filter((c) => !isUpper(c)))
      if (Math.abs(u.cx - l.cx) < 0.45 * hs) shifts.push(u.cx - l.cx);
  const slant = shifts.length ? median(shifts) : 0;

  // Posisi kolom (dikoreksi slant ke garis tengah), lalu gabungkan yang berdekatan.
  const xs = members
    .map((c) => c.cx + (isUpper(c) ? -slant / 2 : slant / 2))
    .sort((a, b) => a - b);
  // Pangkas anggota yang terpisah jauh dari kelompok utama.
  const runs = [[xs[0]]];
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] > 2.3 * hs) runs.push([]);
    runs[runs.length - 1].push(xs[i]);
  }
  const mainRun = runs.reduce((a, b) => (b.length > a.length ? b : a));
  const cols = [];
  for (const x of mainRun) {
    const last = cols[cols.length - 1];
    if (last && x - last.x < 0.35 * hs) { last.x = (last.x * last.n + x) / (last.n + 1); last.n++; }
    else cols.push({ x, n: 1 });
  }
  if (cols.length < 2) return null;

  return {
    score: mainRun.length + (upper.length && lower.length ? 2 : 0),
    hs, tilt, x0, yu, yl, d, slant,
    cols: cols.map((c) => c.x),
  };
}

// ---------- 5: grid digit + dekode segmen ----------

function fitGrid(cols, hs) {
  // Kolom paling kanan selalu kolom kanan digit terakhir (semua digit punya segmen b atau c).
  const xr = cols[cols.length - 1];
  // Setiap kolom dicocokkan ke kolom kanan/kiri digit ke-i (dihitung dari kanan).
  const assign = (x, p, w) => {
    const ir = Math.max(0, Math.round((xr - x) / p));
    const dr = Math.abs(x - (xr - ir * p));
    const il = Math.max(0, Math.round((xr - w - x) / p));
    const dl = Math.abs(x - (xr - w - il * p));
    return dr <= dl ? { i: ir, dist: dr } : { i: il, dist: dl };
  };
  let best = null;
  for (let p = 1.2 * hs; p <= 1.85 * hs; p += 0.02 * hs) {
    for (let w = 0.5 * hs; w <= 1.05 * hs; w += 0.02 * hs) {
      let cost = 0;
      for (const x of cols) cost += Math.min(assign(x, p, w).dist, 0.5 * hs) ** 2;
      cost += 0.2 * hs * hs * ((p / hs - 1.5) ** 2 + (w / hs - 0.77) ** 2);
      if (!best || cost < best.cost) best = { p, w, cost };
    }
  }
  const n = Math.max(...cols.map((x) => assign(x, best.p, best.w).i)) + 1;
  return { ...best, xr, n, rms: Math.sqrt(best.cost / cols.length) / hs };
}

function decodeRow(row, comps, P) {
  const { hs, tilt, x0, yu, yl, d, slant } = row;
  const ymid = (yu + yl) / 2;
  const grid = fitGrid(row.cols, hs);
  if (grid.rms > 0.22 || grid.n < 2 || grid.n > 6) return { ok: false, reason: 'unreadable' };

  // Koordinat kanonik (X sepanjang baris, Y tegak lurus) → piksel gambar.
  const toImg = (X, Y) => {
    const x = X + (slant * (ymid - Y)) / d;
    const y = Y + tilt * (x - x0);
    return [Math.round(x), Math.round(y)];
  };
  const { p, w, xr, n } = grid;
  const gAt = (X, Y) => {
    const [x, y] = toImg(X, Y);
    if (x < 0 || y < 0 || x >= P.W || y >= P.H) return null;
    return P.g[y * P.W + x];
  };

  // Cek kontras area angka (Otsu): area yang tidak punya dua kelas jelas
  // (gelap = segmen, terang = latar LCD) bukan layar angka.
  const hist = new Float64Array(256);
  const left = xr - (n - 1) * p - w - 0.3 * hs;
  for (let X = left; X <= xr + 0.3 * hs; X += 0.5)
    for (let Y = yu - d / 2 - 0.3 * hs; Y <= yl + d / 2 + 0.3 * hs; Y += 0.5) {
      const v = gAt(X, Y);
      if (v !== null) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
    }
  const otsu = otsuThreshold(hist);
  if (!otsu || otsu.separation < 0.45) return { ok: false, reason: 'unreadable' };

  const dark = (X, Y, rx, ry) => {
    let on = 0, cnt = 0;
    const steps = 6;
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps; j++) {
        const [x, y] = toImg(X - rx + (2 * rx * i) / steps, Y - ry + (2 * ry * j) / steps);
        cnt++;
        if (x >= 0 && y >= 0 && x < P.W && y < P.H) on += P.mask[y * P.W + x];
      }
    return on / cnt;
  };
  const digits = [];
  const fractions = [];
  let fuzzy = 0;
  for (let k = n - 1; k >= 0; k--) {
    const r = xr - k * p, l = r - w, c = (r + l) / 2;
    const vx = 0.16 * hs, vy = 0.28 * hs;
    const hx = Math.max(0.18 * w, 0.12 * hs), hy = 0.2 * hs;
    const f = [
      dark(c, yu - d / 2, hx, hy), // a
      dark(r, yu, vx, vy), // b
      dark(r, yl, vx, vy), // c
      dark(c, yl + d / 2, hx, hy), // d
      dark(l, yl, vx, vy), // e
      dark(l, yu, vx, vy), // f
      dark(c, ymid, hx, hy), // g
    ];
    const bits = f.map((v) => (v >= 0.3 ? '1' : '0')).join('');
    fractions.push(...f);
    let ch = PATTERNS[bits];
    if (!ch) {
      if (bits === '0000000') {
        // Digit kosong di depan (tidak menyala) diabaikan.
        if (!digits.length) continue;
        return { ok: false, reason: 'unreadable' };
      }
      // Cari pola terdekat (beda 1 segmen) — keyakinan diturunkan.
      let bestKey = null, bestDist = 9;
      for (const key of PATTERN_KEYS) {
        let dist = 0;
        for (let i = 0; i < 7; i++) if (key[i] !== bits[i]) dist++;
        if (dist < bestDist) { bestDist = dist; bestKey = key; }
      }
      if (bestDist > 1) return { ok: false, reason: 'unreadable' };
      ch = PATTERNS[bestKey];
      fuzzy++;
    }
    digits.push({ ch, r, l });
  }
  // Layar timbangan selalu menampilkan minimal 3 digit (mis. 0.840, 18.60).
  if (digits.length < 3) return { ok: false, reason: 'unreadable' };

  // ---------- 6: titik desimal ----------
  // Gumpalan kecil hampir persegi di dekat dasar, di celah antara dua digit.
  const toCanon = (x, y) => {
    const Y = y - tilt * (x - x0);
    return [x - (slant * (ymid - Y)) / d, Y];
  };
  let dotAfter = -1;
  let dotScore = 0;
  for (const c of comps) {
    if (c.w > 0.5 * hs || c.h > 0.5 * hs || c.area < 2) continue;
    if (c.w > 2.5 * c.h || c.h > 2.5 * c.w) continue;
    const [X, Y] = toCanon(c.cx, c.cy);
    if (Y < yl + 0.15 * hs || Y > yl + d / 2 + 0.4 * hs) continue;
    for (let i = 0; i < digits.length - 1; i++) {
      if (X > digits[i].r + 0.05 * hs && X < digits[i + 1].l - 0.05 * hs) {
        const score = Math.min(1, c.area / (0.04 * hs * hs));
        if (score > dotScore) { dotScore = score; dotAfter = i; }
      }
    }
  }
  const warnings = [];
  let decimals;
  if (dotScore >= 0.25) {
    decimals = digits.length - 1 - dotAfter;
  } else {
    decimals = digits.length >= 4 && digits[0].ch === '0' ? 3 : Math.min(2, digits.length - 1);
    warnings.push('decimal_guessed');
  }

  const raw = digits.map((x) => x.ch).join('');
  const text = decimals > 0 ? `${raw.slice(0, raw.length - decimals)}.${raw.slice(raw.length - decimals)}` : raw;
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false, reason: 'unreadable' };

  // Keyakinan: seberapa jauh tiap segmen dari ambang 0,3 + kecocokan grid.
  const margin = median(fractions.map((v) => Math.min(1, Math.abs(v - 0.3) / 0.3)));
  let confidence = margin * (1 - Math.min(1, grid.rms / 0.22) * 0.4);
  if (fuzzy) { confidence *= 0.6; warnings.push('segment_guessed'); }
  // Segmen yang nilainya dekat ambang = ragu (mis. silau atau buram).
  const unsure = fractions.filter((v) => v > 0.18 && v < 0.42).length;
  confidence *= 0.85 ** unsure;
  if (!(dotScore >= 0.25)) confidence *= 0.85;
  confidence *= Math.min(1, 0.5 + otsu.separation / 1.6);

  return {
    ok: true,
    value,
    text,
    digits: raw,
    decimals,
    confidence: Math.round(confidence * 100) / 100,
    warnings,
  };
}

/** Ambang Otsu + rasio pemisahan (0..1, makin tinggi makin kontras dua kelas). */
function otsuThreshold(hist) {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i]; }
  if (!total) return null;
  const mean = sum / total;
  let variance = 0;
  for (let i = 0; i < 256; i++) variance += hist[i] * (i - mean) ** 2;
  variance /= total;
  if (variance < 1) return null;
  let wB = 0, sumB = 0, best = 0, threshold = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = (wB / total) * (wF / total) * (mB - mF) ** 2;
    if (between > best) { best = between; threshold = t + 0.5; }
  }
  return { threshold, separation: best / variance };
}
