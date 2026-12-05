// A garden: every selected flower planted on a shared bed, sized to the
// screen so the whole composition fills the view. Geometry is merged into one
// point cloud (same shader, same growth, same drift) — the renderer only ever
// draws one scene.

import { makeGeo, put, finishGeo, rand, rnd, seedRng, ZERO } from './engine.js';
import { buildFlower } from './flowers.js';

// The garden is a field, so the point cost per flower drops as the bed grows.
// All plants share one draw call, so the real ceiling is total points: a full
// frame is ~50 plants (~0.8–1M points, ~35–45 MB of vertex data, a smooth
// 60 fps even on integrated graphics) and a bed repeated from one heavy pick
// is capped at MAX_POINTS (~1.5M, ~65 MB). At full detail a single flower is
// ~136k points, so 100 detailed flowers would be 13.6M points (~600 MB) —
// that is what would crash a browser.
const BUDGET = 750000;
const FLOOR_Q = 0.055;     // ~17k points/flower, still a readable bloom
const MAX_CELLS = 54;
const MAX_POINTS = 1500000;   // the ceiling a bed repeated from heavy picks may reach

// One flower at the floor detail is the cheapest a repeat can get, so all the
// distinct picks at that detail estimate what a whole bed of repeats weighs
// before the bed is built.
function floorCost(recipes) {
  let sum = 0;
  const seen = new Set();
  for (const r of recipes) {
    if (seen.has(r)) continue;
    seen.add(r);
    sum += buildFlower(r, FLOOR_Q).PTS.n;
  }
  return sum;
}

// Build the field while steering the detail per plant: points scale with q, so
// after each flower the remaining ones are aimed at what is left of BUDGET.
// That lands the whole bed on budget without probing or rebuilding anything.
function buildParts(picks) {
  const parts = [];
  let spent = 0, q = 0.12;
  for (let i = 0; i < picks.length; i++) {
    const geo = buildFlower(picks[i], q);
    spent += geo.PTS.n;
    parts.push({ geo, b: boxOf(geo) });
    const remaining = picks.length - i - 1;
    if (remaining > 0) {
      const target = Math.max(12000, (BUDGET - spent) / remaining);
      const ratio = target / geo.PTS.n;
      q = Math.max(FLOOR_Q, Math.min(0.5, q * Math.pow(Math.max(0.2, Math.min(5, ratio)), 0.85)));
    }
  }
  return parts;
}

function boxOf(geo) {
  const d = geo.PTS.data, n = geo.PTS.n * 11;
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  let minz = Infinity, maxz = -Infinity;
  for (let i = 0; i < n; i += 11) {
    const x = d[i], y = d[i + 1], z = d[i + 2];
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
    if (z < minz) minz = z; if (z > maxz) maxz = z;
  }
  if (!isFinite(minx)) return { w: 1, h: 1, minx: 0, maxx: 1, miny: 0, maxy: 1, minz: 0, maxz: 1 };
  return { w: Math.max(0.05, maxx - minx), h: Math.max(0.1, maxy - miny), minx, maxx, miny, maxy, minz, maxz };
}

// copy one flower's buffers into the garden with a translate / yaw / scale
function plantMesh(dst, src, s, yaw, tx, ty, tz, fade) {
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  const copy = (out, buf, hair) => {
    const d = buf.data, n = buf.n;
    for (let k = 0; k < n; k++) {
      const i = k * 11;
      const x = d[i], y = d[i + 1], z = d[i + 2];
      const px = tx + s * (ca * x + sa * z);
      const py = ty + s * y;
      const pz = tz + s * (-sa * x + ca * z);
      let v = ZERO;
      if (hair) {
        const vx = d[i + 6], vy = d[i + 7], vz = d[i + 8];
        v = [s * (ca * vx + sa * vz), s * vy, s * (-sa * vx + ca * vz)];
      }
      put(out, [px, py, pz], [d[i + 3] * fade, d[i + 4] * fade, d[i + 5] * fade], v, d[i + 9], d[i + 10]);
    }
  };
  copy(dst.PTS, src.PTS, false);
  copy(dst.HAIR, src.HAIR, true);
  copy(dst.CONN, src.CONN, false);
}

export function buildGarden(recipes, aspect = 1.6, opts = {}) {
  const n = Math.max(1, recipes.length);
  const A = Math.max(0.6, Math.min(3.2, aspect || 1.6));

  const FH = 2.05;                       // a plant's height in world units
  const PLANT_W = 1.25;                  // nominal plant width, world units
  const DEPTH = 0.22;                    // z distance between depth rows
  const CAM = 9;                         // garden camera distance (soft depth)
  const FIT = 1.06;                      // the bed runs this far past the frame

  // A field, not a bouquet: rows run front to back and the columns come from
  // the frame's width, not from how many flowers were picked (the picks repeat,
  // shuffled, until every cell is planted). Each row behind the front sits
  // higher, and the lift is solved so the bed's *projected* rectangle has the
  // same shape as the frame — that is what makes the fit below fill the screen
  // edge to edge instead of leaving dark bands above and beside the plants.
  // The rows also have to be as wide as each other *on screen*: the camera
  // divides by w, so the back rows are laid out wider in world space by that
  // same factor (and the staggered ones by one more cell). Otherwise the back
  // rows project into a narrowing cone and leave two empty wedges at the top.
  const rows = A < 0.95 ? 8 : A < 1.35 ? 7 : 6;
  const maxCols = Math.max(3, Math.floor(MAX_CELLS / rows));
  let cols = Math.max(3, Math.min(maxCols, Math.round(A * 4.6)));
  let rowsUsed = rows;
  // repeating one heavy flower in every cell can be hundreds of MB of points:
  // the cheapest build of each pick estimates a repeat, and the bed plants
  // fewer cells when that would cross the ceiling (plants just get bigger)
  const cycle = floorCost(recipes);
  if (cycle > 0) {
    const maxRepeats = Math.max(1, Math.floor(MAX_POINTS / cycle));
    const maxCells = maxRepeats * n;
    if (maxCells < rowsUsed * cols) {
      const shape = Math.max(3, Math.min(cols, Math.round(Math.sqrt(maxCells * A))));
      cols = shape;
      rowsUsed = Math.max(2, Math.min(rowsUsed, Math.floor(maxCells / cols)));
    }
  }
  const cells = rowsUsed * cols;
  const picks = Array.from({ length: cells }, (_, i) => recipes[i % n]);
  seedRng(20261204 + n * 97);
  // shuffle so repeated picks never line up in visible bands
  for (let i = picks.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = picks[i]; picks[i] = picks[j]; picks[j] = t;
  }
  const parts = buildParts(picks);

  seedRng(20261204 + n * 97);
  const g = makeGeo();

  const refH = parts.slice().map(p => p.b.h).sort((a, b) => a - b)[Math.floor(parts.length / 2)];
  const refW = parts.slice().map(p => p.b.w).sort((a, b) => a - b)[Math.floor(parts.length / 2)];
  const baseScale = FH / refH;
  const spacing = refW * baseScale * 0.92;
  const W = spacing * cols;

  const cz = -(rowsUsed - 1) * DEPTH / 2;
  const wAt = row => CAM - (-row * DEPTH - cz);
  const wFront = wAt(0);

  // place the cells: row 0 is the front row (z = 0), the last row is furthest.
  // The rows must be as wide as each other *on screen*: the camera divides by
  // w, so each back row is widened in world space by that same factor, and a
  // staggered row by one more cell. Otherwise the back rows project into a
  // narrowing cone and leave two empty wedges above the front rows.
  const slots = [];
  let halfW = W / 2;
  for (let k = 0; k < rowsUsed; k++) {
    const row = rowsUsed - 1 - k;
    const wide = wAt(row) / wFront;
    const stagger = row % 2 ? 0.5 : 0;
    const cellw = spacing * wide;
    const width = cellw * (cols + stagger * 2);
    if (width / 2 > halfW) halfW = width / 2;
    for (let j = 0; j < cols && slots.length < cells; j++) {
      const p = parts[slots.length];
      if (!p) break;
      // back rows a touch smaller, so the field recedes as well as rises
      const s = baseScale * (1 - 0.06 * (rowsUsed === 1 ? 0 : row / (rowsUsed - 1))) * rnd(0.95, 1.05);
      slots.push({
        part: p, s, row,
        yaw: rnd(-1.15, 1.15),
        x: -width / 2 + cellw * (j + 0.5 + stagger) + rnd(-0.05, 0.05) * cellw,
        z: -row * DEPTH + rnd(-0.05, 0.05),
        fade: rowsUsed === 1 ? 1 : 0.68 + 0.32 * (1 - row / (rowsUsed - 1)),
      });
    }
  }

  // The bed has to fill the frame, and the camera divides by w = CAM - z, so a
  // world-space box is the wrong target: far rows are squeezed. Project the
  // layout for a candidate row lift and report the half extents it would cover.
  const scan = lift => {
    let px = 0, ymin = Infinity, ymax = -Infinity, wmin = CAM, wmax = CAM;
    for (const it of slots) {
      const { part, s, x, z, row, yaw } = it;
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      const d = part.geo.PTS.data, pn = part.geo.PTS.n;
      const ty = lift * row - part.b.miny * s;
      for (let key = 0; key < pn; key++) {
        const i = key * 11;
        const lx = d[i], ly = d[i + 1], lz = d[i + 2];
        const wx = x + s * (ca * lx + sa * lz);
        const wy = ty + s * ly;
        const wz = z + s * (-sa * lx + ca * lz);
        const w = Math.max(0.6, CAM - (wz - cz));
        const ax = Math.abs(wx) / w;
        if (ax > px) px = ax;
        if (wy < ymin) { ymin = wy; wmin = w; }
        if (wy > ymax) { ymax = wy; wmax = w; }
      }
    }
    // centre the projection vertically, then take the half height it spans
    const cy = (wmin * ymax + wmax * ymin) / (wmin + wmax);
    const py = Math.max((ymax - cy) / wmax, (cy - ymin) / wmin);
    return { px, py, cy };
  };

  // solve the lift that makes the projected bed as wide as the frame is
  let lift = 0.45;
  {
    const a = scan(lift);
    const target = a.px / A;
    if (a.py > 1e-4) {
      const l1 = Math.max(0.05, Math.min(2.4, (lift * target) / a.py));
      if (Math.abs(l1 - lift) > 1e-3) {
        const b = scan(l1);
        if (Math.abs(b.py - a.py) > 1e-5) {
          const l2 = lift + ((target - a.py) * (l1 - lift)) / (b.py - a.py);
          if (l2 > 0.03 && l2 < 3) lift = l2;
        }
      }
    }
    lift = Math.max(0.05, Math.min(2.6, lift));
  }

  // A signboard sits over the middle of the bed: its half extents arrive in
  // screen units, so convert them into the same normalised space the fit uses
  // and leave those cells unplanted. The board then stands in a clearing with
  // the flowers around it instead of on top of a wall of hidden points.
  let placed = slots;
  const clear = opts && opts.clear;
  if (clear && clear.x > 0 && clear.y > 0) {
    const fin = scan(lift);
    const uF = Math.min((FIT * A) / (fin.px * 1.02), FIT / (fin.py * 1.02));
    const hx = clear.x / uF, hy = clear.y / uF;
    placed = slots.filter(it => {
      const w = Math.max(0.6, CAM - (it.z - cz));
      const ny = (lift * it.row + (it.s * it.part.b.h) / 2 - fin.cy) / w;
      const nx = it.x / (A * w);
      return Math.abs(nx) > hx || Math.abs(ny) > hy;
    });
  }

  for (const it of placed) {
    const { part, s, x, z, row, yaw, fade } = it;
    plantMesh(g, part.geo, s, yaw, x, lift * row - part.b.miny * s, z, fade);
  }

  // centre the projection on the plants themselves, then measure the half
  // extents the renderer's fit has to fill
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let wAtMinX = CAM, wAtMaxX = CAM, wAtMinY = CAM, wAtMaxY = CAM;
  let minZ = Infinity, maxZ = -Infinity, wyMin = Infinity, wyMax = -Infinity;
  {
    const d = g.PTS.data, pn = g.PTS.n * 11;
    for (let i = 0; i < pn; i += 11) {
      const x = d[i], y = d[i + 1], z = d[i + 2];
      const w = Math.max(0.6, CAM - (z - cz));
      const sx = x / w, sy = y / w;
      if (sx < minX) { minX = sx; wAtMinX = w; }
      if (sx > maxX) { maxX = sx; wAtMaxX = w; }
      if (sy < minY) { minY = sy; wAtMinY = w; }
      if (sy > maxY) { maxY = sy; wAtMaxY = w; }
      if (y < wyMin) wyMin = y; if (y > wyMax) wyMax = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  // centre on the projection, not on the world box: a point nearer the camera
  // projects further out than one of the same world x behind it
  const cx = (wAtMinX * wAtMaxX * (minX + maxX)) / (wAtMinX + wAtMaxX);
  const cy = (wAtMinY * wAtMaxY * (minY + maxY)) / (wAtMinY + wAtMaxY);
  let px = 0, py = 0, maxr = 0;
  {
    const d = g.PTS.data, pn = g.PTS.n * 11;
    for (let i = 0; i < pn; i += 11) {
      const w = Math.max(0.6, CAM - (d[i + 2] - cz));
      const ax = Math.abs(d[i] - cx) / w, ay = Math.abs(d[i + 1] - cy) / w;
      if (ax > px) px = ax;
      if (ay > py) py = ay;
      const r = Math.hypot(d[i] - cx, d[i + 2] - cz);
      if (r > maxr) maxr = r;
    }
  }

  // Lifting the rows fills a wide frame; a squarish one full of tall plants can
  // want the opposite. When the bed still comes out narrower than the frame,
  // spread it sideways: a few percent of horizontal stretch on the flowers buys
  // an edge-to-edge frame instead of two dark bands.
  if (py > 1e-4 && px / py < A) {
    const k = (A * py) / px;
    for (const buf of [g.PTS, g.HAIR, g.CONN]) {
      const d = buf.data, n = buf.n * 11;
      for (let i = 0; i < n; i += 11) d[i] = cx + (d[i] - cx) * k;
    }
    px = A * py;
    maxr *= k;
    halfW *= k;
  }

  // the dark bed: a low layer that climbs with the rows so nothing floats; it
  // runs past the frame on every side, so no edge is ever visible
  const slope = lift / DEPTH;
  const zBack = -(rowsUsed - 1) * DEPTH - 0.45, zFront = 0.95;
  const groundN = Math.min(26000, 6000 + cells * 700);
  for (let i = 0; i < groundN; i++) {
    const z = rnd(zBack, zFront);
    const y = Math.max(0, -z * slope) + rnd(-0.03, 0.04);
    const x = rnd(-halfW - 0.75, halfW + 0.75);
    const near = (z - zBack) / (zFront - zBack);
    const ton = (0.02 + 0.05 * near) * rnd(0.6, 1.2);
    put(g.PTS, [x, y, z], [ton * 0.7, ton, ton * 0.6], ZERO, rand(), 0);
  }

  finishGeo(g, { strokes: 0 });

  // finishGeo centres on every point, the dark bed included — frame the view
  // on the flowers instead
  g.center = [cx, cy, cz];
  g.cam = CAM;
  g.baseY = wyMin;                       // the growth sweep starts at the soil
  g.spanY = Math.max(0.2, wyMax - wyMin);
  g.halfY = g.spanY / 2;
  g.halfXZ = Math.max(0.2, maxr);
  g.fitXZ = Math.max(0.25, CAM * px);
  g.fitY = Math.max(0.25, CAM * py);
  g.fitZ = Math.max(0.25, (maxZ - minZ) / 2);
  g.fit = FIT;   // full bleed: the outermost blooms run past the frame
  g.pull = 0.985;
  g.plants = placed.length;
  g.ground = groundN;
  return g;
}
