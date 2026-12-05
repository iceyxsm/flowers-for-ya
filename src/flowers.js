// ---------------------------------------------------------------
// Flower species: geometry recipes for the point-cloud engine.
// ---------------------------------------------------------------
import {
  TAU, clamp, smooth, mix, norm, cross, dot, sub, add, scl, ZERO,
  seedRng, rand, rnd, makeGeo, frame, petalSurface, samplePetal,
  put, addStem, addStalk, addLeaf, addStamens, addDisc, addFunnel, addSpadix,
  addBud, finishGeo, LIGHT,
} from './engine.js';

const PAL_DEFAULT = {
  base: '#c21d45', mid: '#e86a8a', edge: '#f8d9e2', deep: '#6a0a1e',
  throat: '#e6d37a', back: '#a41a3a', backMid: '#c85572', backEdge: '#e9b9c6',
  spot: '#4a0110', beard: '#e8c64a', grad: '#f7c6d2',
  stamen: '#e8d06a', pollen: '#d9862a', pistil: '#dfe6a0', stigma: '#c8c46a',
  disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#7a4a12', disc3: '#a8741e',
  leaf0: '#0f2a0a', leaf1: '#3a5c1c', stem: '#1e3a10',
  bud0: '#26400f', bud1: '#5c7a2c', bud2: '#e8b0c0',
  hair0: '#f0c6d4', hair1: '#fff1f4',
  spadix: '#e8c95a', spadix2: '#fff0a8',
};

const LEAF = { leaf0: '#0e260b', leaf1: '#3a5a1c', stem: '#1e3a10' };

function toRgb(x) {
  if (Array.isArray(x)) return x;
  const h = (x + '').replace('#', '');
  const n = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16) / 255, parseInt(n.slice(2, 4), 16) / 255, parseInt(n.slice(4, 6), 16) / 255];
}

export function makePalette(p) {
  const o = {};
  for (const k in PAL_DEFAULT) o[k] = toRgb(p[k] ?? PAL_DEFAULT[k]);
  for (const k in p) o[k] = toRgb(p[k]);
  return o;
}

const SHAPES = {
  recurved: () => [rnd(0.68, 0.92), rnd(0.9, 1.25), rnd(1.15, 2.1)],
  open: () => [rnd(0.5, 0.7), rnd(0.55, 0.85), rnd(0.6, 1.1)],
  cup: () => [rnd(0.12, 0.26), rnd(0.2, 0.4), rnd(0.25, 0.55)],
  upright: () => [rnd(0.06, 0.2), rnd(0.12, 0.26), rnd(0.05, 0.18)],
  flat: () => [rnd(1.25, 1.45), rnd(0.12, 0.3), rnd(0.1, 0.35)],
  droop: () => [rnd(0.25, 0.5), rnd(0.85, 1.2), rnd(0.5, 1.1)],
  bowl: () => [rnd(0.32, 0.5), rnd(0.35, 0.6), rnd(0.35, 0.7)],
};

function petalOpts(L, az, h, layer = 0) {
  const sh = SHAPES[h.shape || 'recurved']();
  const up = Math.pow(h.upright ?? 1, layer);
  return {
    L: L * rnd(0.94, 1.05),
    W: L * (h.width ?? (layer ? 0.2 : 0.16)) * rnd(0.92, 1.08),
    az,
    phi0: (h.phi0 ?? sh[0]) * up,
    a1: h.a1 ?? sh[1],
    a2: h.a2 ?? sh[2],
    tw: (h.twist ?? 1) * rnd(-1, 1),
    bend: (h.bend ?? 0.35) * rnd(-1, 1),
    k: (h.k ?? 0.3) * rnd(0.88, 1.12),
    ruf: (h.ruf ?? 0.22) * rnd(0.7, 1.3),
    fr: rnd(16, 26),
    ph: rnd(0, TAU),
    wA: h.wA, wB: h.wB, groove: h.groove,
  };
}

function makeSpots(n) {
  const a = [];
  for (let i = 0; i < n; i++) a.push([0.07 + 0.62 * Math.pow(rand(), 1.25), rnd(-0.8, 0.8), rnd(0.03, 0.06)]);
  return a;
}

function petalStyle(pal, h, n, nHair, mode = 'petal') {
  return {
    pal, mode, n, nHair,
    uPow: h.uPow ?? 0.85,
    rim: h.rim ?? 0.8,
    tip: h.tip ?? 0.5,
    vein: h.vein ?? 0,
    throat: h.throat ?? 0,
    grad: h.grad ?? 0,
    beard: h.beard ?? 0,
    spots: null,
    hairLen: h.hairLen ?? 0.05,
    hairBase: h.hairBase ? toRgb(h.hairBase) : pal.hair0,
    hairTip: h.hairTip ? toRgb(h.hairTip) : pal.hair1,
    sparkle: h.sparkle ?? 0.04,
  };
}

// ---------------------------------------------------------------- head

function buildHead(g, center, axis, h, pal, q, extra = {}) {
  const fr = frame(center, axis);
  const L = h.L ?? 1;
  const layers = h.layers ?? 1;
  const petals = h.petals ?? 6;
  const per = Math.max(1, petals * layers);
  const totalPts = Math.max(400, Math.round((h.points ?? 52000) * q * (extra.pts ?? 1)));
  const totalHair = Math.max(0, Math.round((h.hairs ?? 2600) * q * (extra.hairs ?? 1)));
  const baseAz = h.az0 ?? rnd(0, TAU);
  const spin = h.spiral ?? TAU / petals / 2;
  const palToUse = h.pal || pal;
  for (let layer = 0; layer < layers; layer++) {
    const tierL = L * Math.pow(h.innerScale ?? 0.84, layer);
    const nP = Math.max(120, Math.round(totalPts / per));
    const nH = Math.max(0, Math.round(totalHair / per));
    for (let i = 0; i < petals; i++) {
      const az = baseAz + i * TAU / petals + layer * spin + rnd(-0.07, 0.07);
      const o = petalOpts(tierL, az, h, layer);
      const S = petalSurface(o);
      const st = petalStyle(palToUse, h, nP, nH, 'petal');
      if (h.spots) st.spots = makeSpots(h.spots);
      if (layer > 0 && h.innerDark) {
        st.pal = { ...palToUse };
        st.pal.base = mix(palToUse.base, palToUse.deep, h.innerDark);
        st.pal.mid = mix(palToUse.mid, palToUse.deep, h.innerDark * 0.7);
      }
      samplePetal(g, fr, S, o, st);
    }
  }
  if (h.sepals) {
    for (let i = 0; i < h.sepals; i++) {
      const az = i * TAU / h.sepals + rnd(-0.2, 0.2);
      const o = petalOpts(L * 0.55, az, { shape: 'recurved', width: 0.1, k: 0.3, twist: 0.3, bend: 0.1 }, 0);
      const S = petalSurface(o);
      const st = petalStyle(pal, { ...h, mode: 'leaf' }, Math.round(1300 * q), 0, 'leaf');
      st.mode = 'leaf';
      samplePetal(g, fr, S, o, st);
    }
  }
  if (h.center) addCenter(g, fr, L, h.center, pal, q);
  if (h.corona) {
    const co = h.corona;
    const cp = co.pal ? makePalette({ ...pal, ...co.pal }) : pal;
    addFunnel(g, fr, (co.len ?? 0.4) * L, cp, {
      n: Math.round((co.n ?? 9000) * q), rBase: co.rBase ?? 0.06, rRim: co.rRim ?? 0.24,
      flare: co.flare ?? 1.4, lobes: co.lobes ?? 12, lobeAmp: co.lobeAmp ?? 0.03,
      span: TAU, rimHairs: Math.round((co.rimHairs ?? 200) * q), inner: true,
    });
  }
  if (h.stamens) {
    const sm = h.stamens;
    addStamens(g, fr, L, pal, {
      ...sm,
      count: sm.count ?? 6,
      n: Math.round((sm.n ?? 240) * q),
      antherN: Math.round((sm.antherN ?? 220) * q),
      stigmaN: Math.round((sm.stigmaN ?? 100) * q),
    });
  }
}

function addCenter(g, fr, L, c, pal, q) {
  const n = Math.round((c.n ?? 12000) * q);
  if (c.kind === 'disc' || c.kind === 'cone') {
    addDisc(g, fr, (c.r ?? 0.18) * L, pal, {
      n, h: (c.h ?? 0.05) * L, dome: c.dome ?? 0.85, pattern: c.kind === 'cone' ? 'cone' : (c.pattern || 'disc'),
      c0: c.c0, c1: c.c1, c2: c.c2, spikes: c.spikes,
    });
  } else if (c.kind === 'funnel') {
    addFunnel(g, fr, (c.len ?? 0.4) * L, pal, {
      n, rBase: c.rBase ?? 0.02, rRim: c.rRim ?? 0.22, flare: c.flare ?? 1.6,
      lobes: c.lobes ?? 18, lobeAmp: c.lobeAmp ?? 0.02, rimHairs: Math.round((c.rimHairs ?? 0) * q),
    });
  } else if (c.kind === 'column') {
    addSpadix(g, fr, (c.len ?? 0.5) * L, c.rad ?? 0.05, pal, { n: Math.round((c.n ?? 5000) * q) });
  }
}

// ---------------------------------------------------------------- plants

function stemTo(g, att, root, pal, rad) {
  const ctrl = [(att[0] + root[0]) / 2 + rnd(-0.14, 0.14), (att[1] + root[1]) / 2 + rnd(-0.04, 0.04), (att[2] + root[2]) / 2 + rnd(-0.1, 0.1)];
  addStem(g, att, ctrl, root, rad, pal.stem);
}

function addLeaves(g, root, P, pal, q, n, hMin = 0.08, hMax = 0.62, L0 = 0.8, H = 2.5) {
  for (let i = 0; i < n; i++) {
    const ang = rnd(0, TAU);
    const hf = rnd(hMin, hMax);
    const origin = [Math.cos(ang) * 0.14 + rnd(-0.06, 0.06), root[1] + H * hf, Math.sin(ang) * 0.1 + rnd(-0.05, 0.05)];
    const L = L0 * rnd(0.75, 1.25);
    addLeaf(g, origin, norm([Math.cos(ang) * 0.85, 1, Math.sin(ang) * 0.5]), rnd(0, TAU), L, P.leafW ?? 0.14, pal, {
      n: Math.round((P.leafPoints ?? 4600) * q),
    });
  }
}

function buildFanPlant(g, R, pal, q) {
  const P = R.plant || {};
  const H = 2.5 * (P.height ?? 1);
  const root = [0, -1.25, 0];
  const stems = P.stems ?? 3;
  const spread = P.spread ?? 0.85;
  const baseAng = rnd(0, TAU);
  const headSpec = R.head || {};
  const headL = headSpec.L ?? 1;
  const face = P.face ?? 0;
  const camAxis = norm([0.08, P.faceUp ?? 0.3, 1]);
  const heads = [];
  for (let i = 0; i < stems; i++) {
    const ang = baseAng + (stems === 1 ? rnd(-0.25, 0.25) : i * TAU / stems + rnd(-0.3, 0.3));
    const rr = stems === 1 ? rnd(0.02, 0.08) : spread * (0.22 + 0.78 * rand());
    const hy = -1.25 + H * (0.7 + rnd(0, 0.24));
    const tilt = P.tilt ?? 0.55;
    let axis = norm([Math.cos(ang) * tilt + rnd(-0.12, 0.12), 1, Math.sin(ang) * tilt * 0.7 + rnd(-0.12, 0.12)]);
    if (face) axis = norm(mix(axis, camAxis, face));
    heads.push({
      center: [Math.cos(ang) * rr, hy, Math.sin(ang) * rr * 0.7],
      axis, L: headL * rnd(0.94, 1.06), wilt: false,
    });
  }
  if (P.wilt === true) {
    const ang = baseAng + rnd(0, TAU);
    const rr = spread * rnd(0.35, 0.85);
    heads.push({
      center: [Math.cos(ang) * rr * 1.1, -1.25 + H * rnd(0.2, 0.36), Math.sin(ang) * rr * 0.8],
      axis: norm([Math.cos(ang) * 0.85, -0.32, Math.sin(ang) * 0.55]), L: headL * 0.74, wilt: true,
    });
  }
  let bud = null;
  if (P.buds) {
    const ang = baseAng + rnd(0, TAU);
    // buds sit below the open flowers: at head height a green bud overlaps the
    // bloom from the camera and looks like a piece floating inside the petals
    bud = {
      center: [Math.cos(ang) * spread * 0.85, -1.25 + H * rnd(0.48, 0.64), Math.sin(ang) * spread * 0.6],
      axis: norm([Math.cos(ang) * 0.6, 0.85, Math.sin(ang) * 0.4]), L: headL * 0.6,
    };
  }
  for (const hd of heads) {
    // meet the flower exactly where its petals attach, otherwise the stem stops
    // short of the head and the bloom appears to hover over it
    stemTo(g, hd.center, root, pal, P.stemRad ?? 0.03);
  }
  if (bud) {
    stemTo(g, bud.center, root, pal, P.stemRad ?? 0.03);
    addBud(g, bud.center, bud.axis, bud.L, pal, { n: Math.round(7000 * q), lobes: 3 });
  }
  addLeaves(g, root, P, pal, q, P.leaves ?? 4, 0.1, 0.6, P.leafL ?? 0.8, H);
  for (const hd of heads) {
    let spec = { ...headSpec, L: hd.L };
    let hp = pal;
    if (hd.wilt) {
      spec = {
        ...spec, shape: 'open', width: (headSpec.width ?? 0.16) * 1.12,
        phi0: 0.5, a1: 0.55, a2: 0.5, k: 0.55, twist: 0.3, bend: 0.2, ruf: 0.3,
        rim: 0.95, tip: 0.8, throat: 0.4, stamens: null, center: headSpec.center ? null : undefined,
      };
      hp = makePalette({
        ...R.palette,
        base: R.wiltBase || '#c4a674', mid: R.wiltMid || '#d8bd8c', edge: R.wiltEdge || '#f0e4c4',
        deep: R.wiltDeep || '#8a7048', throat: '#b89a64',
        back: R.wiltBack || '#b09260', backMid: '#cbb082', backEdge: '#e8d8b2',
        stamen: '#c8b060', pollen: '#a87830',
      });
      spec.points = Math.round((headSpec.points ?? 52000) * 0.62);
      spec.hairs = Math.round((headSpec.hairs ?? 2600) * 0.5);
    }
    buildHead(g, hd.center, hd.axis, spec, hp, q);
  }
}

function buildSpikePlant(g, R, pal, q) {
  const P = R.plant || {};
  const S = R.spike || {};
  const root = [0, -1.25, 0];
  const H = 2.5 * (P.height ?? 1);
  const top = [rnd(-0.12, 0.12) + (P.lean ?? 0.1), -1.25 + H, rnd(-0.08, 0.08)];
  const ctrl = [-top[0] * 1.5, -1.25 + H * 0.55, rnd(-0.18, 0.18)];
  addStem(g, top, ctrl, root, P.stemRad ?? 0.034, pal.stem);
  const bez = t => {
    const m = 1 - t;
    return [
      m * m * root[0] + 2 * m * t * ctrl[0] + t * t * top[0],
      m * m * root[1] + 2 * m * t * ctrl[1] + t * t * top[1],
      m * m * root[2] + 2 * m * t * ctrl[2] + t * t * top[2],
    ];
  };
  const count = S.count ?? 12;
  const from = S.from ?? 0.42, to = S.to ?? 0.96;
  const kind = S.kind || 'bell';
  const size0 = S.size ?? 0.24;
  const fl = R.floret || {};
  for (let i = 0; i < count; i++) {
    const ft = count === 1 ? 0.8 : i / (count - 1);
    const t = from + (to - from) * ft;
    const p = bez(t);
    const ang = (S.oneSided ? S.sideAz ?? rnd(-0.4, 0.4) : i * TAU / count + rnd(-0.4, 0.4));
    const size = size0 * (1 - (S.taper ?? 0.5) * ft);
    const attach = [p[0] + Math.cos(ang) * size * 0.2, p[1], p[2] + Math.sin(ang) * size * 0.2];
    if (kind === 'bell') {
      const axis = norm([Math.cos(ang) * 0.5, -1, Math.sin(ang) * 0.4]);
      const center = [attach[0] + axis[0] * size * 0.02, attach[1] + axis[1] * size * 0.02, attach[2] + axis[2] * size * 0.02];
      addStalk(g, p, center, 0.005, pal.stem, 60);
      const bfr = frame(center, axis);
      addFunnel(g, bfr, size * 1.15, pal, {
        n: Math.round((fl.points ?? 2400) * q), rBase: 0.16, rRim: 0.62, flare: 1.2,
        lobes: 5, lobeAmp: 0.07, span: TAU, rotate: rnd(0, TAU), phase: rnd(0, TAU),
        rimHairs: Math.round((fl.hairs ?? 240) * q * 0.5), lengthScale: 1,
      });
      addStamens(g, bfr, size, pal, { count: 4, len: 0.4, spread: 0.08, anther: 0.02, n: Math.round(50 * q), antherN: Math.round(40 * q) });
      continue;
    }
    let center, axis, spec;
    if (kind === 'star') {
      axis = norm([Math.cos(ang) * 0.8, 0.5, Math.sin(ang) * 0.7]);
      center = [attach[0] + axis[0] * size * 0.2, attach[1] + axis[1] * size * 0.2, attach[2] + axis[2] * size * 0.2];
      spec = { ...fl, petals: fl.petals ?? 5, shape: 'flat', width: fl.width ?? 0.24, k: 0.12, twist: 0.3, bend: 0.1 };
    } else if (kind === 'lipped') {
      axis = norm([Math.cos(ang) * 0.7, 0.15, Math.sin(ang) * 0.7]);
      center = attach.map((v, k) => v + axis[k] * size * 0.18);
      spec = { ...fl, petals: 4, shape: 'open', width: 0.3, k: 0.3, twist: 0.3, bend: 0.15 };
    } else if (kind === 'pea') {
      axis = norm([Math.cos(ang) * 0.8, 0.3, Math.sin(ang) * 0.6]);
      center = attach.map((v, k) => v + axis[k] * size * 0.15);
      spec = { ...fl, petals: 5, shape: 'upright', width: 0.26, k: 0.35, twist: 0.7, bend: 0.15, phi0: 0.35, a1: 0.45, a2: 0.2 };
    } else {
      axis = norm([Math.cos(ang) * 0.8, 0.2, Math.sin(ang) * 0.8]);
      center = attach.map((v, k) => v + axis[k] * size * 0.12);
      spec = { ...fl, petals: fl.petals ?? 5, shape: 'flat', width: 0.22 };
    }
    addStalk(g, p, center, 0.006, pal.stem, 80);
    buildHead(g, center, axis, { ...spec, L: size }, pal, q);
  }
  const bp = bez(1);
  addBud(g, [bp[0], bp[1], bp[2]], [0, 1, 0], (S.size ?? 0.24) * 0.95, pal, { n: Math.round(2200 * q), lobes: 3 });
  addLeaves(g, root, P, pal, q, P.leaves ?? 4, 0.06, 0.55, P.leafL ?? 0.8, H);
}

function buildUmbelPlant(g, R, pal, q) {
  const P = R.plant || {};
  const U = R.umbel || {};
  const root = [0, -1.25, 0];
  const topY = -1.25 + 2.5 * (P.height ?? 1);
  const top = [rnd(-0.05, 0.05), topY, rnd(-0.05, 0.05)];
  const count = U.count ?? 60;
  const rad = U.r ?? 0.42;
  const spot = U.spot ?? 0.2;
  const shape = U.shape || 'dome';
  // the stem stops at the underside of the umbel and every floret hangs off a
  // pedicel from that hub; a stem tip poking into a ball head shows through
  // the florets and makes the bloom look skewered
  const hubY = shape === 'sphere' || shape === 'orb' ? topY - rad * 0.82 : topY;
  const hub = [top[0], hubY, top[2]];
  addStem(g, hub, [rnd(-0.1, 0.1), (hubY + root[1]) * 0.5, rnd(-0.1, 0.1)], root, P.stemRad ?? 0.034, pal.stem);
  const fl = R.floret || {};
  for (let i = 0; i < count; i++) {
    let px, py, pz, nx, ny, nz;
    if (shape === 'sphere') {
      const u = rnd(-1, 1), th = rnd(0, TAU), r = Math.sqrt(1 - u * u);
      px = Math.cos(th) * r * rad; py = top[1] + u * rad + rad * 0.2; pz = Math.sin(th) * r * rad;
      nx = Math.cos(th) * r; ny = u; nz = Math.sin(th) * r;
    } else if (shape === 'cone') {
      const t = Math.pow(rand(), 0.7);
      const r = rad * (1 - t * 0.9);
      const th = rnd(0, TAU);
      px = Math.cos(th) * r; py = top[1] + t * rad * 2.2; pz = Math.sin(th) * r;
      nx = Math.cos(th) * 0.9; ny = 0.5; nz = Math.sin(th) * 0.9;
    } else if (shape === 'flat') {
      const th = rnd(0, TAU), r = rad * Math.sqrt(rand());
      px = Math.cos(th) * r; py = top[1] + rad * 0.15 + rnd(-0.03, 0.03); pz = Math.sin(th) * r;
      nx = 0.1; ny = 1; nz = 0.1;
    } else if (shape === 'orb') {
      const th = rnd(0, TAU), ph = rnd(-1.2, 1.2), r = rad * rnd(0.85, 1.05);
      px = Math.cos(th) * Math.cos(ph) * r; py = top[1] + Math.sin(ph) * r; pz = Math.sin(th) * Math.cos(ph) * r;
      nx = Math.cos(th) * Math.cos(ph); ny = Math.sin(ph); nz = Math.sin(th) * Math.cos(ph);
    } else { // dome
      const th = rnd(0, TAU), rr = rad * Math.sqrt(rand()), h = Math.sqrt(Math.max(0, 1 - (rr / rad) * (rr / rad)));
      px = Math.cos(th) * rr; py = top[1] + rad * 0.12 + h * rad * 0.55; pz = Math.sin(th) * rr;
      nx = Math.cos(th) * rr / rad; ny = 0.8; nz = Math.sin(th) * rr / rad;
    }
    const center = [px, py, pz];
    addStalk(g, center, hub, 0.004, pal.stem, 70);
    const sz = (U.size ?? 0.22) * rnd(0.8, 1.15);
    const axis = norm([nx + rnd(-0.15, 0.15), ny * 0.8 + rnd(-0.1, 0.1), nz + rnd(-0.15, 0.15)]);
    buildHead(g, center, axis, { ...fl, L: sz }, pal, q);
  }
  addLeaves(g, root, P, pal, q, P.leaves ?? 3, 0.06, 0.45, P.leafL ?? 0.7, 2.5 * (P.height ?? 1));
}

function buildOrchidPlant(g, R, pal, q) {
  const P = R.plant || {};
  const O = R.orchid || {};
  const root = [0, -1.25, 0];
  const H = 2.5 * (P.height ?? 1);
  const top = [0.1, -1.25 + H, 0.05];
  addStem(g, top, [0, -1.25 + H * 0.5, 0], root, P.stemRad ?? 0.03, pal.stem);
  const center = [0.05, -1.25 + H * 0.9, 0.18];
  const axis = norm([O.tiltX ?? 0.2, O.up ?? 0.5, 1]);
  const fr = frame(center, axis);
  const L = O.L ?? 1.1;
  const lipPal = makePalette({ ...R.palette, base: O.lipBase || '#d34a8a', mid: O.lipMid || '#e87aa8', edge: O.lipEdge || '#f7c4d8', back: O.lipBack || '#a83a6a', backEdge: '#d990b0' });
  const sepL = O.sepalL ?? 0.66, sepW = O.sepalW ?? 0.3;
  const petL = O.petalL ?? 0.78, petW = O.petalW ?? 0.5;
  const lipL = O.lipL ?? 0.5, lipW = O.lipW ?? 0.42;
  const spread = O.spread ?? 0.8;

  const piece = (az, len, width, shape, n, nH, p, extra = {}) => {
    const o = petalOpts(L * len, az, {
      shape, width, k: extra.k ?? 0.3, twist: extra.tw ?? 0.5, bend: extra.bend ?? 0.25,
      phi0: extra.phi0, a1: extra.a1, a2: extra.a2, wA: extra.wA, wB: extra.wB,
    }, 0);
    const st = petalStyle(p, { rim: 0.7, tip: 0.45, vein: extra.vein ?? 0.1, throat: extra.throat ?? 0 }, n, nH);
    samplePetal(g, fr, petalSurface(o), o, st);
  };

  piece(Math.PI / 2, sepL, sepW, 'upright', Math.round(11000 * q), Math.round(450 * q), pal, { phi0: O.sepPhi ?? 0.15, a1: 0.3, a2: 0.2, wA: 0.85, wB: 0.52 });
  piece(-Math.PI / 2 + spread, sepL * 0.92, sepW, 'open', Math.round(9500 * q), Math.round(380 * q), pal, { phi0: O.sepPhi2 ?? 0.4, a1: 0.4, a2: 0.3, wA: 0.85, wB: 0.52 });
  piece(-Math.PI / 2 - spread, sepL * 0.92, sepW, 'open', Math.round(9500 * q), Math.round(380 * q), pal, { phi0: O.sepPhi2 ?? 0.4, a1: 0.4, a2: 0.3, wA: 0.85, wB: 0.52 });
  piece(0, petL, petW, 'open', Math.round(12000 * q), Math.round(420 * q), pal, { phi0: O.petPhi ?? 0.55, a1: 0.35, a2: 0.4, tw: 0.6, bend: 0.2, wA: 0.85, wB: 0.5 });
  piece(Math.PI, petL, petW, 'open', Math.round(12000 * q), Math.round(420 * q), pal, { phi0: O.petPhi ?? 0.55, a1: 0.35, a2: 0.4, tw: -0.6, bend: 0.2, wA: 0.85, wB: 0.5 });
  piece(-Math.PI / 2, lipL, lipW, O.lipShape || 'bowl', Math.round(10000 * q), Math.round(320 * q), lipPal, { phi0: O.lipPhi ?? 0.3, a1: 0.55, a2: 0.7, k: O.lipCup ?? 0.75, wA: 0.85, wB: 0.55 });
  addStamens(g, fr, L, pal, {
    count: 1, pistil: true, pistilLen: 0.26, n: Math.round(240 * q), stigmaN: Math.round(200 * q),
    stigma: toRgb('#f4e9a8'), pistil: toRgb('#f4e9a8'),
  });
  addLeaves(g, root, P, pal, q, P.leaves ?? 2, 0.06, 0.4, P.leafL ?? 0.9, H);
}

function buildIrisPlant(g, R, pal, q) {
  const P = R.plant || {};
  const H = R.head || {};
  const root = [0, -1.25, 0];
  const top = [0.08, -1.25 + 2.5 * (P.height ?? 1), 0.05];
  addStem(g, top, [0, -1.25 + 1.1, 0], root, P.stemRad ?? 0.032, pal.stem);
  const center = [0.05, top[1] - 0.05, 0.12];
  const axis = norm([0.2, 0.65, 1]);
  const fr = frame(center, axis);
  const L = H.L ?? 1;
  const baseAz = rnd(0, TAU);
  const fallsPal = makePalette({
    ...R.palette,
    base: H.fallBase || R.palette.base, mid: H.fallMid || R.palette.mid, edge: H.fallEdge || R.palette.edge,
    back: H.fallBack || R.palette.back, backEdge: H.fallBackEdge || R.palette.backEdge,
  });
  for (let i = 0; i < 3; i++) {
    const azS = baseAz + i * TAU / 3 + 0.3;
    const oS = petalOpts(L * 0.78, azS, { shape: 'upright', width: 0.26, k: 0.45, twist: 0.55, bend: 0.2, phi0: 0.22, a1: 0.3, a2: 0.3 }, 0);
    const stS = petalStyle(pal, { rim: 0.6, tip: 0.5, vein: 0.3, throat: 0.3, beard: 0 }, Math.round(9000 * q), Math.round(400 * q));
    samplePetal(g, fr, petalSurface(oS), oS, stS);
    const azF = baseAz + i * TAU / 3 + Math.PI + 0.2;
    const oF = petalOpts(L * 0.92, azF, { shape: 'droop', width: 0.34, k: 0.3, twist: 0.8, bend: 0.1, phi0: 0.5, a1: 1.0, a2: 0.8 }, 0);
    const stF = petalStyle(fallsPal, { rim: 0.85, tip: 0.55, vein: 0.5, throat: 0.2, beard: 0.9 }, Math.round(11000 * q), Math.round(450 * q));
    stF.beard = 0.9;
    samplePetal(g, fr, petalSurface(oF), oF, stF);
  }
  addLeaves(g, root, P, pal, q, P.leaves ?? 4, 0.12, 0.55, P.leafL ?? 0.9, 2.5 * (P.height ?? 1));
}

function buildTrumpetPlant(g, R, pal, q) {
  const P = R.plant || {};
  const T = R.trumpet || {};
  const root = [0, -1.25, 0];
  const H = 2.5 * (P.height ?? 1);
  const top = [0.06, -1.25 + H, 0.05];
  addStem(g, top, [0, -1.25 + H * 0.5, 0], root, P.stemRad ?? 0.03, pal.stem);
  const center = [0.05, top[1] - 0.1, 0.14];
  const axis = norm([0.18, T.up ?? 0.4, 1]);
  const fr = frame(center, axis);
  const L = T.L ?? 1;
  addFunnel(g, fr, L, pal, {
    n: Math.round((T.n ?? 64000) * q), rBase: T.rBase ?? 0.04, rRim: T.rRim ?? 0.5,
    flare: T.flare ?? 2.6, lobes: T.lobes ?? 5, lobeAmp: T.lobeAmp ?? 0.05,
    span: TAU, rotate: rnd(0, TAU), phase: rnd(0, TAU), twist: T.twist ?? 0.3,
    rimHairs: Math.round((T.rimHairs ?? 400) * q), inner: true,
  });
  addStamens(g, fr, L * 0.7, pal, {
    count: 1, pistil: true, pistilLen: 0.5, n: Math.round(220 * q), stigmaN: Math.round(200 * q),
  });
  addLeaves(g, root, P, pal, q, P.leaves ?? 4, 0.1, 0.55, P.leafL ?? 0.8, H);
}

function buildCallaPlant(g, R, pal, q) {
  const P = R.plant || {};
  const C = R.calla || {};
  const root = [0, -1.25, 0];
  const top = [0.12, -1.25 + 2.5 * (P.height ?? 1), 0.06];
  addStem(g, top, [0, -1.25 + 1.2, 0], root, P.stemRad ?? 0.032, pal.stem);
  const center = [0.1, top[1] - 0.02, 0.16];
  const axis = norm([0.15, 0.8, 0.85]);
  const fr = frame(center, axis);
  const L = C.L ?? 1.15;
  addFunnel(g, fr, L * 1.08, pal, {
    n: Math.round((C.n ?? 30000) * q), rBase: 0.035, rRim: C.rRim ?? 0.3, flare: 1.35,
    lobes: 2, lobeAmp: 0.07, span: C.span ?? 4.7, rotate: -0.5, phase: rnd(0, TAU),
    rimHairs: Math.round(500 * q), inner: true,
  });
  addSpadix(g, fr, L * 0.45, 0.032, pal, { n: Math.round(7000 * q) });
  addLeaves(g, root, P, pal, q, P.leaves ?? 3, 0.08, 0.45, P.leafL ?? 0.85, 2.5 * (P.height ?? 1));
}

function buildProteaPlant(g, R, pal, q) {
  const P = R.plant || {};
  const root = [0, -1.25, 0];
  const top = [0.05, -1.25 + 2.5 * (P.height ?? 1), 0.04];
  addStem(g, top, [0, -1.25 + 1.1, 0], root, P.stemRad ?? 0.04, pal.stem);
  const center = [0.05, top[1] - 0.02, 0.18];
  const axis = norm([0.15, 0.5, 1]);
  const fr = frame(center, axis);
  const H = R.head || {};
  const L = H.L ?? 1;
  const layers = H.layers ?? 5;
  const petals = H.petals ?? 9;
  for (let layer = 0; layer < layers; layer++) {
    const tier = Math.pow(0.85, layer);
    for (let i = 0; i < petals; i++) {
      const az = i * TAU / petals + layer * 0.35 + rnd(-0.1, 0.1);
      const o = petalOpts(L * tier, az, {
        shape: layer < 2 ? 'open' : 'upright', width: 0.3, k: 0.55, twist: 0.6,
        bend: 0.25, phi0: layer < 2 ? 0.75 : 0.36, a1: 0.45, a2: 0.45, wA: 0.8, wB: 0.85,
      }, 0);
      const st = petalStyle(pal, { rim: 0.95, tip: 0.7, vein: 0.2 }, Math.round(4200 * q), Math.round(150 * q));
      samplePetal(g, fr, petalSurface(o), o, st);
    }
  }
  addDisc(g, fr, 0.2 * L, pal, { n: Math.round(11000 * q), h: 0.12 * L, dome: 0.55, pattern: 'cone', spikes: true });
  addLeaves(g, root, P, pal, q, P.leaves ?? 4, 0.06, 0.5, P.leafL ?? 0.9, 2.5 * (P.height ?? 1));
}

function buildSprayPlant(g, R, pal, q) {
  const P = R.plant || {};
  const root = [0, -1.25, 0];
  const top = [0.2, -1.25 + 2.3, 0.1];
  addStem(g, top, [0.05, -1.25 + 1.2, -0.1], root, 0.045, pal.stem);
  const F = R.floret || {};
  const tips = [];
  const branches = P.branches ?? 3;
  for (let b = 0; b < branches; b++) {
    const ang = rnd(0, TAU), t = rnd(0.35, 0.95);
    const from = [top[0] * t, root[1] + 2.4 * t, top[2] * t];
    const len = rnd(0.4, 0.9);
    const end = [from[0] + Math.cos(ang) * len, from[1] + rnd(0.1, 0.55), from[2] + Math.sin(ang) * len];
    addStem(g, end, [from[0] + Math.cos(ang) * len * 0.5, from[1] + 0.1, from[2] + Math.sin(ang) * len * 0.5], from, 0.016, pal.stem);
    tips.push(end);
  }
  const baseAng = rnd(0, TAU);
  const flowers = P.flowers ?? 24;
  for (let i = 0; i < flowers; i++) {
    const tip = tips[(rand() * tips.length) | 0];
    const ang = rnd(0, TAU);
    const dist = Math.pow(rand(), 0.6) * 0.5;
    const stalk = [tip[0] + Math.cos(ang) * dist * 0.3, tip[1] + rnd(-0.1, 0.16), tip[2] + Math.sin(ang) * dist * 0.3];
    const center = [tip[0] + Math.cos(ang) * dist, stalk[1] + rnd(-0.1, 0.2), tip[2] + Math.sin(ang) * dist];
    addStalk(g, stalk, center, 0.004, pal.stem, 50);
    const axis = norm([Math.cos(ang) * 0.8 + rnd(-0.3, 0.3), rnd(0.05, 0.7), Math.sin(ang) * 0.8 + rnd(-0.3, 0.3)]);
    buildHead(g, center, axis, { ...F, L: (F.L ?? 0.16) * rnd(0.8, 1.2) }, pal, q);
  }
  addLeaves(g, root, P, pal, q, P.leaves ?? 5, 0.2, 0.65, P.leafL ?? 0.75, 2.4);
}

// ---------------------------------------------------------------- species

export const FLOWERS = [
  {
    name: 'Madonna Lily', latin: 'Lilium candidum', family: 'Liliaceae', seed: 101, form: 'fan',
    palette: { ...LEAF, base: '#f5f1df', mid: '#fbf8ec', edge: '#fffefa', deep: '#cfbf82', throat: '#e9dc98', back: '#e7e1c4', backMid: '#f0ebd4', backEdge: '#f8f4e4', spot: '#b2954a', stamen: '#eedb72', pollen: '#d2942e' },
    head: { petals: 6, layers: 2, innerScale: 0.82, L: 1.15, width: 0.18, shape: 'recurved', points: 58000, hairs: 1900, tip: 0.55, rim: 0.7, throat: 0.55, stamens: { count: 7, len: 0.58, spread: 0.33, anther: 0.05, pistil: true, pistilLen: 0.72, n: 240 }, spots: 9 },
    plant: { stems: 3, spread: 0.9, tilt: 0.55, face: 0.16, leaves: 5, buds: 1, wilt: true, leafL: 0.85, leafW: 0.13 },
  },
  {
    name: 'Tiger Lily', latin: 'Lilium lancifolium', family: 'Liliaceae', seed: 102, form: 'fan',
    palette: { ...LEAF, base: '#d95c14', mid: '#f0913a', edge: '#ffd39a', deep: '#6a1c02', throat: '#f2b957', back: '#b8480e', backMid: '#db7428', backEdge: '#f6b06a', spot: '#4a1202', stamen: '#e6b84a', pollen: '#c77a22' },
    head: { petals: 6, layers: 2, innerScale: 0.8, L: 1.2, width: 0.19, shape: 'recurved', points: 58000, hairs: 1900, tip: 0.5, rim: 0.7, vein: 0.15, stamens: { count: 7, len: 0.62, spread: 0.34, anther: 0.05, pistil: true, pistilLen: 0.76, n: 220 }, spots: 22 },
    plant: { stems: 3, spread: 0.95, tilt: 0.6, face: 0.14, leaves: 6, buds: 1, wilt: false, leafL: 0.8, leafW: 0.14 },
  },
  {
    name: 'Stargazer Lily', latin: "Lilium 'Stargazer'", family: 'Liliaceae', seed: 103, form: 'fan',
    palette: { ...LEAF, base: '#d63a68', mid: '#f184a6', edge: '#ffe9ef', deep: '#6a0c28', throat: '#f7dbe2', back: '#b22a52', backMid: '#dc6288', backEdge: '#f7c2d2', spot: '#5a0a1e', stamen: '#eac95e', pollen: '#c98a2a' },
    head: { petals: 6, layers: 2, innerScale: 0.82, L: 1.18, width: 0.19, shape: 'recurved', points: 58000, hairs: 1900, tip: 0.55, rim: 0.75, vein: 0.1, stamens: { count: 7, len: 0.6, spread: 0.33, anther: 0.05, pistil: true, pistilLen: 0.72, n: 220 }, spots: 18 },
    plant: { stems: 3, spread: 0.9, tilt: 0.58, face: 0.14, leaves: 5, buds: 1, wilt: false, leafL: 0.85, leafW: 0.13 },
  },
  {
    name: 'Easter Lily', latin: 'Lilium longiflorum', family: 'Liliaceae', seed: 104, form: 'fan',
    palette: { ...LEAF, base: '#f8f5e8', mid: '#fdfbf2', edge: '#fffffb', deep: '#d9ca92', throat: '#efe4ae', back: '#e9e4cc', backMid: '#f3efdc', backEdge: '#fbf8ec', stamen: '#f0dc7a', pollen: '#d99e34' },
    head: { petals: 6, layers: 2, innerScale: 0.9, L: 1.3, width: 0.28, shape: 'cup', phi0: 0.24, a1: 0.55, a2: 0.85, k: 0.36, twist: 0.5, bend: 0.2, wA: 0.85, wB: 0.5, points: 64000, hairs: 1600, tip: 0.5, rim: 0.65, throat: 0.7, stamens: { count: 6, len: 0.55, spread: 0.2, anther: 0.05, n: 220 }, spots: 0 },
    plant: { stems: 2, spread: 0.5, tilt: 0.25, face: 0.25, leaves: 6, buds: 1, wilt: false, leafL: 0.95, leafW: 0.16 },
  },
  {
    name: "Asiatic Lily 'Dimension'", latin: "Lilium 'Dimension'", family: 'Liliaceae', seed: 105, form: 'fan',
    palette: { ...LEAF, base: '#b81326', mid: '#e33244', edge: '#ffb7ae', deep: '#4a020c', throat: '#d8564e', back: '#8e0a1c', backMid: '#ba2636', backEdge: '#ef8a86', spot: '#3a0106', stamen: '#e6c04e', pollen: '#c27a20' },
    head: { petals: 6, layers: 2, innerScale: 0.84, L: 1.12, width: 0.19, shape: 'flat', phi0: 1.15, a1: 0.45, a2: 0.5, k: 0.22, twist: 0.8, bend: 0.3, points: 56000, hairs: 1900, tip: 0.55, rim: 0.8, stamens: { count: 6, len: 0.5, spread: 0.36, anther: 0.05, n: 200 }, spots: 6 },
    plant: { stems: 3, spread: 0.85, tilt: 0.55, face: 0.18, leaves: 4, buds: 0, wilt: false, leafL: 0.8, leafW: 0.13 },
  },
  {
    name: 'Apeldoorn Tulip', latin: 'Tulipa gesneriana', family: 'Liliaceae', seed: 106, form: 'fan',
    palette: { ...LEAF, base: '#d41f24', mid: '#ef4a44', edge: '#ffb9a8', deep: '#5c0608', throat: '#e8c25a', back: '#b31418', backMid: '#cd3436', backEdge: '#ed8a80', stamen: '#e8cf72', pollen: '#b86418' },
    head: { petals: 6, layers: 2, innerScale: 0.94, L: 1.05, width: 0.31, shape: 'cup', phi0: 0.14, a1: 0.24, a2: 0.3, k: 0.62, twist: 0.06, bend: 0.08, ruf: 0.08, wA: 0.85, wB: 0.45, hairLen: 0.012, points: 62000, hairs: 900, tip: 0.4, rim: 0.75, throat: 0.35, innerDark: 0.25, stamens: { count: 6, len: 0.4, spread: 0.15, anther: 0.05, n: 160 } },
    plant: { stems: 2, spread: 0.5, tilt: 0.35, face: 0.2, leaves: 3, buds: 1, wilt: false, leafL: 0.95, leafW: 0.11 },
  },
  {
    name: 'White Triumphator', latin: "Tulipa 'White Triumphator'", family: 'Liliaceae', seed: 107, form: 'fan',
    palette: { ...LEAF, base: '#f6f3e6', mid: '#fdfbf3', edge: '#ffffff', deep: '#d3c796', throat: '#efe7b6', back: '#eae5cf', backMid: '#f5f2e2', backEdge: '#fdfcf6', stamen: '#eadd82', pollen: '#d5a02e' },
    head: { petals: 6, layers: 2, innerScale: 0.94, L: 1.15, width: 0.31, shape: 'cup', phi0: 0.12, a1: 0.2, a2: 0.25, k: 0.66, twist: 0.06, bend: 0.06, ruf: 0.08, wA: 0.85, wB: 0.45, hairLen: 0.012, points: 64000, hairs: 800, tip: 0.35, rim: 0.8, throat: 0.3, stamens: { count: 6, len: 0.42, spread: 0.16, anther: 0.05, n: 160 } },
    plant: { stems: 2, spread: 0.5, tilt: 0.32, face: 0.2, leaves: 3, buds: 1, wilt: false, leafL: 0.95, leafW: 0.12 },
  },
  {
    name: 'Queen of Night', latin: "Tulipa 'Queen of Night'", family: 'Liliaceae', seed: 108, form: 'fan',
    palette: { ...LEAF, base: '#2f0c20', mid: '#4c1732', edge: '#8a3a58', deep: '#120208', throat: '#6a4a2a', back: '#230818', backMid: '#3d1026', backEdge: '#6d2a44', stamen: '#d8c066', pollen: '#a06a22' },
    head: { petals: 6, layers: 2, innerScale: 0.94, L: 1.1, width: 0.3, shape: 'cup', phi0: 0.12, a1: 0.22, a2: 0.28, k: 0.64, twist: 0.06, bend: 0.06, ruf: 0.08, wA: 0.85, wB: 0.45, hairLen: 0.012, points: 64000, hairs: 900, tip: 0.4, rim: 0.6, throat: 0.25, sparkle: 0.06, stamens: { count: 6, len: 0.42, spread: 0.15, anther: 0.05, n: 160 } },
    plant: { stems: 2, spread: 0.5, tilt: 0.32, face: 0.2, leaves: 3, buds: 1, wilt: false, leafL: 0.95, leafW: 0.12 },
  },
  {
    name: "Ballerina Tulip", latin: "Tulipa 'Ballerina'", family: 'Liliaceae', seed: 109, form: 'fan',
    palette: { ...LEAF, base: '#e2621e', mid: '#f79a3e', edge: '#ffd79c', deep: '#7a2400', throat: '#e8b44e', back: '#c14a10', backMid: '#e47a28', backEdge: '#f9b56a', stamen: '#e6ca66', pollen: '#b87020' },
    head: { petals: 6, layers: 2, innerScale: 0.9, L: 1.12, width: 0.29, shape: 'cup', phi0: 0.2, a1: 0.4, a2: 0.6, k: 0.5, twist: 0.12, bend: 0.1, ruf: 0.1, wA: 0.85, wB: 0.45, hairLen: 0.02, points: 64000, hairs: 900, tip: 0.5, rim: 0.85, throat: 0.3, stamens: { count: 6, len: 0.45, spread: 0.18, anther: 0.05, n: 160 } },
    plant: { stems: 2, spread: 0.5, tilt: 0.3, face: 0.2, leaves: 3, buds: 0, wilt: false, leafL: 0.9, leafW: 0.12 },
  },
  {
    name: 'Common Daisy', latin: 'Bellis perennis', family: 'Asteraceae', seed: 110, form: 'fan',
    palette: { ...LEAF, base: '#f7f4ea', mid: '#fdfcf6', edge: '#ffffff', deep: '#d8d0b8', throat: '#f7e7a0', back: '#e9e4d2', backMid: '#f5f2e6', backEdge: '#fdfcf6', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', disc3: '#c8942a', stamen: '#e8d060', pollen: '#c98a2a' },
    head: { petals: 34, layers: 1, L: 0.7, width: 0.055, shape: 'flat', k: 0.1, twist: 0.25, bend: 0.08, wA: 0.6, wB: 0.95, points: 72000, hairs: 500, rim: 0.8, tip: 0.7, center: { kind: 'disc', r: 0.2, h: 0.05, n: 14000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.6, tilt: 0.28, face: 0.75, height: 0.62, leaves: 3, buds: 0, wilt: false, leafL: 0.45, leafW: 0.12, stemRad: 0.016 },
  },
  {
    name: 'Gerbera', latin: 'Gerbera jamesonii', family: 'Asteraceae', seed: 111, form: 'fan',
    palette: { ...LEAF, base: '#e84a12', mid: '#f78a38', edge: '#ffd9a0', deep: '#7a1c00', throat: '#e8c24a', back: '#c83a0a', backMid: '#e87028', backEdge: '#f9b070', disc0: '#f0d044', disc1: '#fbe05e', disc2: '#6a3a08', disc3: '#b8841e', stamen: '#f0d84a', pollen: '#c88a1a' },
    head: { petals: 28, layers: 2, innerScale: 0.94, L: 0.8, width: 0.075, shape: 'flat', phi0: 1.3, a1: 0.2, a2: 0.2, k: 0.12, twist: 0.3, bend: 0.1, wA: 0.65, wB: 0.9, points: 82000, hairs: 500, rim: 0.8, tip: 0.75, center: { kind: 'disc', r: 0.2, h: 0.05, n: 16000, pattern: 'dark' } },
    plant: { stems: 2, spread: 0.5, tilt: 0.28, face: 0.7, height: 0.8, leaves: 4, buds: 0, wilt: false, leafL: 0.55, leafW: 0.16, stemRad: 0.025 },
  },
  {
    name: 'Sunflower', latin: 'Helianthus annuus', family: 'Asteraceae', seed: 112, form: 'fan',
    palette: { ...LEAF, base: '#e8b400', mid: '#f7d43c', edge: '#fff0a0', deep: '#8a6200', throat: '#c89a2a', back: '#c69a12', backMid: '#e8bc2a', backEdge: '#f7dc72', disc0: '#8a5c1a', disc1: '#b8842a', disc2: '#2e1a06', disc3: '#6a4412', stamen: '#e8c83a', pollen: '#c88a1a' },
    head: { petals: 36, layers: 1, L: 0.95, width: 0.105, shape: 'flat', phi0: 1.3, a1: 0.16, a2: 0.2, k: 0.1, twist: 0.15, bend: 0.08, wA: 0.7, wB: 0.85, points: 108000, hairs: 700, rim: 0.75, tip: 0.7, center: { kind: 'disc', r: 0.33, h: 0.07, n: 30000, pattern: 'sunflower' } },
    plant: { stems: 1, spread: 0.35, tilt: 0.2, face: 0.62, height: 1.0, leaves: 4, buds: 1, wilt: false, leafL: 0.9, leafW: 0.17, stemRad: 0.045 },
  },
  {
    name: 'Purple Coneflower', latin: 'Echinacea purpurea', family: 'Asteraceae', seed: 113, form: 'fan',
    palette: { ...LEAF, base: '#b04a8a', mid: '#d880ae', edge: '#f8d8e8', deep: '#5a1a4a', throat: '#e8a8c8', back: '#8a3a6a', backMid: '#b86a96', backEdge: '#e8b8ce', disc0: '#c88a3a', disc1: '#8a5a1e', disc2: '#3a2008', disc3: '#6a4418', stamen: '#e8d06a', pollen: '#c9862a' },
    head: { petals: 22, layers: 1, L: 0.85, width: 0.1, shape: 'droop', phi0: 0.45, a1: 1.1, a2: 0.8, k: 0.35, twist: 0.6, bend: 0.15, points: 78000, hairs: 800, rim: 0.8, tip: 0.55, center: { kind: 'cone', r: 0.16, h: 0.1, n: 16000, dome: 0.5, spikes: true } },
    plant: { stems: 2, spread: 0.5, tilt: 0.35, face: 0.55, height: 0.95, leaves: 4, buds: 0, wilt: false, leafL: 0.8, leafW: 0.15, stemRad: 0.03 },
  },
  {
    name: 'Cosmos', latin: 'Cosmos bipinnatus', family: 'Asteraceae', seed: 114, form: 'fan',
    palette: { ...LEAF, base: '#d84a8a', mid: '#f090bc', edge: '#ffe4f0', deep: '#8a1a4a', throat: '#f8d84a', back: '#b83a72', backMid: '#e078a6', backEdge: '#fbcade', disc0: '#f0c81e', disc1: '#fae05a', disc2: '#8a6a10', disc3: '#c8a02a', stamen: '#f0d84a', pollen: '#c88a1a' },
    head: { petals: 8, layers: 1, L: 0.8, width: 0.26, shape: 'open', phi0: 0.9, a1: 0.4, a2: 0.35, k: 0.25, twist: 0.35, bend: 0.2, wA: 0.82, wB: 0.55, points: 72000, hairs: 900, rim: 0.9, tip: 0.35, center: { kind: 'disc', r: 0.13, h: 0.035, n: 10000, pattern: 'disc' } },
    plant: { stems: 3, spread: 0.6, tilt: 0.4, face: 0.65, height: 0.85, leaves: 4, buds: 1, wilt: false, leafL: 0.55, leafW: 0.1, stemRad: 0.022 },
  },
  {
    name: 'Red Rose', latin: "Rosa 'Grand Prix'", family: 'Rosaceae', seed: 115, form: 'fan',
    palette: { ...LEAF, base: '#9a0a1c', mid: '#cf2030', edge: '#f7958a', deep: '#3a0208', throat: '#6a2a22', back: '#7a0814', backMid: '#ad1826', backEdge: '#e27a70', spot: '#2a0104', stamen: '#e8c05a', pollen: '#c88220' },
    head: { petals: 5, layers: 6, innerScale: 0.82, spiral: 2.39996, L: 0.98, width: 0.5, shape: 'bowl', phi0: 0.5, a1: 0.5, a2: 0.5, k: 0.9, twist: 0.8, bend: 0.1, upright: 0.72, wA: 0.85, wB: 0.5, ruf: 0.1, points: 104000, hairs: 1000, rim: 0.9, tip: 0.5, innerDark: 0.18, sparkle: 0.03 },
    plant: { stems: 1, spread: 0.5, tilt: 0.3, face: 0.3, leaves: 4, buds: 1, wilt: false, leafL: 0.65, leafW: 0.16, stemRad: 0.028 },
  },
  {
    name: 'Peach Rose', latin: "Rosa 'Juliet'", family: 'Rosaceae', seed: 116, form: 'fan',
    palette: { ...LEAF, base: '#e8a47e', mid: '#f7c8ac', edge: '#fff0e2', deep: '#b06a4a', throat: '#e8c09a', back: '#d8946c', backMid: '#efb99a', backEdge: '#fbe0ce', stamen: '#e8c86a', pollen: '#c88a2a' },
    head: { petals: 5, layers: 7, innerScale: 0.82, spiral: 2.39996, L: 1.0, width: 0.48, shape: 'bowl', phi0: 0.52, a1: 0.5, a2: 0.5, k: 0.88, twist: 0.8, bend: 0.1, upright: 0.72, wA: 0.85, wB: 0.5, ruf: 0.1, points: 108000, hairs: 1000, rim: 0.9, tip: 0.5, innerDark: 0.12 },
    plant: { stems: 1, spread: 0.5, tilt: 0.3, face: 0.3, leaves: 4, buds: 1, wilt: false, leafL: 0.65, leafW: 0.16, stemRad: 0.028 },
  },
  {
    name: 'Sacred Lotus', latin: 'Nelumbo nucifera', family: 'Nelumbonaceae', seed: 117, form: 'fan',
    palette: { ...LEAF, base: '#e88aa8', mid: '#f8c2d2', edge: '#fff0f4', deep: '#a84a6a', throat: '#f0d86a', back: '#d87a98', backMid: '#efb0c2', backEdge: '#fbe2ea', disc0: '#e8d05a', disc1: '#f7e88a', disc2: '#8a7a2a', stamen: '#f0dc72', pollen: '#c89a2a' },
    head: { petals: 8, layers: 4, innerScale: 0.82, L: 0.95, width: 0.25, shape: 'upright', phi0: 0.18, a1: 0.35, a2: 0.5, k: 0.55, twist: 0.5, bend: 0.2, upright: 0.85, wA: 0.82, wB: 0.55, points: 92000, hairs: 1200, rim: 0.85, tip: 0.55, center: { kind: 'disc', r: 0.09, h: 0.05, n: 7000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.6, tilt: 0.35, face: 0.5, height: 0.85, leaves: 3, buds: 1, wilt: false, leafL: 1.1, leafW: 0.24, stemRad: 0.04, leafPoints: 6500 },
  },
  {
    name: 'Morning Glory', latin: 'Ipomoea nil', family: 'Convolvulaceae', seed: 118, form: 'trumpet',
    palette: { ...LEAF, base: '#2a3a9a', mid: '#6a82d8', edge: '#e8f0ff', deep: '#0a0e3a', throat: '#f7f2c8', back: '#202a7a', backMid: '#4a5eb0', backEdge: '#a8bce8', stamen: '#f0e6b0', pollen: '#d8c47a' },
    trumpet: { L: 1.0, rBase: 0.03, rRim: 0.58, flare: 2.7, lobes: 5, lobeAmp: 0.05, twist: 0.4, n: 72000, rimHairs: 500, up: 0.35 },
    plant: { height: 0.95, leaves: 4, buds: 0, leafL: 0.75, leafW: 0.2, stemRad: 0.022 },
  },
  {
    name: 'White Calla Lily', latin: 'Zantedeschia aethiopica', family: 'Araceae', seed: 119, form: 'calla',
    palette: { ...LEAF, base: '#f8f6ec', mid: '#fdfcf5', edge: '#ffffff', deep: '#ddd6b8', throat: '#f0e8c0', back: '#ece8d6', backMid: '#f7f4e8', backEdge: '#fefdf8', spadix: '#f0d85a', spadix2: '#fff0a0', stamen: '#f0dc72', pollen: '#d5a32e' },
    calla: { L: 1.2, rRim: 0.32, span: 4.7, n: 38000 },
    plant: { height: 1.0, leaves: 3, leafL: 1.0, leafW: 0.22, stemRad: 0.04, leafPoints: 6000 },
  },
  {
    name: 'Bearded Iris', latin: 'Iris germanica', family: 'Iridaceae', seed: 120, form: 'iris',
    palette: { ...LEAF, base: '#5a2a9a', mid: '#8a5ac8', edge: '#d8c4f4', deep: '#2a0a4a', fallBase: '#3a166a', fallMid: '#5a2a96', fallEdge: '#a888d8', fallBack: '#2a0a52', fallBackEdge: '#7a5ab0', beard: '#f0c84a', throat: '#e8d86a', back: '#4a1e84', backMid: '#7a4ab8', backEdge: '#c8b0e8', stamen: '#e8d06a', pollen: '#c8942a' },
    head: { L: 1.0 },
    plant: { height: 1.05, leaves: 5, leafL: 1.0, leafW: 0.09, stemRad: 0.03, leafPoints: 5200 },
  },
  {
    name: 'White Phalaenopsis', latin: 'Phalaenopsis amabilis', family: 'Orchidaceae', seed: 121, form: 'orchid',
    palette: { ...LEAF, base: '#f8f5ec', mid: '#fdfbf4', edge: '#ffffff', deep: '#e2dcc4', throat: '#f0e8a8', back: '#ece8d8', backMid: '#f6f3e8', backEdge: '#fefdfa', stamen: '#f7e8a0', pollen: '#e8c24a', lipBase: '#e8c84a', lipMid: '#f5dd7a', lipEdge: '#fff0b0', lipBack: '#c8a02a' },
    orchid: { L: 1.05, lipBase: '#e8c84a', lipMid: '#f5dd7a', lipEdge: '#fff0b0', lipBack: '#c8a02a' },
    plant: { height: 1.0, leaves: 3, leafL: 1.0, leafW: 0.24, stemRad: 0.028 },
  },
  {
    name: 'Foxglove', latin: 'Digitalis purpurea', family: 'Plantaginaceae', seed: 122, form: 'spike',
    palette: { ...LEAF, base: '#b04a9a', mid: '#d88ac0', edge: '#f8d8ec', deep: '#5a1a4a', throat: '#f0e8b8', spot: '#8a2a5a', back: '#96407e', backMid: '#c87aae', backEdge: '#eec8e0', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'bell', count: 10, size: 0.28, from: 0.45, to: 0.96, taper: 0.45, oneSided: true, sideAz: 0.2, hang: true },
    floret: { petals: 5, points: 3000, hairs: 220, shape: 'open', width: 0.36, k: 0.2, spots: 10, rim: 0.9, tip: 0.5, throat: 0.5 },
    plant: { height: 1.05, leaves: 5, leafL: 0.8, leafW: 0.18, stemRad: 0.03, leafPoints: 4800 },
  },
  {
    name: 'Bluebell', latin: 'Hyacinthoides non-scripta', family: 'Asparagaceae', seed: 123, form: 'spike',
    palette: { ...LEAF, base: '#3a4ab8', mid: '#6a7ad8', edge: '#c8d4f8', deep: '#1a1e5a', throat: '#c8d0f0', back: '#2a3a9a', backMid: '#5a6ac0', backEdge: '#b0c0ec', stamen: '#e8e0b0', pollen: '#c8b46a' },
    spike: { kind: 'bell', count: 9, size: 0.27, from: 0.48, to: 0.98, taper: 0.3, oneSided: true, sideAz: -0.4, hang: true },
    floret: { petals: 5, points: 2600, hairs: 220, shape: 'open', width: 0.34, k: 0.2, rim: 0.85, tip: 0.4 },
    plant: { height: 0.95, leaves: 5, leafL: 0.9, leafW: 0.12, stemRad: 0.022, leafPoints: 4600 },
  },
  {
    name: 'Hydrangea', latin: 'Hydrangea macrophylla', family: 'Hydrangeaceae', seed: 124, form: 'umbel',
    palette: { ...LEAF, base: '#5a7ac8', mid: '#8aa4e8', edge: '#d8e4fb', deep: '#2a3a7a', throat: '#c8d8f8', back: '#4a6ab0', backMid: '#7a94d8', backEdge: '#c8d4f0', stamen: '#e8e8c0', pollen: '#c8c07a' },
    umbel: { count: 56, r: 0.55, size: 0.27, shape: 'dome' },
    floret: { petals: 4, layers: 2, innerScale: 0.82, points: 1150, hairs: 60, shape: 'open', width: 0.3, k: 0.2, rim: 0.9, tip: 0.4 },
    plant: { height: 0.85, leaves: 4, leafL: 0.8, leafW: 0.22, stemRad: 0.035, leafPoints: 5200 },
  },
  {
    name: 'Allium', latin: 'Allium giganteum', family: 'Amaryllidaceae', seed: 125, form: 'umbel',
    palette: { ...LEAF, base: '#8a3aa8', mid: '#b86ad0', edge: '#e8c8f0', deep: '#4a0a5a', throat: '#d8a8e8', back: '#7a2a98', backMid: '#a85ac0', backEdge: '#dcb8e8', stamen: '#e8d88a', pollen: '#c8a03a' },
    umbel: { count: 96, r: 0.42, size: 0.14, shape: 'sphere' },
    floret: { petals: 6, points: 420, hairs: 60, shape: 'flat', width: 0.3, k: 0.15, rim: 0.9, tip: 0.6 },
    plant: { height: 1.15, leaves: 3, leafL: 1.1, leafW: 0.09, stemRad: 0.026, leafPoints: 4200 },
  },
  {
    name: 'King Protea', latin: 'Protea cynaroides', family: 'Proteaceae', seed: 126, form: 'protea',
    palette: { ...LEAF, base: '#e07a98', mid: '#f2b4c4', edge: '#fff0f0', deep: '#a84a6a', throat: '#f8e0d0', back: '#c86a88', backMid: '#e8a0b4', backEdge: '#fbe0e4', disc0: '#f2d0c0', disc1: '#e0a8a0', disc2: '#8a5a5a', stamen: '#f0d8a0', pollen: '#d8a85a' },
    head: { L: 1.0, layers: 5, petals: 9 },
    plant: { height: 0.95, leaves: 4, leafL: 0.9, leafW: 0.16, stemRad: 0.045 },
  },
  {
    name: 'Cherry Blossom', latin: 'Prunus serrulata', family: 'Rosaceae', seed: 127, form: 'spray',
    palette: { ...LEAF, base: '#f2b8c8', mid: '#fadce4', edge: '#fff6f8', deep: '#d88aa4', throat: '#f8e8b8', back: '#e8a8bc', backMid: '#f6cfda', backEdge: '#fdeef2', stamen: '#e8c86a', pollen: '#c88a2a' },
    floret: { petals: 5, points: 2400, hairs: 140, L: 0.18, shape: 'open', width: 0.38, k: 0.25, wA: 0.85, wB: 0.5, rim: 0.9, tip: 0.4, hairLen: 0.02, stamens: { count: 5, len: 0.25, spread: 0.2, anther: 0.02, n: 60 } },
    plant: { branches: 4, flowers: 34, leaves: 4, leafL: 0.6, leafW: 0.13 },
  },
  {
    name: 'Amaryllis', latin: 'Hippeastrum puniceum', family: 'Amaryllidaceae', seed: 128, form: 'fan',
    palette: { ...LEAF, base: '#c81828', mid: '#ef4850', edge: '#ffc0b0', deep: '#5a0410', throat: '#f2e0c0', back: '#a81220', backMid: '#d83840', backEdge: '#f49a8c', stamen: '#f0dc82', pollen: '#d8a02a' },
    head: { petals: 6, layers: 2, innerScale: 0.94, L: 1.15, width: 0.32, shape: 'open', phi0: 0.3, a1: 0.6, a2: 0.9, k: 0.4, twist: 0.45, bend: 0.25, wA: 0.85, wB: 0.55, points: 84000, hairs: 1300, tip: 0.55, rim: 0.8, throat: 0.6, stamens: { count: 7, len: 0.75, spread: 0.3, anther: 0.05, pistil: true, pistilLen: 0.9, n: 260 } },
    plant: { stems: 2, spread: 0.45, tilt: 0.28, face: 0.25, leaves: 4, buds: 0, wilt: false, leafL: 0.9, leafW: 0.17, stemRad: 0.04 },
  },
  {
    name: 'Red Poppy', latin: 'Papaver rhoeas', family: 'Papaveraceae', seed: 129, form: 'fan',
    palette: { ...LEAF, base: '#c8101e', mid: '#ef3440', edge: '#ff9a90', deep: '#4a0208', throat: '#1a0a08', back: '#a80816', backMid: '#d82430', backEdge: '#f57a72', stamen: '#2a1a0a', pollen: '#4a2a10', disc0: '#151013', disc1: '#2a1a1a', disc2: '#050304' },
    head: { petals: 4, layers: 1, L: 0.9, width: 0.38, shape: 'bowl', phi0: 0.5, a1: 0.6, a2: 0.6, k: 0.45, ruf: 0.55, fr: 30, twist: 0.8, bend: 0.3, wA: 0.82, wB: 0.55, points: 62000, hairs: 700, rim: 0.9, tip: 0.7, center: { kind: 'disc', r: 0.13, h: 0.04, n: 9000, pattern: 'dark' }, stamens: { count: 20, len: 0.3, spread: 0.5, anther: 0.03, n: 80 } },
    plant: { stems: 2, spread: 0.55, tilt: 0.35, face: 0.4, height: 0.85, leaves: 3, buds: 1, wilt: false, leafL: 0.6, leafW: 0.12, stemRad: 0.02 },
  },
  {
    name: "Dahlia 'Café au Lait'", latin: 'Dahlia pinnata', family: 'Asteraceae', seed: 130, form: 'fan',
    palette: { ...LEAF, base: '#e8c9a4', mid: '#f6e3c8', edge: '#fff8ee', deep: '#b48a62', throat: '#e0b878', back: '#d8b894', backMid: '#eed8bc', backEdge: '#fbf2e4', disc0: '#d8a83a', disc1: '#f0c85a', disc2: '#8a5a1a', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 9, layers: 5, innerScale: 0.85, L: 0.8, width: 0.19, shape: 'cup', k: 0.5, twist: 0.5, ruf: 0.22, points: 94000, hairs: 800, rim: 0.9, tip: 0.5, innerDark: 0.12 },
    plant: { stems: 2, spread: 0.5, height: 0.85, tilt: 0.3, face: 0.35, leaves: 4, leafL: 0.7, leafW: 0.15, stemRad: 0.026 },
  },
  {
    name: 'Chrysanthemum', latin: 'Chrysanthemum morifolium', family: 'Asteraceae', seed: 131, form: 'fan',
    palette: { ...LEAF, base: '#e8a018', mid: '#f5c83a', edge: '#fff0a8', deep: '#8a5600', throat: '#c88a1a', back: '#c88a12', backMid: '#e8b02a', backEdge: '#f9e08a', disc0: '#d8a82a', disc1: '#f0d05a', disc2: '#7a5a10', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 16, layers: 3, innerScale: 0.82, L: 0.78, width: 0.1, shape: 'cup', k: 0.45, twist: 0.35, ruf: 0.3, points: 92000, hairs: 700, rim: 0.9, tip: 0.6 },
    plant: { stems: 2, spread: 0.45, height: 0.8, tilt: 0.28, face: 0.4, leaves: 4, leafL: 0.55, leafW: 0.14, stemRad: 0.026 },
  },
  {
    name: 'Marigold', latin: 'Tagetes patula', family: 'Asteraceae', seed: 132, form: 'fan',
    palette: { ...LEAF, base: '#e06a08', mid: '#f59a20', edge: '#ffd070', deep: '#7a2a00', throat: '#c87a10', back: '#c4560a', backMid: '#e88418', backEdge: '#f9c060', disc0: '#c86a10', disc1: '#e89a2a', disc2: '#5a2000', stamen: '#e8b840', pollen: '#b87010' },
    head: { petals: 12, layers: 4, innerScale: 0.85, L: 0.7, width: 0.13, shape: 'bowl', k: 0.5, twist: 0.4, ruf: 0.55, points: 86000, hairs: 600, rim: 0.95, tip: 0.6 },
    plant: { stems: 2, spread: 0.45, height: 0.7, tilt: 0.3, face: 0.4, leaves: 4, leafL: 0.45, leafW: 0.13, stemRad: 0.022 },
  },
  {
    name: 'Zinnia', latin: 'Zinnia elegans', family: 'Asteraceae', seed: 133, form: 'fan',
    palette: { ...LEAF, base: '#c81e5a', mid: '#e84a86', edge: '#ffc0d4', deep: '#6a0a2a', throat: '#e8b04a', back: '#a81848', backMid: '#d83a72', backEdge: '#f9a8c0', disc0: '#d8a82a', disc1: '#f0c85a', disc2: '#7a5a10' },
    head: { petals: 9, layers: 4, innerScale: 0.86, L: 0.75, width: 0.17, shape: 'cup', k: 0.5, twist: 0.4, points: 90000, hairs: 700, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.06, h: 0.03, n: 5000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.45, height: 0.8, tilt: 0.3, face: 0.5, leaves: 4, leafL: 0.6, leafW: 0.14, stemRad: 0.026 },
  },
  {
    name: 'Blanket Flower', latin: 'Gaillardia grandiflora', family: 'Asteraceae', seed: 134, form: 'fan',
    palette: { ...LEAF, base: '#c8201a', mid: '#f06030', edge: '#ffd84a', deep: '#5a0a06', throat: '#e8a02a', back: '#a81812', backMid: '#d84826', backEdge: '#f5c040', disc0: '#8a3a1a', disc1: '#b86a2a', disc2: '#2a1208', disc3: '#6a4418', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 12, layers: 1, L: 0.72, width: 0.12, shape: 'flat', phi0: 1.28, a1: 0.2, a2: 0.25, k: 0.12, twist: 0.25, bend: 0.1, points: 78000, hairs: 500, rim: 0.95, tip: 0.9, center: { kind: 'disc', r: 0.14, h: 0.04, n: 10000, pattern: 'dark' } },
    plant: { stems: 2, spread: 0.5, height: 0.8, tilt: 0.3, face: 0.55, leaves: 4, leafL: 0.55, leafW: 0.12, stemRad: 0.022 },
  },
  {
    name: 'Strawflower', latin: 'Xerochrysum bracteatum', family: 'Asteraceae', seed: 135, form: 'fan',
    palette: { ...LEAF, base: '#e8b83a', mid: '#f5d868', edge: '#fff2b8', deep: '#a87a1a', throat: '#d8b04a', back: '#d0a02a', backMid: '#ecc850', backEdge: '#fbeb9a', disc0: '#c89a2a', disc1: '#e8c04a', disc2: '#7a5a10' },
    head: { petals: 14, layers: 3, innerScale: 0.86, L: 0.62, width: 0.1, shape: 'cup', k: 0.45, twist: 0.3, ruf: 0.35, points: 78000, hairs: 500, rim: 1.0, tip: 0.7, center: { kind: 'disc', r: 0.06, h: 0.03, n: 5000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.45, height: 0.85, tilt: 0.25, face: 0.45, leaves: 4, leafL: 0.5, leafW: 0.08, stemRad: 0.022 },
  },
  {
    name: 'Aster', latin: 'Symphyotrichum novi-belgii', family: 'Asteraceae', seed: 136, form: 'fan',
    palette: { ...LEAF, base: '#7a5ab8', mid: '#a888d8', edge: '#e0d0f4', deep: '#3a1a6a', throat: '#d8c8f0', back: '#6a4aa8', backMid: '#9878c8', backEdge: '#d8c4ee', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#e8d060', pollen: '#c8902a' },
    head: { petals: 20, layers: 2, innerScale: 0.94, L: 0.6, width: 0.065, shape: 'flat', k: 0.1, twist: 0.25, bend: 0.1, points: 80000, hairs: 400, rim: 0.85, tip: 0.7, center: { kind: 'disc', r: 0.12, h: 0.035, n: 9000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.5, height: 0.85, tilt: 0.28, face: 0.6, leaves: 4, leafL: 0.5, leafW: 0.09, stemRad: 0.02 },
  },
  {
    name: 'Calendula', latin: 'Calendula officinalis', family: 'Asteraceae', seed: 137, form: 'fan',
    palette: { ...LEAF, base: '#e8820a', mid: '#f5a82a', edge: '#ffd070', deep: '#8a3a00', throat: '#e8a83a', back: '#c86a08', backMid: '#e89418', backEdge: '#f9c860', disc0: '#c87a10', disc1: '#e8a02a', disc2: '#6a2a00' },
    head: { petals: 10, layers: 3, innerScale: 0.86, L: 0.64, width: 0.15, shape: 'bowl', k: 0.45, twist: 0.35, ruf: 0.35, points: 80000, hairs: 500, rim: 0.95, tip: 0.6 },
    plant: { stems: 2, spread: 0.5, height: 0.7, tilt: 0.28, face: 0.4, leaves: 4, leafL: 0.45, leafW: 0.12, stemRad: 0.022 },
  },
  {
    name: 'Marguerite', latin: 'Argyranthemum frutescens', family: 'Asteraceae', seed: 138, form: 'fan',
    palette: { ...LEAF, base: '#f7f4e8', mid: '#fdfbf2', edge: '#ffffff', deep: '#d8d0b0', throat: '#f0e0a0', back: '#e9e4d2', backMid: '#f5f2e6', backEdge: '#fdfcf6', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#e8d060' },
    head: { petals: 26, layers: 1, L: 0.6, width: 0.06, shape: 'flat', k: 0.1, twist: 0.2, bend: 0.08, points: 80000, hairs: 400, rim: 0.9, tip: 0.7, center: { kind: 'disc', r: 0.13, h: 0.035, n: 10000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.5, height: 0.85, tilt: 0.28, face: 0.65, leaves: 4, leafL: 0.5, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: 'Gazania', latin: 'Gazania rigens', family: 'Asteraceae', seed: 139, form: 'fan',
    palette: { ...LEAF, base: '#e85a10', mid: '#f59a20', edge: '#ffd44a', deep: '#7a2a00', throat: '#f0c040', back: '#c8480a', backMid: '#e88318', backEdge: '#f9c038', disc0: '#4a3a1a', disc1: '#2a1e0a', disc2: '#120c04', disc3: '#8a6a1a' },
    head: { petals: 16, layers: 1, L: 0.65, width: 0.1, shape: 'flat', k: 0.12, twist: 0.25, bend: 0.1, points: 76000, hairs: 400, rim: 0.95, tip: 0.85, center: { kind: 'disc', r: 0.13, h: 0.04, n: 10000, pattern: 'dark' } },
    plant: { stems: 2, spread: 0.5, height: 0.7, tilt: 0.28, face: 0.6, leaves: 4, leafL: 0.45, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: 'African Daisy', latin: 'Osteospermum ecklonis', family: 'Asteraceae', seed: 140, form: 'fan',
    palette: { ...LEAF, base: '#6a4ab8', mid: '#9878d8', edge: '#e0d0f8', deep: '#2a1a5a', throat: '#c8b8f0', back: '#5a3aa8', backMid: '#8868c8', backEdge: '#d8c4f0', disc0: '#4a6ac8', disc1: '#2a3a8a', disc2: '#10183a', disc3: '#7a9ae0' },
    head: { petals: 18, layers: 1, L: 0.65, width: 0.1, shape: 'flat', k: 0.12, twist: 0.25, bend: 0.1, points: 76000, hairs: 400, rim: 0.9, tip: 0.7, center: { kind: 'disc', r: 0.11, h: 0.04, n: 9000, pattern: 'dark' } },
    plant: { stems: 2, spread: 0.5, height: 0.75, tilt: 0.28, face: 0.6, leaves: 4, leafL: 0.5, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: 'Teddy Bear Sunflower', latin: 'Helianthus annuus', family: 'Asteraceae', seed: 141, form: 'fan',
    palette: { ...LEAF, base: '#d89a12', mid: '#f0c02a', edge: '#ffe88a', deep: '#8a5a00', throat: '#e8b83a', back: '#c08a0a', backMid: '#e0ac1a', backEdge: '#f9dc6a', disc0: '#c89a2a', disc1: '#e8c04a', disc2: '#6a4a10' },
    head: { petals: 24, layers: 4, innerScale: 0.86, L: 0.65, width: 0.12, shape: 'cup', k: 0.4, twist: 0.3, ruf: 0.4, points: 96000, hairs: 600, rim: 0.95, tip: 0.6 },
    plant: { stems: 1, spread: 0.3, height: 0.8, tilt: 0.2, face: 0.45, leaves: 4, leafL: 0.55, leafW: 0.16, stemRad: 0.04 },
  },
  {
    name: "White Rose 'Polar Star'", latin: "Rosa 'Polar Star'", family: 'Rosaceae', seed: 142, form: 'fan',
    palette: { ...LEAF, base: '#f2eee0', mid: '#faf7ee', edge: '#ffffff', deep: '#d8d0b4', throat: '#e8dcae', back: '#e8e4d4', backMid: '#f2efe4', backEdge: '#fcfaf4', stamen: '#e8cc6a', pollen: '#c8902a' },
    head: { petals: 5, layers: 6, innerScale: 0.82, spiral: 2.39996, L: 0.96, width: 0.5, shape: 'bowl', phi0: 0.5, a1: 0.5, a2: 0.5, k: 0.9, twist: 0.8, bend: 0.1, upright: 0.72, wA: 0.85, wB: 0.5, ruf: 0.1, points: 106000, hairs: 800, rim: 0.9, tip: 0.5, innerDark: 0.08 },
    plant: { stems: 1, spread: 0.5, height: 0.95, tilt: 0.3, face: 0.3, leaves: 4, leafL: 0.65, leafW: 0.16, stemRad: 0.028 },
  },
  {
    name: "Yellow Rose 'Golden Celebration'", latin: "Rosa 'Golden Celebration'", family: 'Rosaceae', seed: 143, form: 'fan',
    palette: { ...LEAF, base: '#e8b81a', mid: '#f5d44a', edge: '#fff0a8', deep: '#a87a00', throat: '#e8c860', back: '#c89a10', backMid: '#e8c02a', backEdge: '#f9e07a', stamen: '#e8cc6a', pollen: '#c8902a' },
    head: { petals: 5, layers: 7, innerScale: 0.82, spiral: 2.39996, L: 0.98, width: 0.5, shape: 'bowl', phi0: 0.5, a1: 0.5, a2: 0.5, k: 0.9, twist: 0.8, bend: 0.1, upright: 0.72, wA: 0.85, wB: 0.5, ruf: 0.1, points: 110000, hairs: 900, rim: 0.9, tip: 0.5, innerDark: 0.1 },
    plant: { stems: 1, spread: 0.5, height: 0.95, tilt: 0.3, face: 0.3, leaves: 4, leafL: 0.65, leafW: 0.16, stemRad: 0.028 },
  },
  {
    name: "Purple Rose 'Rhapsody in Blue'", latin: "Rosa 'Rhapsody in Blue'", family: 'Rosaceae', seed: 144, form: 'fan',
    palette: { ...LEAF, base: '#5a2a8a', mid: '#8a5ab8', edge: '#d8c4f0', deep: '#2a0a4a', throat: '#a888c8', back: '#4a1e78', backMid: '#7a4aa8', backEdge: '#c8b0e0', stamen: '#e8cc6a', pollen: '#c8902a' },
    head: { petals: 5, layers: 6, innerScale: 0.82, spiral: 2.39996, L: 0.95, width: 0.49, shape: 'bowl', phi0: 0.5, a1: 0.5, a2: 0.5, k: 0.9, twist: 0.8, bend: 0.1, upright: 0.72, wA: 0.85, wB: 0.5, ruf: 0.1, points: 106000, hairs: 850, rim: 0.9, tip: 0.55, innerDark: 0.12 },
    plant: { stems: 1, spread: 0.5, height: 0.95, tilt: 0.3, face: 0.3, leaves: 4, leafL: 0.65, leafW: 0.16, stemRad: 0.028 },
  },
  {
    name: 'Wild Rose', latin: 'Rosa canina', family: 'Rosaceae', seed: 145, form: 'fan',
    palette: { ...LEAF, base: '#f2a8be', mid: '#fad0dc', edge: '#fff4f6', deep: '#d07894', throat: '#f8e8b8', back: '#e898b0', backMid: '#f6c0d0', backEdge: '#fdeef2', stamen: '#e8cc6a', pollen: '#c8902a', disc0: '#e8c84a', disc1: '#f5dd7a', disc2: '#8a6a1a' },
    head: { petals: 5, layers: 1, L: 0.75, width: 0.38, shape: 'open', phi0: 0.55, a1: 0.4, a2: 0.35, k: 0.25, twist: 0.4, bend: 0.2, wA: 0.85, wB: 0.55, points: 84000, hairs: 500, rim: 0.9, tip: 0.4, center: { kind: 'disc', r: 0.08, h: 0.03, n: 6000, pattern: 'disc' }, stamens: { count: 22, len: 0.28, spread: 0.5, anther: 0.02, n: 60 } },
    plant: { stems: 2, spread: 0.55, height: 0.9, tilt: 0.35, face: 0.5, leaves: 4, leafL: 0.6, leafW: 0.14, stemRad: 0.024 },
  },
  {
    name: "Sarah Bernhardt Peony", latin: "Paeonia 'Sarah Bernhardt'", family: 'Paeoniaceae', seed: 146, form: 'fan',
    palette: { ...LEAF, base: '#e88aa4', mid: '#f5bcc8', edge: '#fff0f0', deep: '#a84a68', throat: '#f8d8c0', back: '#d87a94', backMid: '#f0aebc', backEdge: '#fbe0e4', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 8, layers: 5, innerScale: 0.85, L: 0.85, width: 0.28, shape: 'bowl', k: 0.5, twist: 0.5, ruf: 0.35, points: 102000, hairs: 900, rim: 0.95, tip: 0.55, innerDark: 0.12 },
    plant: { stems: 1, spread: 0.5, height: 0.9, tilt: 0.28, face: 0.32, leaves: 4, leafL: 0.7, leafW: 0.18, stemRad: 0.03 },
  },
  {
    name: 'Bowl of Beauty Peony', latin: "Paeonia 'Bowl of Beauty'", family: 'Paeoniaceae', seed: 147, form: 'fan',
    palette: { ...LEAF, base: '#e87a9a', mid: '#f5b0c0', edge: '#ffe8ee', deep: '#a84060', throat: '#f0d060', back: '#d86a8a', backMid: '#f0a0b4', backEdge: '#fbd8e0', disc0: '#e8c83a', disc1: '#f7dd6a', disc2: '#8a6a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 7, layers: 3, innerScale: 0.9, L: 0.88, width: 0.3, shape: 'bowl', k: 0.5, twist: 0.45, ruf: 0.3, points: 98000, hairs: 800, rim: 0.95, tip: 0.5, center: { kind: 'disc', r: 0.14, h: 0.05, n: 10000, pattern: 'disc' } },
    plant: { stems: 1, spread: 0.5, height: 0.9, tilt: 0.28, face: 0.38, leaves: 4, leafL: 0.7, leafW: 0.18, stemRad: 0.03 },
  },
  {
    name: 'White Peony', latin: "Paeonia lactiflora 'Duchesse de Nemours'", family: 'Paeoniaceae', seed: 148, form: 'fan',
    palette: { ...LEAF, base: '#f4f0e2', mid: '#fbf8ef', edge: '#ffffff', deep: '#d8d0b4', throat: '#efe4b8', back: '#e8e4d4', backMid: '#f4f1e6', backEdge: '#fdfbf4', stamen: '#e8cc6a', pollen: '#c8902a' },
    head: { petals: 8, layers: 5, innerScale: 0.85, L: 0.85, width: 0.29, shape: 'bowl', k: 0.5, twist: 0.5, ruf: 0.32, points: 102000, hairs: 900, rim: 0.9, tip: 0.5, innerDark: 0.06 },
    plant: { stems: 1, spread: 0.5, height: 0.9, tilt: 0.28, face: 0.32, leaves: 4, leafL: 0.7, leafW: 0.18, stemRad: 0.03 },
  },
  {
    name: 'Orange Ranunculus', latin: 'Ranunculus asiaticus', family: 'Ranunculaceae', seed: 149, form: 'fan',
    palette: { ...LEAF, base: '#e86a1a', mid: '#f5a04a', edge: '#ffe0b0', deep: '#8a2a00', throat: '#e8c060', back: '#d05810', backMid: '#ef8a38', backEdge: '#fbd0a0', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 7, layers: 5, innerScale: 0.8, spiral: 0.5, L: 0.7, width: 0.25, shape: 'cup', k: 0.6, twist: 0.6, ruf: 0.12, points: 92000, hairs: 700, rim: 0.9, tip: 0.45, innerDark: 0.15 },
    plant: { stems: 2, spread: 0.45, height: 0.75, tilt: 0.28, face: 0.35, leaves: 4, leafL: 0.5, leafW: 0.12, stemRad: 0.022 },
  },
  {
    name: 'White Ranunculus', latin: 'Ranunculus asiaticus', family: 'Ranunculaceae', seed: 150, form: 'fan',
    palette: { ...LEAF, base: '#f4f0e4', mid: '#fbf8f0', edge: '#ffffff', deep: '#d6cfb6', throat: '#e8dcb0', back: '#e8e4d6', backMid: '#f4f1e8', backEdge: '#fdfcf6', disc0: '#c8b86a', disc1: '#e8d88a', disc2: '#7a6a2a' },
    head: { petals: 7, layers: 5, innerScale: 0.8, spiral: 0.5, L: 0.7, width: 0.25, shape: 'cup', k: 0.6, twist: 0.6, ruf: 0.12, points: 92000, hairs: 700, rim: 0.9, tip: 0.45, center: { kind: 'disc', r: 0.05, h: 0.02, n: 3000, pattern: 'dark' }, innerDark: 0.06 },
    plant: { stems: 2, spread: 0.45, height: 0.75, tilt: 0.28, face: 0.35, leaves: 4, leafL: 0.5, leafW: 0.12, stemRad: 0.022 },
  },
  {
    name: 'Anemone coronaria', latin: 'Anemone coronaria', family: 'Ranunculaceae', seed: 151, form: 'fan',
    palette: { ...LEAF, base: '#c81a2a', mid: '#e84a52', edge: '#ffb0a8', deep: '#5a020c', throat: '#e8d04a', back: '#a81222', backMid: '#d83a42', backEdge: '#f59a92', disc0: '#1a1014', disc1: '#2a1c20', disc2: '#060404', stamen: '#2a1a20', pollen: '#3a2a20' },
    head: { petals: 8, layers: 1, L: 0.78, width: 0.27, shape: 'open', phi0: 0.55, a1: 0.5, a2: 0.45, k: 0.2, twist: 0.4, bend: 0.2, points: 84000, hairs: 500, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.14, h: 0.04, n: 10000, pattern: 'dark' }, stamens: { count: 26, len: 0.24, spread: 0.55, anther: 0.025, n: 60 } },
    plant: { stems: 2, spread: 0.5, height: 0.7, tilt: 0.3, face: 0.55, leaves: 4, leafL: 0.45, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: "Anemone 'Whirlwind'", latin: "Anemone 'Whirlwind'", family: 'Ranunculaceae', seed: 152, form: 'fan',
    palette: { ...LEAF, base: '#f4f0e4', mid: '#fbf8f0', edge: '#ffffff', deep: '#d6cfb6', throat: '#e8dcb0', back: '#e8e4d6', backMid: '#f4f1e8', backEdge: '#fdfcf6', disc0: '#d8c86a', disc1: '#e8d88a', disc2: '#7a6a2a', disc3: '#a8984a' },
    head: { petals: 8, layers: 3, innerScale: 0.84, L: 0.8, width: 0.28, shape: 'bowl', k: 0.35, twist: 0.5, ruf: 0.25, points: 92000, hairs: 700, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.1, h: 0.03, n: 7000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.5, height: 0.75, tilt: 0.3, face: 0.5, leaves: 4, leafL: 0.45, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: 'California Poppy', latin: 'Eschscholzia californica', family: 'Papaveraceae', seed: 153, form: 'fan',
    palette: { ...LEAF, base: '#e8900a', mid: '#f7b83a', edge: '#ffe08a', deep: '#a85600', throat: '#f0d050', back: '#d07808', backMid: '#e8a020', backEdge: '#fbd470', disc0: '#e8c83a', disc1: '#f7dd6a', disc2: '#8a6a10', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 4, layers: 1, L: 0.75, width: 0.38, shape: 'bowl', phi0: 0.5, a1: 0.55, a2: 0.55, k: 0.4, ruf: 0.45, fr: 28, twist: 0.6, bend: 0.3, points: 62000, hairs: 500, rim: 0.95, tip: 0.7, center: { kind: 'disc', r: 0.1, h: 0.03, n: 7000, pattern: 'disc' }, stamens: { count: 16, len: 0.22, spread: 0.45, anther: 0.025, n: 60 } },
    plant: { stems: 2, spread: 0.5, height: 0.62, tilt: 0.3, face: 0.5, leaves: 3, leafL: 0.5, leafW: 0.1, stemRad: 0.016 },
  },
  {
    name: 'Iceland Poppy', latin: 'Papaver nudicaule', family: 'Papaveraceae', seed: 154, form: 'fan',
    palette: { ...LEAF, base: '#f2c08a', mid: '#f8d8b0', edge: '#fff0dc', deep: '#c08a5a', throat: '#f0d86a', back: '#e8b078', backMid: '#f5cca0', backEdge: '#fbe8cc', disc0: '#e8c83a', disc1: '#f7dd6a', disc2: '#8a6a10', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 5, layers: 1, L: 0.8, width: 0.34, shape: 'bowl', phi0: 0.45, a1: 0.55, a2: 0.6, k: 0.4, ruf: 0.5, fr: 30, twist: 0.7, bend: 0.3, points: 62000, hairs: 500, rim: 0.95, tip: 0.7, center: { kind: 'disc', r: 0.09, h: 0.03, n: 6000, pattern: 'disc' }, stamens: { count: 16, len: 0.22, spread: 0.45, anther: 0.025, n: 60 } },
    plant: { stems: 1, spread: 0.5, height: 0.65, tilt: 0.3, face: 0.5, leaves: 3, leafL: 0.55, leafW: 0.1, stemRad: 0.018 },
  },
  {
    name: 'Oriental Poppy', latin: 'Papaver orientale', family: 'Papaveraceae', seed: 155, form: 'fan',
    palette: { ...LEAF, base: '#d81a1e', mid: '#f0403a', edge: '#ff9a80', deep: '#5a0206', throat: '#2a0a08', back: '#b81218', backMid: '#e03030', backEdge: '#f57a68', disc0: '#201418', disc1: '#2e2024', disc2: '#080506', stamen: '#2a1a20', pollen: '#3a2a20' },
    head: { petals: 6, layers: 1, L: 0.95, width: 0.4, shape: 'bowl', phi0: 0.45, a1: 0.55, a2: 0.6, k: 0.42, ruf: 0.45, fr: 32, twist: 0.7, bend: 0.3, points: 68000, hairs: 600, rim: 0.9, tip: 0.65, center: { kind: 'disc', r: 0.14, h: 0.04, n: 10000, pattern: 'dark' }, stamens: { count: 24, len: 0.3, spread: 0.5, anther: 0.025, n: 70 } },
    plant: { stems: 1, spread: 0.5, height: 0.85, tilt: 0.3, face: 0.45, leaves: 4, leafL: 0.7, leafW: 0.14, stemRad: 0.028 },
  },
  {
    name: 'Water Lily', latin: 'Nymphaea odorata', family: 'Nymphaeaceae', seed: 156, form: 'fan',
    palette: { ...LEAF, base: '#f4ecdc', mid: '#fbf6ea', edge: '#ffffff', deep: '#d8ccb0', throat: '#f0dc8a', back: '#e8e0ce', backMid: '#f5efe2', backEdge: '#fdfbf4', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 12, layers: 4, innerScale: 0.86, L: 0.72, width: 0.16, shape: 'flat', phi0: 1.2, a1: 0.25, a2: 0.25, k: 0.18, twist: 0.25, bend: 0.1, points: 66000, hairs: 500, rim: 0.9, tip: 0.6, center: { kind: 'disc', r: 0.12, h: 0.035, n: 9000, pattern: 'disc' } },
    plant: { stems: 1, spread: 0.55, height: 0.6, tilt: 0.3, face: 0.7, leaves: 3, leafL: 0.9, leafW: 0.34, stemRad: 0.03, leafPoints: 5600 },
  },
  {
    name: 'White Magnolia', latin: 'Magnolia denudata', family: 'Magnoliaceae', seed: 157, form: 'fan',
    palette: { ...LEAF, base: '#f6f1e2', mid: '#fcf8ee', edge: '#ffffff', deep: '#d8cba8', throat: '#e8d8a0', back: '#eae4d2', backMid: '#f5f1e2', backEdge: '#fdfbf4', disc0: '#c8a83a', disc1: '#e8c85a', disc2: '#7a5a12', stamen: '#e8cc6a', pollen: '#c8902a' },
    head: { petals: 6, layers: 2, innerScale: 0.9, L: 0.95, width: 0.28, shape: 'upright', phi0: 0.25, a1: 0.35, a2: 0.4, k: 0.4, twist: 0.35, bend: 0.2, points: 90000, hairs: 700, rim: 0.85, tip: 0.5, center: { kind: 'cone', r: 0.1, h: 0.12, n: 7000, dome: 0.6 } },
    plant: { stems: 1, spread: 0.3, height: 0.9, tilt: 0.25, face: 0.3, leaves: 3, leafL: 1.0, leafW: 0.2, stemRad: 0.04 },
  },
  {
    name: 'Saucer Magnolia', latin: 'Magnolia × soulangeana', family: 'Magnoliaceae', seed: 158, form: 'fan',
    palette: { ...LEAF, base: '#f0b8cc', mid: '#f8dce6', edge: '#fff6f8', deep: '#d08aa8', throat: '#f6e4c0', back: '#d88aa8', backMid: '#f0bcd0', backEdge: '#fbe4ec', disc0: '#c8a83a', disc1: '#e8c85a', disc2: '#7a5a12' },
    head: { petals: 6, layers: 2, innerScale: 0.9, L: 0.95, width: 0.29, shape: 'upright', phi0: 0.25, a1: 0.35, a2: 0.4, k: 0.42, twist: 0.35, bend: 0.2, points: 90000, hairs: 700, rim: 0.9, tip: 0.5, innerDark: 0.1, center: { kind: 'cone', r: 0.1, h: 0.12, n: 7000, dome: 0.6 } },
    plant: { stems: 1, spread: 0.3, height: 0.9, tilt: 0.25, face: 0.3, leaves: 3, leafL: 1.0, leafW: 0.2, stemRad: 0.04 },
  },
  {
    name: 'Camellia', latin: 'Camellia japonica', family: 'Theaceae', seed: 159, form: 'fan',
    palette: { ...LEAF, base: '#d82a4a', mid: '#ef6a80', edge: '#ffc8d0', deep: '#7a0a24', throat: '#f0c84a', back: '#b81a3a', backMid: '#e04e68', backEdge: '#f9aebc', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 6, layers: 4, innerScale: 0.88, L: 0.8, width: 0.3, shape: 'bowl', k: 0.5, twist: 0.5, ruf: 0.2, points: 96000, hairs: 700, rim: 0.9, tip: 0.5, innerDark: 0.12, center: { kind: 'disc', r: 0.08, h: 0.04, n: 6000, pattern: 'disc' } },
    plant: { stems: 1, spread: 0.3, height: 0.85, tilt: 0.25, face: 0.4, leaves: 4, leafL: 0.7, leafW: 0.16, stemRad: 0.03 },
  },
  {
    name: 'Cattleya Orchid', latin: 'Cattleya labiata', family: 'Orchidaceae', seed: 160, form: 'orchid',
    palette: { ...LEAF, base: '#e8a0c0', mid: '#f5c8da', edge: '#fff0f4', deep: '#c06a90', throat: '#f8e8a8', back: '#d88aac', backMid: '#f0b8cc', backEdge: '#fbe4ec', stamen: '#f4e9a8', pollen: '#e8c24a', lipBase: '#8a1a5a', lipMid: '#c83a7a', lipEdge: '#f7b0c8', lipBack: '#6a0a42' },
    orchid: { L: 1.0, sepalL: 0.68, sepalW: 0.3, petalL: 0.76, petalW: 0.44, lipL: 0.68, lipW: 0.56, lipShape: 'bowl', lipCup: 0.9, lipBase: '#8a1a5a', lipMid: '#c83a7a', lipEdge: '#f7b0c8', lipBack: '#6a0a42', up: 0.5, spread: 0.9 },
    plant: { height: 0.9, leaves: 2, leafL: 0.8, leafW: 0.2, stemRad: 0.03 },
  },
  {
    name: 'Paphiopedilum', latin: 'Paphiopedilum insigne', family: 'Orchidaceae', seed: 161, form: 'orchid',
    palette: { ...LEAF, base: '#9aa84a', mid: '#c8d088', edge: '#f0f0d0', deep: '#5a6a2a', throat: '#e8e0a0', back: '#8a9840', backMid: '#b8c078', backEdge: '#e8e8c8', stamen: '#f4e9a8', pollen: '#e8c24a', lipBase: '#8a5a1a', lipMid: '#c88a3a', lipEdge: '#f0d0a0', lipBack: '#6a3a0a' },
    orchid: { L: 0.95, sepalL: 0.76, sepalW: 0.34, petalL: 0.6, petalW: 0.22, lipL: 0.7, lipW: 0.6, lipShape: 'bowl', lipCup: 1.1, lipBase: '#8a5a1a', lipMid: '#c88a3a', lipEdge: '#f0d0a0', lipBack: '#6a3a0a', up: 0.45, spread: 0.85, sepPhi2: 0.5 },
    plant: { height: 0.8, leaves: 3, leafL: 0.8, leafW: 0.22, stemRad: 0.03 },
  },
  {
    name: 'Dendrobium', latin: 'Dendrobium nobile', family: 'Orchidaceae', seed: 162, form: 'orchid',
    palette: { ...LEAF, base: '#e8e0f4', mid: '#f6f2fa', edge: '#ffffff', deep: '#c0b0d8', throat: '#f0d858', back: '#dcd0ec', backMid: '#efe8f8', backEdge: '#fdfbfe', stamen: '#f4e9a8', pollen: '#e8c24a', lipBase: '#6a1a5a', lipMid: '#a83a8a', lipEdge: '#e8a0d0', lipBack: '#4a0a3a' },
    orchid: { L: 0.88, sepalL: 0.55, sepalW: 0.22, petalL: 0.66, petalW: 0.24, lipL: 0.42, lipW: 0.32, lipShape: 'bowl', lipCup: 0.9, lipBase: '#6a1a5a', lipMid: '#a83a8a', lipEdge: '#e8a0d0', lipBack: '#4a0a3a', up: 0.55, spread: 0.8 },
    plant: { height: 0.85, leaves: 3, leafL: 0.6, leafW: 0.12, stemRad: 0.022 },
  },
  {
    name: 'Cymbidium', latin: 'Cymbidium goeringii', family: 'Orchidaceae', seed: 163, form: 'orchid',
    palette: { ...LEAF, base: '#d8d8a8', mid: '#eeeec8', edge: '#fbfbe8', deep: '#a8a870', throat: '#f0e8b8', back: '#c8c898', backMid: '#e4e4b8', backEdge: '#f6f6de', stamen: '#f4e9a8', pollen: '#e8c24a', lipBase: '#6a2a3a', lipMid: '#a84a5a', lipEdge: '#e8a8a8', lipBack: '#4a1a28' },
    orchid: { L: 0.95, sepalL: 0.72, sepalW: 0.3, petalL: 0.78, petalW: 0.34, lipL: 0.5, lipW: 0.36, lipShape: 'bowl', lipCup: 0.85, lipBase: '#6a2a3a', lipMid: '#a84a5a', lipEdge: '#e8a8a8', lipBack: '#4a1a28', up: 0.5, spread: 0.85 },
    plant: { height: 0.9, leaves: 3, leafL: 0.9, leafW: 0.1, stemRad: 0.022 },
  },
  {
    name: 'Oncidium', latin: 'Oncidium flexuosum', family: 'Orchidaceae', seed: 164, form: 'orchid',
    palette: { ...LEAF, base: '#f2d84a', mid: '#fae878', edge: '#fff6b8', deep: '#c8a01a', throat: '#f0c030', back: '#e8cc3a', backMid: '#f7e068', backEdge: '#fff2a8', stamen: '#f4e9a8', pollen: '#e8c24a', lipBase: '#8a5a1a', lipMid: '#c88a3a', lipEdge: '#f0d0a0', lipBack: '#6a3a0a' },
    orchid: { L: 0.9, sepalL: 0.5, sepalW: 0.22, petalL: 0.64, petalW: 0.32, lipL: 0.45, lipW: 0.35, lipShape: 'bowl', lipCup: 0.8, lipBase: '#8a5a1a', lipMid: '#c88a3a', lipEdge: '#f0d0a0', lipBack: '#6a3a0a', up: 0.5, spread: 0.85 },
    plant: { height: 0.85, leaves: 2, leafL: 0.7, leafW: 0.1, stemRad: 0.02 },
  },
  {
    name: 'Siberian Iris', latin: 'Iris sibirica', family: 'Iridaceae', seed: 165, form: 'iris',
    palette: { ...LEAF, base: '#3a4ab8', mid: '#6a7ad8', edge: '#c8d4f8', deep: '#1a1e5a', fallBase: '#2a3a9a', fallMid: '#4a5ab8', fallEdge: '#98a8e8', fallBack: '#1a2a7a', fallBackEdge: '#7a8ad0', beard: '#e8e8b0', throat: '#c8d0f0', back: '#2a3a9a', backMid: '#5a6ac0', backEdge: '#b0c0ec', stamen: '#e8d06a', pollen: '#c8942a' },
    head: { L: 0.85 },
    plant: { height: 0.9, leaves: 5, leafL: 0.9, leafW: 0.07, stemRad: 0.024, leafPoints: 4600 },
  },
  {
    name: 'Japanese Iris', latin: 'Iris ensata', family: 'Iridaceae', seed: 166, form: 'iris',
    palette: { ...LEAF, base: '#6a3a8a', mid: '#a878c8', edge: '#f0e0f8', deep: '#3a1a5a', fallBase: '#8a5aa8', fallMid: '#b890d0', fallEdge: '#f8ecff', fallBack: '#7a4a98', fallBackEdge: '#e8d0f0', beard: '#f0d860', throat: '#f0e8b0', back: '#5a2a7a', backMid: '#9a68b8', backEdge: '#e0c8f0' },
    head: { L: 1.0 },
    plant: { height: 0.85, leaves: 5, leafL: 0.95, leafW: 0.08, stemRad: 0.024, leafPoints: 4600 },
  },
  {
    name: 'Petunia', latin: 'Petunia × atkinsiana', family: 'Solanaceae', seed: 167, form: 'trumpet',
    palette: { ...LEAF, base: '#c82a8a', mid: '#e86ab8', edge: '#ffd0ea', deep: '#6a0a4a', throat: '#f8f0a0', back: '#a81a72', backMid: '#d850a0', backEdge: '#f7b0d8', stamen: '#e8e0b0', pollen: '#d8c47a' },
    trumpet: { L: 0.95, rBase: 0.04, rRim: 0.55, flare: 2.4, lobes: 5, lobeAmp: 0.04, n: 70000, up: 0.35, rimHairs: 300 },
    plant: { height: 0.8, leaves: 4, buds: 1, leafL: 0.55, leafW: 0.16, stemRad: 0.02 },
  },
  {
    name: 'Moonflower', latin: 'Ipomoea alba', family: 'Convolvulaceae', seed: 168, form: 'trumpet',
    palette: { ...LEAF, base: '#f6f4e8', mid: '#fdfbf4', edge: '#ffffff', deep: '#d8d0b8', throat: '#e8e8c8', back: '#e9e6d8', backMid: '#f6f4ea', backEdge: '#fefdfa', stamen: '#f0e8b8', pollen: '#d8c47a' },
    trumpet: { L: 1.05, rBase: 0.035, rRim: 0.62, flare: 2.6, lobes: 5, lobeAmp: 0.05, n: 74000, up: 0.32 },
    plant: { height: 0.95, leaves: 4, buds: 1, leafL: 0.8, leafW: 0.2, stemRad: 0.022 },
  },
  {
    name: 'Daffodil', latin: 'Narcissus pseudonarcissus', family: 'Amaryllidaceae', seed: 169, form: 'fan',
    palette: { ...LEAF, base: '#f0d030', mid: '#f8e05a', edge: '#fff4b0', deep: '#c89a10', throat: '#f0b81a', back: '#e8c42a', backMid: '#f5d84a', backEdge: '#fdf0a0', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 6, layers: 1, L: 0.78, width: 0.15, shape: 'flat', phi0: 1.3, a1: 0.15, a2: 0.2, k: 0.1, twist: 0.2, bend: 0.12, points: 64000, hairs: 400, rim: 0.85, tip: 0.6, corona: { len: 0.38, rBase: 0.05, rRim: 0.27, flare: 1.3, lobes: 16, n: 14000, pal: { base: '#f0b81a', mid: '#f7d03a', edge: '#fff0a0', throat: '#d89a10', back: '#d8a012', backMid: '#f0c02a', backEdge: '#fbe080' } } },
    plant: { stems: 2, spread: 0.5, height: 0.8, tilt: 0.28, face: 0.6, leaves: 4, leafL: 0.8, leafW: 0.1, stemRad: 0.026 },
  },
  {
    name: "Narcissus 'Thalia'", latin: "Narcissus triandrus 'Thalia'", family: 'Amaryllidaceae', seed: 170, form: 'fan',
    palette: { ...LEAF, base: '#f6f3e8', mid: '#fdfbf4', edge: '#ffffff', deep: '#d8d0b8', throat: '#f0e8c8', back: '#eae6d8', backMid: '#f5f2e8', backEdge: '#fdfcf8', stamen: '#f0dc82', pollen: '#d5a02e' },
    head: { petals: 6, layers: 1, L: 0.68, width: 0.16, shape: 'flat', phi0: 1.3, a1: 0.15, a2: 0.2, k: 0.1, twist: 0.2, bend: 0.12, points: 62000, hairs: 350, rim: 0.85, tip: 0.6, corona: { len: 0.32, rBase: 0.05, rRim: 0.25, flare: 1.3, lobes: 12, n: 10000, pal: { base: '#f2ecc8', mid: '#faf5dc', edge: '#fffdf0', throat: '#e8d878', back: '#e8e2c8', backMid: '#f5f0dc', backEdge: '#fdfbf2' } } },
    plant: { stems: 2, spread: 0.5, height: 0.8, tilt: 0.28, face: 0.55, leaves: 4, leafL: 0.75, leafW: 0.09, stemRad: 0.024 },
  },
  {
    name: "Calla 'Black Star'", latin: "Zantedeschia 'Black Star'", family: 'Araceae', seed: 171, form: 'calla',
    palette: { ...LEAF, base: '#2a0a1a', mid: '#4a1630', edge: '#8a3a5a', deep: '#120408', throat: '#1a040c', back: '#230816', backMid: '#3d1026', backEdge: '#6d2a44', spadix: '#e8c84a', spadix2: '#f7e08a', stamen: '#d8b84a', pollen: '#a8842a' },
    calla: { L: 1.1, rRim: 0.32, span: 4.7, n: 38000 },
    plant: { height: 1.0, leaves: 3, leafL: 0.9, leafW: 0.22, stemRad: 0.036, leafPoints: 5600 },
  },
  {
    name: 'Daylily', latin: 'Hemerocallis fulva', family: 'Asphodelaceae', seed: 172, form: 'fan',
    palette: { ...LEAF, base: '#d86a14', mid: '#f09a34', edge: '#ffd090', deep: '#7a2a00', throat: '#e8b04a', back: '#b8580e', backMid: '#db8428', backEdge: '#f5b86e', stamen: '#e8c860', pollen: '#c8902a' },
    head: { petals: 6, layers: 2, innerScale: 0.84, L: 1.0, width: 0.18, shape: 'recurved', points: 82000, hairs: 1500, tip: 0.5, rim: 0.8, vein: 0.15, stamens: { count: 7, len: 0.62, spread: 0.34, anther: 0.05, pistil: true, pistilLen: 0.76, n: 220 } },
    plant: { stems: 2, spread: 0.5, height: 0.95, tilt: 0.3, face: 0.3, leaves: 5, leafL: 0.9, leafW: 0.09, stemRad: 0.026 },
  },
  {
    name: 'Campanula', latin: 'Campanula medium', family: 'Campanulaceae', seed: 173, form: 'spike',
    palette: { ...LEAF, base: '#6a4ab8', mid: '#9878d8', edge: '#e0d0f4', deep: '#2a1a5a', throat: '#d8c8f0', back: '#5a3aa8', backMid: '#8868c8', backEdge: '#d8c4f0', stamen: '#e8e0b0', pollen: '#c8b46a' },
    spike: { kind: 'bell', count: 8, size: 0.3, from: 0.45, to: 0.98, taper: 0.4, oneSided: true, sideAz: 0.1, hang: true },
    floret: { points: 2800, hairs: 200 },
    plant: { height: 0.95, leaves: 4, leafL: 0.7, leafW: 0.16, stemRad: 0.026, leafPoints: 4400 },
  },
  {
    name: 'Snapdragon', latin: 'Antirrhinum majus', family: 'Plantaginaceae', seed: 174, form: 'spike',
    palette: { ...LEAF, base: '#c82a6a', mid: '#e86a9a', edge: '#ffd0e0', deep: '#6a0a32', throat: '#f8e8b0', back: '#a81a58', backMid: '#d85088', backEdge: '#f7b0cc', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'lipped', count: 16, size: 0.17, from: 0.34, to: 0.97, taper: 0.5, oneSided: false },
    floret: { petals: 4, points: 1800, hairs: 140, shape: 'open', width: 0.34, k: 0.35, rim: 0.9, tip: 0.5, throat: 0.5 },
    plant: { height: 1.0, leaves: 4, leafL: 0.55, leafW: 0.12, stemRad: 0.026, leafPoints: 4000 },
  },
  {
    name: 'Lupine', latin: 'Lupinus polyphyllus', family: 'Fabaceae', seed: 175, form: 'spike',
    palette: { ...LEAF, base: '#3a3a9a', mid: '#5a5ac0', edge: '#c0c0f0', deep: '#14144a', throat: '#a8a8e0', back: '#2a2a84', backMid: '#4a4ab0', backEdge: '#a8a8e0', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'pea', count: 22, size: 0.14, from: 0.34, to: 0.97, taper: 0.5, oneSided: false },
    floret: { petals: 5, points: 1400, hairs: 120, shape: 'upright', width: 0.3, k: 0.4, rim: 0.9, tip: 0.5 },
    plant: { height: 1.05, leaves: 5, leafL: 0.5, leafW: 0.14, stemRad: 0.026, leafPoints: 3800 },
  },
  {
    name: 'Delphinium', latin: 'Delphinium elatum', family: 'Ranunculaceae', seed: 176, form: 'spike',
    palette: { ...LEAF, base: '#2a4ab8', mid: '#5a7ad8', edge: '#c8d8f8', deep: '#0a1a5a', throat: '#a8c0f0', back: '#1a3a9a', backMid: '#4a68c0', backEdge: '#b0c4ee', stamen: '#e8e0b0', pollen: '#c8c07a' },
    spike: { kind: 'lipped', count: 18, size: 0.16, from: 0.38, to: 0.98, taper: 0.55, oneSided: false },
    floret: { petals: 4, points: 1700, hairs: 140, shape: 'open', width: 0.32, k: 0.3, rim: 0.9, tip: 0.5 },
    plant: { height: 1.1, leaves: 4, leafL: 0.45, leafW: 0.12, stemRad: 0.022, leafPoints: 3800 },
  },
  {
    name: 'Gladiolus', latin: 'Gladiolus communis', family: 'Iridaceae', seed: 177, form: 'spike',
    palette: { ...LEAF, base: '#e0506a', mid: '#f590a0', edge: '#ffd8e0', deep: '#7a1a2a', throat: '#f8e8b0', back: '#c83a54', backMid: '#e87890', backEdge: '#fbc0cc', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'star', count: 12, size: 0.27, from: 0.34, to: 0.98, taper: 0.5, oneSided: true, sideAz: 0.15 },
    floret: { petals: 6, layers: 1, points: 3000, hairs: 160, shape: 'open', width: 0.28, k: 0.25, rim: 0.9, tip: 0.5 },
    plant: { height: 1.05, leaves: 4, leafL: 0.8, leafW: 0.08, stemRad: 0.026, leafPoints: 4200 },
  },
  {
    name: 'Hyacinth', latin: 'Hyacinthus orientalis', family: 'Asparagaceae', seed: 178, form: 'spike',
    palette: { ...LEAF, base: '#8a3ab8', mid: '#b86ad8', edge: '#e8c8f4', deep: '#4a0a6a', throat: '#d8b0e8', back: '#7a2aa8', backMid: '#a85ac8', backEdge: '#dcb8ec', stamen: '#e8d88a', pollen: '#c8a03a' },
    spike: { kind: 'star', count: 22, size: 0.15, from: 0.35, to: 0.98, taper: 0.35, oneSided: false },
    floret: { petals: 6, layers: 1, points: 900, hairs: 80, shape: 'open', width: 0.34, k: 0.2, rim: 0.9, tip: 0.5 },
    plant: { height: 0.8, leaves: 3, leafL: 0.8, leafW: 0.09, stemRad: 0.03, leafPoints: 4200 },
  },
  {
    name: 'Lilac', latin: 'Syringa vulgaris', family: 'Oleaceae', seed: 179, form: 'umbel',
    palette: { ...LEAF, base: '#9a7ac8', mid: '#b89ae0', edge: '#e8d8f8', deep: '#5a3a8a', throat: '#d8c8f0', back: '#8a6ab8', backMid: '#a88ad0', backEdge: '#dcc8f0', stamen: '#e8e0b0', pollen: '#c8c07a' },
    umbel: { count: 96, r: 0.28, size: 0.11, shape: 'cone' },
    floret: { petals: 4, layers: 1, points: 520, hairs: 40, shape: 'open', width: 0.38, k: 0.2, rim: 0.9, tip: 0.5 },
    plant: { height: 1.0, leaves: 4, leafL: 0.45, leafW: 0.12, stemRad: 0.02, leafPoints: 3600 },
  },
  {
    name: 'Lavender', latin: 'Lavandula angustifolia', family: 'Lamiaceae', seed: 180, form: 'spike',
    palette: { ...LEAF, base: '#6a4a9a', mid: '#9a78c8', edge: '#d8c8f0', deep: '#2a1a4a', throat: '#c8b8e8', back: '#5a3a88', backMid: '#8a68b8', backEdge: '#d0c0e8', stamen: '#e8e0b0', pollen: '#c8c07a' },
    spike: { kind: 'star', count: 26, size: 0.09, from: 0.3, to: 0.98, taper: 0.4, oneSided: false },
    floret: { petals: 5, layers: 1, points: 520, hairs: 50, shape: 'open', width: 0.3, k: 0.2, rim: 0.9, tip: 0.5 },
    plant: { height: 1.0, leaves: 4, leafL: 0.5, leafW: 0.06, stemRad: 0.016, leafPoints: 3600 },
  },
  {
    name: 'Salvia', latin: 'Salvia splendens', family: 'Lamiaceae', seed: 181, form: 'spike',
    palette: { ...LEAF, base: '#c81a1a', mid: '#e84a3a', edge: '#ffb0a0', deep: '#5a0206', throat: '#e8b04a', back: '#a81216', backMid: '#d83a30', backEdge: '#f59a8e', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'lipped', count: 14, size: 0.19, from: 0.34, to: 0.98, taper: 0.5, oneSided: false },
    floret: { petals: 4, points: 1900, hairs: 140, shape: 'open', width: 0.32, k: 0.3, rim: 0.9, tip: 0.5 },
    plant: { height: 1.0, leaves: 4, leafL: 0.5, leafW: 0.12, stemRad: 0.022, leafPoints: 3800 },
  },
  {
    name: 'Hollyhock', latin: 'Alcea rosea', family: 'Malvaceae', seed: 182, form: 'spike',
    palette: { ...LEAF, base: '#d85a8a', mid: '#f09ab8', edge: '#ffdce8', deep: '#8a2a4a', throat: '#f8e8b0', back: '#c84a7a', backMid: '#e88aa8', backEdge: '#fbc8d8', stamen: '#e8d06a', pollen: '#c88a2a' },
    spike: { kind: 'star', count: 9, size: 0.35, from: 0.48, to: 0.97, taper: 0.4, oneSided: false },
    floret: { petals: 5, layers: 1, points: 5200, hairs: 260, shape: 'open', width: 0.34, k: 0.25, rim: 0.9, tip: 0.5, wA: 0.85, wB: 0.55 },
    plant: { height: 1.1, leaves: 4, leafL: 0.75, leafW: 0.16, stemRad: 0.03, leafPoints: 4600 },
  },
  {
    name: 'Fritillaria', latin: 'Fritillaria meleagris', family: 'Liliaceae', seed: 183, form: 'spike',
    palette: { ...LEAF, base: '#7a2a6a', mid: '#a84a90', edge: '#e0b0d0', deep: '#3a0a32', throat: '#d8c8b0', spot: '#3a0a32', back: '#6a1a5a', backMid: '#984080', backEdge: '#d8a0c4', stamen: '#e8e0b0', pollen: '#c8b46a' },
    spike: { kind: 'bell', count: 6, size: 0.32, from: 0.48, to: 0.96, taper: 0.3, oneSided: false, hang: true },
    floret: { points: 3200, hairs: 220, spots: 12 },
    plant: { height: 1.0, leaves: 5, leafL: 0.7, leafW: 0.06, stemRad: 0.022, leafPoints: 4000 },
  },
  {
    name: 'Snowdrop', latin: 'Galanthus nivalis', family: 'Amaryllidaceae', seed: 184, form: 'spike',
    palette: { ...LEAF, base: '#f6f4ea', mid: '#fdfcf6', edge: '#ffffff', deep: '#d8d4c0', throat: '#e8e8d0', back: '#eae8dc', backMid: '#f6f4ec', backEdge: '#fefdfa', spot: '#3a6a2a', stamen: '#e8e0b0', pollen: '#c8c07a' },
    spike: { kind: 'bell', count: 3, size: 0.28, from: 0.62, to: 0.98, taper: 0.15, oneSided: true, sideAz: -0.5, hang: true },
    floret: { points: 3000, hairs: 160 },
    plant: { height: 0.7, leaves: 2, leafL: 0.9, leafW: 0.05, stemRad: 0.016, leafPoints: 4000 },
  },
  {
    name: 'Globe Thistle', latin: 'Echinops ritro', family: 'Asteraceae', seed: 185, form: 'umbel',
    palette: { ...LEAF, base: '#4a6a9a', mid: '#7a9ac8', edge: '#c8d8f0', deep: '#1a2a4a', throat: '#a8c0e0', back: '#3a5a8a', backMid: '#6a8ab8', backEdge: '#b8c8e8', stamen: '#c8d8f0', pollen: '#8aa8c8' },
    umbel: { count: 80, r: 0.38, size: 0.16, shape: 'orb' },
    floret: { petals: 6, layers: 1, points: 700, hairs: 50, shape: 'flat', width: 0.1, k: 0.1, wA: 0.6, wB: 0.95, rim: 0.95, tip: 0.7 },
    plant: { height: 0.95, leaves: 4, leafL: 0.6, leafW: 0.08, stemRad: 0.026, leafPoints: 4000 },
  },
  {
    name: "Queen Anne's Lace", latin: 'Daucus carota', family: 'Apiaceae', seed: 186, form: 'umbel',
    palette: { ...LEAF, base: '#f6f4ea', mid: '#fdfcf6', edge: '#ffffff', deep: '#d8d4c0', throat: '#f0e8c0', back: '#eae8dc', backMid: '#f5f3ea', backEdge: '#fdfcf8', stamen: '#e8e0b0', pollen: '#c8c07a' },
    umbel: { count: 90, r: 0.55, size: 0.16, shape: 'flat' },
    floret: { petals: 5, layers: 1, points: 700, hairs: 40, shape: 'flat', width: 0.3, k: 0.12, rim: 0.9, tip: 0.5 },
    plant: { height: 1.0, leaves: 4, leafL: 0.5, leafW: 0.06, stemRad: 0.02, leafPoints: 3600 },
  },
  {
    name: 'Yarrow', latin: 'Achillea millefolium', family: 'Asteraceae', seed: 187, form: 'umbel',
    palette: { ...LEAF, base: '#e8c84a', mid: '#f5dd7a', edge: '#fff4b8', deep: '#b88a1a', throat: '#e8d08a', back: '#d8b83a', backMid: '#f0d068', backEdge: '#fbedA8', stamen: '#e8d060', pollen: '#c8902a' },
    umbel: { count: 64, r: 0.4, size: 0.15, shape: 'dome' },
    floret: { petals: 5, layers: 1, points: 900, hairs: 40, shape: 'flat', width: 0.26, k: 0.12, rim: 0.95, tip: 0.5 },
    plant: { height: 0.9, leaves: 4, leafL: 0.55, leafW: 0.07, stemRad: 0.018, leafPoints: 3800 },
  },
  {
    name: 'Astrantia', latin: 'Astrantia major', family: 'Apiaceae', seed: 188, form: 'umbel',
    palette: { ...LEAF, base: '#d87a9a', mid: '#f0b0c0', edge: '#fff0f0', deep: '#a04a68', throat: '#f8e0e8', back: '#c86a88', backMid: '#e8a0b0', backEdge: '#fbe0e4', stamen: '#f0e0c0', pollen: '#c8a870' },
    umbel: { count: 26, r: 0.32, size: 0.3, shape: 'dome' },
    floret: { petals: 5, layers: 1, points: 2600, hairs: 130, shape: 'flat', width: 0.5, k: 0.15, wA: 0.85, wB: 0.6, rim: 1.0, tip: 0.6 },
    plant: { height: 0.85, leaves: 3, leafL: 0.55, leafW: 0.14, stemRad: 0.018, leafPoints: 4000 },
  },
  {
    name: 'Monkshood', latin: 'Aconitum napellus', family: 'Ranunculaceae', seed: 189, form: 'spike',
    palette: { ...LEAF, base: '#2a2a8a', mid: '#4a4ab8', edge: '#b0b0e8', deep: '#0a0a3a', throat: '#8a8ad8', back: '#1a1a78', backMid: '#3a3aa8', backEdge: '#9898d8', stamen: '#e8e0b0', pollen: '#c8c07a' },
    spike: { kind: 'bell', count: 8, size: 0.3, from: 0.45, to: 0.97, taper: 0.35, oneSided: false, hang: true },
    floret: { points: 3000, hairs: 180 },
    plant: { height: 1.0, leaves: 4, leafL: 0.6, leafW: 0.14, stemRad: 0.024, leafPoints: 4200 },
  },
  {
    name: 'Wisteria', latin: 'Wisteria sinensis', family: 'Fabaceae', seed: 190, form: 'spike',
    palette: { ...LEAF, base: '#8a7ac8', mid: '#b0a0e0', edge: '#e0d8f8', deep: '#5a4a9a', throat: '#d0c8f0', back: '#7a6ab8', backMid: '#a090d0', backEdge: '#d8c8f0', stamen: '#e8e0b0', pollen: '#c8c07a' },
    spike: { kind: 'bell', count: 16, size: 0.2, from: 0.28, to: 0.98, taper: 0.5, oneSided: false, hang: true },
    floret: { points: 1800, hairs: 120 },
    plant: { height: 0.95, leaves: 4, leafL: 0.5, leafW: 0.12, stemRad: 0.018, leafPoints: 3600 },
  },
  {
    name: 'Honeysuckle', latin: 'Lonicera periclymenum', family: 'Caprifoliaceae', seed: 191, form: 'spike',
    palette: { ...LEAF, base: '#f0d8a8', mid: '#f8e8c8', edge: '#fff8e8', deep: '#d0a868', throat: '#f8e0a0', back: '#e8c898', backMid: '#f5e0b8', backEdge: '#fdf2dc', stamen: '#e8d06a', pollen: '#c8902a' },
    spike: { kind: 'bell', count: 8, size: 0.25, from: 0.42, to: 0.98, taper: 0.3, oneSided: false, hang: true },
    floret: { points: 2400, hairs: 140 },
    plant: { height: 0.9, leaves: 4, leafL: 0.55, leafW: 0.12, stemRad: 0.018, leafPoints: 3800 },
  },
  {
    name: 'Star of Bethlehem', latin: 'Ornithogalum arabicum', family: 'Asparagaceae', seed: 192, form: 'umbel',
    palette: { ...LEAF, base: '#f6f4ea', mid: '#fdfcf6', edge: '#ffffff', deep: '#d8d4c0', throat: '#e8e8c8', back: '#eae8dc', backMid: '#f5f3ea', backEdge: '#fdfcf8', stamen: '#e8e0b0', pollen: '#c8c07a' },
    umbel: { count: 22, r: 0.34, size: 0.27, shape: 'flat' },
    floret: { petals: 6, layers: 1, points: 2600, hairs: 120, shape: 'open', width: 0.32, k: 0.15, rim: 0.9, tip: 0.5 },
    plant: { height: 0.75, leaves: 3, leafL: 0.7, leafW: 0.06, stemRad: 0.018, leafPoints: 3800 },
  },
  {
    name: 'Crocus', latin: 'Crocus vernus', family: 'Iridaceae', seed: 193, form: 'fan',
    palette: { ...LEAF, base: '#7a4ab8', mid: '#a878d8', edge: '#e0c8f4', deep: '#3a1a6a', throat: '#f0c84a', back: '#6a3aa8', backMid: '#9868c8', backEdge: '#d8bcf0', disc0: '#e8b82a', disc1: '#f7d85a', disc2: '#8a5a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 6, layers: 1, L: 0.4, width: 0.25, shape: 'cup', phi0: 0.2, a1: 0.4, a2: 0.4, k: 0.5, twist: 0.25, bend: 0.1, points: 52000, hairs: 400, rim: 0.9, tip: 0.4, center: { kind: 'disc', r: 0.1, h: 0.03, n: 6000, pattern: 'disc' } },
    plant: { stems: 3, spread: 0.3, height: 0.38, tilt: 0.3, face: 0.35, leaves: 3, leafL: 0.45, leafW: 0.05, stemRad: 0.014, leafPoints: 3800 },
  },
  {
    name: 'Pansy', latin: 'Viola × wittrockiana', family: 'Violaceae', seed: 194, form: 'fan',
    palette: { ...LEAF, base: '#5a2a8a', mid: '#8a5ab8', edge: '#e0c8f0', deep: '#1a0a3a', throat: '#f0d84a', spot: '#2a0a4a', back: '#4a1a7a', backMid: '#7a4aa8', backEdge: '#d0b8e0', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10' },
    head: { petals: 5, layers: 1, L: 0.5, width: 0.4, shape: 'flat', phi0: 1.15, a1: 0.3, a2: 0.3, k: 0.25, twist: 0.25, bend: 0.1, wA: 0.85, wB: 0.6, points: 62000, hairs: 300, rim: 0.9, tip: 0.5, spots: 4, center: { kind: 'disc', r: 0.06, h: 0.02, n: 3000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.4, height: 0.5, tilt: 0.28, face: 0.8, leaves: 4, leafL: 0.35, leafW: 0.16, stemRad: 0.014 },
  },
  {
    name: 'Viola', latin: 'Viola cornuta', family: 'Violaceae', seed: 195, form: 'fan',
    palette: { ...LEAF, base: '#4a3a9a', mid: '#7a6ac8', edge: '#d8d0f0', deep: '#1a0e4a', throat: '#f0e8a0', spot: '#1a0a3a', back: '#3a2a8a', backMid: '#6a5ab8', backEdge: '#c8c0e8', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10' },
    head: { petals: 5, layers: 1, L: 0.36, width: 0.4, shape: 'flat', phi0: 1.15, a1: 0.3, a2: 0.3, k: 0.25, twist: 0.25, bend: 0.1, wA: 0.85, wB: 0.6, points: 56000, hairs: 260, rim: 0.9, tip: 0.5, spots: 3, center: { kind: 'disc', r: 0.05, h: 0.02, n: 2500, pattern: 'disc' } },
    plant: { stems: 3, spread: 0.35, height: 0.42, tilt: 0.3, face: 0.75, leaves: 4, leafL: 0.3, leafW: 0.14, stemRad: 0.012 },
  },
  {
    name: 'Hellebore', latin: 'Helleborus orientalis', family: 'Ranunculaceae', seed: 196, form: 'fan',
    palette: { ...LEAF, base: '#e8d8d0', mid: '#f5ece4', edge: '#fffaf4', deep: '#b8a098', throat: '#e8d8a0', back: '#e0d0c8', backMid: '#efe0d6', backEdge: '#fbf4ee', disc0: '#d8c85a', disc1: '#e8d87a', disc2: '#7a6a1a' },
    head: { petals: 5, layers: 2, innerScale: 0.94, L: 0.6, width: 0.32, shape: 'open', phi0: 0.65, a1: 0.4, a2: 0.35, k: 0.25, twist: 0.3, bend: 0.15, wA: 0.9, wB: 0.6, points: 78000, hairs: 500, rim: 0.85, tip: 0.5, center: { kind: 'disc', r: 0.14, h: 0.03, n: 10000, pattern: 'disc' } },
    plant: { stems: 2, spread: 0.45, height: 0.6, tilt: 0.3, face: 0.55, leaves: 4, leafL: 0.5, leafW: 0.18, stemRad: 0.022 },
  },
  {
    name: 'Nigella', latin: 'Nigella damascena', family: 'Ranunculaceae', seed: 197, form: 'fan',
    palette: { ...LEAF, base: '#4a6ab8', mid: '#7a9ad8', edge: '#d0e0f8', deep: '#1a2a5a', throat: '#c8d8f0', back: '#3a5aa8', backMid: '#6a8ac8', backEdge: '#c0d0f0', disc0: '#8a9a5a', disc1: '#b8c880', disc2: '#4a5a2a' },
    head: { petals: 8, layers: 2, innerScale: 0.9, L: 0.55, width: 0.22, shape: 'flat', phi0: 1.0, a1: 0.3, a2: 0.3, k: 0.2, twist: 0.3, bend: 0.15, points: 76000, hairs: 400, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.1, h: 0.03, n: 6000, pattern: 'disc' }, stamens: { count: 12, len: 0.35, spread: 0.4, anther: 0.02, n: 100 } },
    plant: { stems: 2, spread: 0.45, height: 0.7, tilt: 0.3, face: 0.5, leaves: 4, leafL: 0.4, leafW: 0.06, stemRad: 0.014 },
  },
  {
    name: 'Columbine', latin: 'Aquilegia vulgaris', family: 'Ranunculaceae', seed: 198, form: 'fan',
    palette: { ...LEAF, base: '#c86a9a', mid: '#e89ac0', edge: '#ffd8e8', deep: '#8a3a6a', throat: '#f0d860', back: '#b85a8a', backMid: '#e08ab0', backEdge: '#fbc8dc', disc0: '#e8c83a', disc1: '#f7dd6a', disc2: '#8a6a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 5, layers: 1, L: 0.7, width: 0.26, shape: 'droop', phi0: 0.4, a1: 1.0, a2: 0.8, k: 0.35, twist: 0.5, bend: 0.2, points: 80000, hairs: 500, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.07, h: 0.03, n: 4000, pattern: 'disc' }, stamens: { count: 10, len: 0.4, spread: 0.35, anther: 0.03, n: 80 } },
    plant: { stems: 2, spread: 0.5, height: 0.8, tilt: 0.3, face: 0.35, leaves: 3, leafL: 0.5, leafW: 0.14, stemRad: 0.02 },
  },
  {
    name: 'Poinsettia', latin: 'Euphorbia pulcherrima', family: 'Euphorbiaceae', seed: 199, form: 'fan',
    palette: { ...LEAF, base: '#c81a1e', mid: '#e84a3a', edge: '#ffb0a0', deep: '#5a0206', throat: '#f0d050', back: '#a81216', backMid: '#d83a30', backEdge: '#f59a8e', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#e8d060', pollen: '#c88a2a' },
    head: { petals: 6, layers: 1, L: 0.85, width: 0.32, shape: 'flat', phi0: 1.2, a1: 0.25, a2: 0.3, k: 0.18, twist: 0.3, bend: 0.15, points: 88000, hairs: 500, rim: 0.9, tip: 0.5, center: { kind: 'disc', r: 0.08, h: 0.04, n: 7000, pattern: 'disc' } },
    plant: { stems: 1, spread: 0.3, height: 0.8, tilt: 0.25, face: 0.7, leaves: 4, leafL: 0.65, leafW: 0.18, stemRad: 0.03 },
  },
  {
    name: 'Hibiscus', latin: 'Hibiscus rosa-sinensis', family: 'Malvaceae', seed: 200, form: 'fan',
    palette: { ...LEAF, base: '#e82a6a', mid: '#f56a9a', edge: '#ffc8e0', deep: '#8a0a3a', throat: '#f0d050', back: '#d01a5a', backMid: '#ef5488', backEdge: '#fbb0cc', disc0: '#e8c22e', disc1: '#f3d95c', disc2: '#8a5a10', stamen: '#f0d860', pollen: '#c8902a' },
    head: { petals: 5, layers: 1, L: 0.92, width: 0.36, shape: 'open', phi0: 0.6, a1: 0.45, a2: 0.4, k: 0.2, twist: 0.35, bend: 0.2, wA: 0.9, wB: 0.6, points: 92000, hairs: 600, rim: 0.9, tip: 0.5, stamens: { count: 9, len: 0.78, spread: 0.16, anther: 0.045, pistil: true, pistilLen: 0.95, n: 220 } },
    plant: { stems: 1, spread: 0.35, height: 0.9, tilt: 0.3, face: 0.65, leaves: 4, leafL: 0.6, leafW: 0.18, stemRad: 0.028 },
  },
];

// ---------------------------------------------------------------- exports

export function buildFlower(recipe, quality = 1) {
  seedRng(recipe.seed || 1234567);
  const g = makeGeo();
  const pal = makePalette({ ...LEAF, ...(recipe.palette || {}) });
  const q = clamp(quality, 0.03, 1.4);
  const form = recipe.form || 'fan';
  if (form === 'fan') buildFanPlant(g, recipe, pal, q);
  else if (form === 'spike') buildSpikePlant(g, recipe, pal, q);
  else if (form === 'umbel') buildUmbelPlant(g, recipe, pal, q);
  else if (form === 'orchid') buildOrchidPlant(g, recipe, pal, q);
  else if (form === 'iris') buildIrisPlant(g, recipe, pal, q);
  else if (form === 'calla') buildCallaPlant(g, recipe, pal, q);
  else if (form === 'trumpet') buildTrumpetPlant(g, recipe, pal, q);
  else if (form === 'protea') buildProteaPlant(g, recipe, pal, q);
  else if (form === 'spray') buildSprayPlant(g, recipe, pal, q);
  else buildFanPlant(g, recipe, pal, q);
  finishGeo(g, { strokes: recipe.strokes ?? 1500 });
  return g;
}
