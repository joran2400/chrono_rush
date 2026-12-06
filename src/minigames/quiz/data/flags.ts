/**
 * Flags drawn with vector primitives (data for the "flags" mini-game).
 *
 * Coordinates: the flag is `ratio` wide and 1 tall, origin at the top-left.
 * Colors are the official ones (approximated to hex): they are data, not UI
 * colors, so they intentionally do not come from the palette.
 */

export type FlagPrim =
  /** Rectangle [x, y, w, h], optional rotation (radians) around its center. */
  | { r: [number, number, number, number]; c: number; rot?: number }
  /** Circle [cx, cy, radius]. */
  | { o: [number, number, number]; c: number }
  /** Polygon [x0, y0, x1, y1, ...]; `line` = stroke only, with that width. */
  | { p: number[]; c: number; line?: number }
  /** Star [cx, cy, outer radius], `n` branches, inner = outer * k, rotation. */
  | { s: [number, number, number]; c: number; n?: number; k?: number; rot?: number };

export interface FlagDef {
  id: string;
  fr: string;
  en: string;
  /** Width / height. */
  ratio: number;
  /** 1 = famous, 2 = well known, 3 = harder. */
  tier: 1 | 2 | 3;
  /** Look-alike families, used for tricky distractors. */
  groups: string[];
  prims: FlagPrim[];
}

/** Pairs too close to be told apart at a glance: never offered together. */
export const FLAG_TWINS: Array<[string, string]> = [
  ['indonesia', 'monaco'],
  ['romania', 'chad'],
];

// --- Colors ------------------------------------------------------------------
const WHITE = 0xffffff;
const BLACK = 0x000000;

// --- Builders ----------------------------------------------------------------

/** Vertical bands (left to right). */
function vBands(ratio: number, colors: number[], weights = colors.map(() => 1)): FlagPrim[] {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = 0;
  return colors.map((c, i) => {
    const w = (ratio * weights[i]) / total;
    const prim: FlagPrim = { r: [x, 0, w, 1], c };
    x += w;
    return prim;
  });
}

/** Horizontal bands (top to bottom). */
function hBands(ratio: number, colors: number[], weights = colors.map(() => 1)): FlagPrim[] {
  const total = weights.reduce((a, b) => a + b, 0);
  let y = 0;
  return colors.map((c, i) => {
    const h = weights[i] / total;
    const prim: FlagPrim = { r: [0, y, ratio, h], c };
    y += h;
    return prim;
  });
}

/** Off-center (Nordic) cross: vertical bar at [x, x + w], horizontal at [y, y + h]. */
function nordic(ratio: number, c: number, x: number, w: number, y: number, h: number): FlagPrim[] {
  return [
    { r: [x, 0, w, 1], c },
    { r: [0, y, ratio, h], c },
  ];
}

/**
 * Diagonal band of half-thickness t inside the box (x0, y0, w, h), clipped to
 * the box. `rising` = from bottom-left to top-right.
 */
function diagonal(
  x0: number,
  y0: number,
  w: number,
  h: number,
  t: number,
  c: number,
  rising = false,
): FlagPrim {
  const l = Math.hypot(w, h);
  const a = (t * l) / h;
  const b = (t * l) / w;
  const pts = [0, 0, a, 0, w, h - b, w, h, w - a, h, 0, b];
  const p: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    p.push(x0 + pts[i], y0 + (rising ? h - pts[i + 1] : pts[i + 1]));
  }
  return { p, c };
}

/** Simplified Union Jack in the box (x0, y0, w, h) (h = the box height). */
function unionJack(x0: number, y0: number, w: number, h: number): FlagPrim[] {
  const BLUE = 0x012169;
  const RED = 0xc8102e;
  const u = h / 30;
  return [
    { r: [x0, y0, w, h], c: BLUE },
    diagonal(x0, y0, w, h, 3 * u, WHITE),
    diagonal(x0, y0, w, h, 3 * u, WHITE, true),
    diagonal(x0, y0, w, h, 1 * u, RED),
    diagonal(x0, y0, w, h, 1 * u, RED, true),
    { r: [x0 + w / 2 - 5 * u, y0, 10 * u, h], c: WHITE },
    { r: [x0, y0 + h / 2 - 5 * u, w, 10 * u], c: WHITE },
    { r: [x0 + w / 2 - 3 * u, y0, 6 * u, h], c: RED },
    { r: [x0, y0 + h / 2 - 3 * u, w, 6 * u], c: RED },
  ];
}

/** Crescent drawn as a disc partly covered by a disc of the background color. */
function crescent(
  cx: number,
  cy: number,
  r: number,
  c: number,
  bg: number,
  dx: number,
  dy: number,
  rIn: number,
): FlagPrim[] {
  return [
    { o: [cx, cy, r], c },
    { o: [cx + dx, cy + dy, rIn], c: bg },
  ];
}

/** Rotation that makes a star (first branch pointing up) point toward (tx, ty). */
function aim(x: number, y: number, tx: number, ty: number): number {
  return Math.atan2(ty - y, tx - x) + Math.PI / 2;
}

/** Maple leaf (11 points), centered on (cx, cy), `size` = total height. */
function mapleLeaf(cx: number, cy: number, size: number, c: number): FlagPrim {
  // Right half, from the top tip down to the stem (unit height ~1.6).
  const half = [
    0, -1, 0.11, -0.8, 0.27, -0.86, 0.19, -0.36, 0.42, -0.54, 0.48, -0.42, 0.82, -0.56, 0.68, -0.24,
    0.76, -0.14, 0.4, 0.12, 0.47, 0.26, 0.05, 0.2, 0.05, 0.6,
  ];
  const pts: number[] = [];
  for (let i = 0; i < half.length; i += 2) pts.push(half[i], half[i + 1]);
  for (let i = half.length - 2; i >= 2; i -= 2) pts.push(-half[i], half[i + 1]);
  const k = size / 1.6;
  const p: number[] = [];
  for (let i = 0; i < pts.length; i += 2) p.push(cx + pts[i] * k, cy + (pts[i + 1] + 0.2) * k);
  return { p, c };
}

/** Serrated hoist band (Qatar, Bahrain). */
function serrated(base: number, depth: number, teeth: number, c: number): FlagPrim {
  const p = [0, 0, base, 0];
  for (let i = 0; i < teeth; i++) {
    p.push(base + depth, (i + 0.5) / teeth, base, (i + 1) / teeth);
  }
  p.push(0, 1);
  return { p, c };
}

/** Points of an arc band (annulus slice) clipped to a disc: Brazil's motto band. */
function arcBand(
  ox: number,
  oy: number,
  rIn: number,
  rOut: number,
  dcx: number,
  dcy: number,
  dr: number,
  c: number,
): FlagPrim {
  const arc = (rr: number) => {
    const pts: number[] = [];
    for (let i = 0; i <= 120; i++) {
      const a = -Math.PI * 0.05 - (i / 120) * Math.PI * 0.9;
      const x = ox + Math.cos(a) * rr;
      const y = oy + Math.sin(a) * rr;
      if (Math.hypot(x - dcx, y - dcy) <= dr) pts.push(x, y);
    }
    return pts;
  };
  const outer = arc(rOut);
  const inner = arc(rIn);
  const p = [...outer];
  for (let i = inner.length - 2; i >= 0; i -= 2) p.push(inner[i], inner[i + 1]);
  return { p, c };
}

/** Star of David as two outlined triangles. */
function hexagram(cx: number, cy: number, r: number, c: number, line: number): FlagPrim[] {
  const tri = (start: number) => {
    const p: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = start + (i * 2 * Math.PI) / 3;
      p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    return p;
  };
  return [
    { p: tri(-Math.PI / 2), c, line },
    { p: tri(Math.PI / 2), c, line },
  ];
}

/** Pentagram drawn as a single stroked line (Morocco). */
function pentagram(cx: number, cy: number, r: number, c: number, line: number): FlagPrim {
  const p: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + ((i * 2) % 5) * ((2 * Math.PI) / 5);
    p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return { p, c, line };
}

// --- The flags ------------------------------------------------------------------

function usa(): FlagPrim[] {
  const ratio = 1.9;
  const RED = 0xb22234;
  const prims: FlagPrim[] = [{ r: [0, 0, ratio, 1], c: WHITE }];
  for (let i = 0; i < 13; i += 2) prims.push({ r: [0, i / 13, ratio, 1 / 13], c: RED });
  const cw = 0.76;
  const ch = 7 / 13;
  prims.push({ r: [0, 0, cw, ch], c: 0x3c3b6e });
  for (let row = 0; row < 9; row++) {
    const n = row % 2 === 0 ? 6 : 5;
    for (let col = 0; col < n; col++) {
      const x = (cw / 12) * (row % 2 === 0 ? 1 + col * 2 : 2 + col * 2);
      const y = (ch / 10) * (row + 1);
      prims.push({ s: [x, y, 0.024], c: WHITE });
    }
  }
  return prims;
}

function greece(): FlagPrim[] {
  const BLUE = 0x0d5eaf;
  const ratio = 1.5;
  const s = 1 / 9;
  const prims: FlagPrim[] = [{ r: [0, 0, ratio, 1], c: WHITE }];
  for (let i = 0; i < 9; i += 2) prims.push({ r: [0, i * s, ratio, s], c: BLUE });
  prims.push({ r: [0, 0, 5 * s, 5 * s], c: BLUE });
  prims.push({ r: [2 * s, 0, s, 5 * s], c: WHITE }, { r: [0, 2 * s, 5 * s, s], c: WHITE });
  return prims;
}

function brazil(): FlagPrim[] {
  const m = 1 / 14;
  const ratio = 20 * m;
  const cx = 10 * m;
  const cy = 7 * m;
  const r = 3.5 * m;
  const prims: FlagPrim[] = [
    { r: [0, 0, ratio, 1], c: 0x009c3b },
    { p: [1.7 * m, cy, cx, 1.7 * m, ratio - 1.7 * m, cy, cx, 1 - 1.7 * m], c: 0xffdf00 },
    { o: [cx, cy, r], c: 0x002776 },
    arcBand(cx - 2 * m, cy + 8.6 * m, 8.2 * m, 8.75 * m, cx, cy, r * 0.985, WHITE),
  ];
  for (const [dx, dy] of [
    [-1.6, 1.6],
    [-0.5, 2.3],
    [0.6, 1.3],
    [1.4, 2.2],
    [2.2, 0.9],
    [0.1, 0.6],
    [1.9, -1.1],
  ]) {
    prims.push({ o: [cx + dx * m, cy + dy * m, 0.13 * m], c: WHITE });
  }
  return prims;
}

function australiaLike(red: boolean): FlagPrim[] {
  const BLUE = 0x012169;
  const prims: FlagPrim[] = [{ r: [0, 0, 2, 1], c: BLUE }, ...unionJack(0, 0, 1, 0.5)];
  if (red) {
    // New Zealand: four red stars edged in white.
    for (const [x, y, r] of [
      [1.5, 0.2, 0.065],
      [1.27, 0.46, 0.06],
      [1.72, 0.4, 0.055],
      [1.5, 0.81, 0.07],
    ]) {
      prims.push({ s: [x, y, r * 1.28], c: WHITE }, { s: [x, y, r], c: 0xc8102e });
    }
  } else {
    prims.push({ s: [0.5, 0.75, 0.15], c: WHITE, n: 7, k: 0.44 });
    for (const [x, y, r] of [
      [1.5, 0.17, 0.07],
      [1.25, 0.43, 0.07],
      [1.75, 0.37, 0.07],
      [1.5, 0.83, 0.07],
    ]) {
      prims.push({ s: [x, y, r], c: WHITE, n: 7, k: 0.44 });
    }
    prims.push({ s: [1.62, 0.56, 0.04], c: WHITE });
  }
  return prims;
}

function china(): FlagPrim[] {
  const u = 1 / 20;
  const Y = 0xffde00;
  const prims: FlagPrim[] = [
    { r: [0, 0, 1.5, 1], c: 0xee1c25 },
    { s: [5 * u, 5 * u, 3 * u], c: Y },
  ];
  for (const [x, y] of [
    [10, 2],
    [12, 4],
    [12, 7],
    [10, 9],
  ]) {
    prims.push({ s: [x * u, y * u, u], c: Y, rot: aim(x, y, 5, 5) });
  }
  return prims;
}

function india(): FlagPrim[] {
  const NAVY = 0x000080;
  const prims: FlagPrim[] = [
    ...hBands(1.5, [0xff9933, WHITE, 0x138808]),
    { o: [0.75, 0.5, 0.135], c: NAVY },
    { o: [0.75, 0.5, 0.115], c: WHITE },
  ];
  for (let i = 0; i < 12; i++) {
    prims.push({ r: [0.75 - 0.115, 0.5 - 0.006, 0.23, 0.012], c: NAVY, rot: (i * Math.PI) / 12 });
  }
  prims.push({ o: [0.75, 0.5, 0.025], c: NAVY });
  return prims;
}

function jamaica(): FlagPrim[] {
  const W = 2;
  const H = 1;
  const t = 1 / 12;
  const L = Math.hypot(W, H);
  const d = (t * L) / W; // vertical offset on the hoist / fly edges
  const a = (t * L) / H; // horizontal offset on the top / bottom edges
  const G = 0x009b3a;
  return [
    { r: [0, 0, W, H], c: 0xfed100 },
    { p: [a, 0, W - a, 0, W / 2, H / 2 - d], c: G },
    { p: [a, H, W - a, H, W / 2, H / 2 + d], c: G },
    { p: [0, d, W / 2 - a, H / 2, 0, H - d], c: BLACK },
    { p: [W, d, W / 2 + a, H / 2, W, H - d], c: BLACK },
  ];
}

function philippines(): FlagPrim[] {
  const Y = 0xfcd116;
  const tw = Math.sqrt(3) / 2;
  return [
    ...hBands(2, [0x0038a8, 0xce1126]),
    { p: [0, 0, tw, 0.5, 0, 1], c: WHITE },
    { s: [0.29, 0.5, 0.15], c: Y, n: 8, k: 0.5 },
    { o: [0.29, 0.5, 0.075], c: Y },
    { s: [0.085, 0.13, 0.045], c: Y },
    { s: [0.085, 0.87, 0.045], c: Y },
    { s: [0.72, 0.5, 0.045], c: Y, rot: -Math.PI / 2 },
  ];
}

function venezuela(): FlagPrim[] {
  const prims: FlagPrim[] = hBands(1.5, [0xffcc00, 0x00247d, 0xcf142b]);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (1.18 + (i / 7) * 0.64);
    prims.push({ s: [0.75 + Math.cos(a) * 0.3, 0.72 + Math.sin(a) * 0.3, 0.04], c: WHITE });
  }
  return prims;
}

function lebanon(): FlagPrim[] {
  const G = 0x00a651;
  const half = [0, -0.23, 0.09, -0.12, 0.05, -0.12, 0.15, 0.0, 0.08, 0.0, 0.2, 0.13, 0.03, 0.13];
  const p: number[] = [];
  for (let i = 0; i < half.length; i += 2) p.push(0.75 + half[i], 0.5 + half[i + 1]);
  p.push(0.75 + 0.03, 0.22, 0.75 - 0.03, 0.22);
  for (let i = half.length - 2; i >= 2; i -= 2) p.push(0.75 - half[i], 0.5 + half[i + 1]);
  return [...hBands(1.5, [0xed1c24, WHITE, 0xed1c24], [1, 2, 1]), { p, c: G }];
}

function egyptEagle(): FlagPrim {
  const pts = [
    0, -0.12, 0.035, -0.07, 0.13, -0.09, 0.09, 0.03, 0.05, 0.12, -0.05, 0.12, -0.09, 0.03, -0.13,
    -0.09, -0.035, -0.07,
  ];
  const p: number[] = [];
  for (let i = 0; i < pts.length; i += 2) p.push(0.75 + pts[i], 0.5 + pts[i + 1]);
  return { p, c: 0xc09300 };
}

export const FLAGS: FlagDef[] = [
  // --- Vertical tricolors ---
  {
    id: 'france',
    fr: 'France',
    en: 'France',
    ratio: 1.5,
    tier: 1,
    groups: ['vtri', 'rwb'],
    prims: vBands(1.5, [0x0055a4, WHITE, 0xef4135]),
  },
  {
    id: 'italy',
    fr: 'Italie',
    en: 'Italy',
    ratio: 1.5,
    tier: 1,
    groups: ['vtri', 'gwr'],
    prims: vBands(1.5, [0x009246, WHITE, 0xce2b37]),
  },
  {
    id: 'ireland',
    fr: 'Irlande',
    en: 'Ireland',
    ratio: 2,
    tier: 2,
    groups: ['vtri', 'gwo'],
    prims: vBands(2, [0x169b62, WHITE, 0xff883e]),
  },
  {
    id: 'ivory-coast',
    fr: "Côte d'Ivoire",
    en: 'Ivory Coast',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'gwo', 'africa'],
    prims: vBands(1.5, [0xf77f00, WHITE, 0x009e60]),
  },
  {
    id: 'belgium',
    fr: 'Belgique',
    en: 'Belgium',
    ratio: 15 / 13,
    tier: 1,
    groups: ['vtri', 'byr'],
    prims: vBands(15 / 13, [BLACK, 0xfdda24, 0xef3340]),
  },
  {
    id: 'romania',
    fr: 'Roumanie',
    en: 'Romania',
    ratio: 1.5,
    tier: 2,
    groups: ['vtri', 'byr'],
    prims: vBands(1.5, [0x002b7f, 0xfcd116, 0xce1126]),
  },
  {
    id: 'chad',
    fr: 'Tchad',
    en: 'Chad',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'byr', 'africa'],
    prims: vBands(1.5, [0x002664, 0xfecb00, 0xc60c30]),
  },
  {
    id: 'mali',
    fr: 'Mali',
    en: 'Mali',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'africa', 'gyr'],
    prims: vBands(1.5, [0x14b53a, 0xfcd116, 0xce1126]),
  },
  {
    id: 'guinea',
    fr: 'Guinée',
    en: 'Guinea',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'africa', 'gyr'],
    prims: vBands(1.5, [0xce1126, 0xfcd116, 0x009460]),
  },
  {
    id: 'senegal',
    fr: 'Sénégal',
    en: 'Senegal',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'africa', 'gyr', 'star'],
    prims: [...vBands(1.5, [0x00853f, 0xfdef42, 0xe31b23]), { s: [0.75, 0.5, 0.14], c: 0x00853f }],
  },
  {
    id: 'cameroon',
    fr: 'Cameroun',
    en: 'Cameroon',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'africa', 'gyr', 'star'],
    prims: [...vBands(1.5, [0x007a5e, 0xce1126, 0xfcd116]), { s: [0.75, 0.5, 0.14], c: 0xfcd116 }],
  },
  {
    id: 'nigeria',
    fr: 'Nigeria',
    en: 'Nigeria',
    ratio: 2,
    tier: 2,
    groups: ['vtri', 'africa', 'gwr'],
    prims: vBands(2, [0x008751, WHITE, 0x008751]),
  },
  {
    id: 'peru',
    fr: 'Pérou',
    en: 'Peru',
    ratio: 1.5,
    tier: 3,
    groups: ['vtri', 'redwhite'],
    prims: vBands(1.5, [0xd91023, WHITE, 0xd91023]),
  },
  {
    id: 'mexico',
    fr: 'Mexique',
    en: 'Mexico',
    ratio: 1.75,
    tier: 1,
    groups: ['vtri', 'gwr'],
    prims: [
      ...vBands(1.75, [0x006847, WHITE, 0xce1126]),
      { o: [0.875, 0.47, 0.11], c: 0x8c5a2b },
      {
        p: [0.875 - 0.14, 0.58, 0.875 + 0.14, 0.58, 0.875 + 0.1, 0.64, 0.875 - 0.1, 0.64],
        c: 0x006847,
      },
    ],
  },
  {
    id: 'canada',
    fr: 'Canada',
    en: 'Canada',
    ratio: 2,
    tier: 1,
    groups: ['redwhite'],
    prims: [
      ...vBands(2, [0xd52b1e, WHITE, 0xd52b1e], [1, 2, 1]),
      mapleLeaf(1, 0.5, 0.78, 0xd52b1e),
    ],
  },
  // --- Horizontal tricolors & bands ---
  {
    id: 'germany',
    fr: 'Allemagne',
    en: 'Germany',
    ratio: 5 / 3,
    tier: 1,
    groups: ['htri', 'byr'],
    prims: hBands(5 / 3, [BLACK, 0xdd0000, 0xffce00]),
  },
  {
    id: 'netherlands',
    fr: 'Pays-Bas',
    en: 'Netherlands',
    ratio: 1.5,
    tier: 2,
    groups: ['htri', 'rwb'],
    prims: hBands(1.5, [0xae1c28, WHITE, 0x21468b]),
  },
  {
    id: 'russia',
    fr: 'Russie',
    en: 'Russia',
    ratio: 1.5,
    tier: 1,
    groups: ['htri', 'rwb'],
    prims: hBands(1.5, [WHITE, 0x0039a6, 0xd52b1e]),
  },
  {
    id: 'luxembourg',
    fr: 'Luxembourg',
    en: 'Luxembourg',
    ratio: 5 / 3,
    tier: 3,
    groups: ['htri', 'rwb'],
    prims: hBands(5 / 3, [0xed2939, WHITE, 0x00a1de]),
  },
  {
    id: 'hungary',
    fr: 'Hongrie',
    en: 'Hungary',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'gwr'],
    prims: hBands(2, [0xcd2a3e, WHITE, 0x436f4d]),
  },
  {
    id: 'bulgaria',
    fr: 'Bulgarie',
    en: 'Bulgaria',
    ratio: 5 / 3,
    tier: 3,
    groups: ['htri', 'gwr'],
    prims: hBands(5 / 3, [WHITE, 0x00966e, 0xd62612]),
  },
  {
    id: 'austria',
    fr: 'Autriche',
    en: 'Austria',
    ratio: 1.5,
    tier: 2,
    groups: ['htri', 'redwhite'],
    prims: hBands(1.5, [0xed2939, WHITE, 0xed2939]),
  },
  {
    id: 'latvia',
    fr: 'Lettonie',
    en: 'Latvia',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'redwhite'],
    prims: hBands(2, [0x9e3039, WHITE, 0x9e3039], [2, 1, 2]),
  },
  {
    id: 'estonia',
    fr: 'Estonie',
    en: 'Estonia',
    ratio: 11 / 7,
    tier: 3,
    groups: ['htri'],
    prims: hBands(11 / 7, [0x0072ce, BLACK, WHITE]),
  },
  {
    id: 'lithuania',
    fr: 'Lituanie',
    en: 'Lithuania',
    ratio: 5 / 3,
    tier: 3,
    groups: ['htri', 'gyr'],
    prims: hBands(5 / 3, [0xfdb913, 0x006a44, 0xc1272d]),
  },
  {
    id: 'bolivia',
    fr: 'Bolivie',
    en: 'Bolivia',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'gyr'],
    prims: hBands(1.5, [0xd52b1e, 0xf9e300, 0x007934]),
  },
  {
    id: 'ghana',
    fr: 'Ghana',
    en: 'Ghana',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'gyr', 'africa', 'star'],
    prims: [...hBands(1.5, [0xce1126, 0xfcd116, 0x006b3f]), { s: [0.75, 0.5, 0.16], c: BLACK }],
  },
  {
    id: 'ethiopia',
    fr: 'Éthiopie',
    en: 'Ethiopia',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'gyr', 'africa'],
    prims: [
      ...hBands(2, [0x078930, 0xfcdd09, 0xda121a]),
      { o: [1, 0.5, 0.26], c: 0x0f47af },
      { s: [1, 0.51, 0.19], c: 0xfcdd09, k: 0.4 },
    ],
  },
  {
    id: 'gabon',
    fr: 'Gabon',
    en: 'Gabon',
    ratio: 4 / 3,
    tier: 3,
    groups: ['htri', 'africa'],
    prims: hBands(4 / 3, [0x009e60, 0xfcd116, 0x3a75c4]),
  },
  {
    id: 'sierra-leone',
    fr: 'Sierra Leone',
    en: 'Sierra Leone',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'africa'],
    prims: hBands(1.5, [0x1eb53a, WHITE, 0x0072c6]),
  },
  {
    id: 'colombia',
    fr: 'Colombie',
    en: 'Colombia',
    ratio: 1.5,
    tier: 2,
    groups: ['htri', 'ybr'],
    prims: hBands(1.5, [0xfcd116, 0x003893, 0xce1126], [2, 1, 1]),
  },
  {
    id: 'venezuela',
    fr: 'Venezuela',
    en: 'Venezuela',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'ybr'],
    prims: venezuela(),
  },
  {
    id: 'armenia',
    fr: 'Arménie',
    en: 'Armenia',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'ybr'],
    prims: hBands(2, [0xd90012, 0x0033a0, 0xf2a800]),
  },
  {
    id: 'spain',
    fr: 'Espagne',
    en: 'Spain',
    ratio: 1.5,
    tier: 1,
    groups: ['htri'],
    prims: hBands(1.5, [0xaa151b, 0xf1bf00, 0xaa151b], [1, 2, 1]),
  },
  {
    id: 'india',
    fr: 'Inde',
    en: 'India',
    ratio: 1.5,
    tier: 1,
    groups: ['htri'],
    prims: india(),
  },
  {
    id: 'mauritius',
    fr: 'Maurice',
    en: 'Mauritius',
    ratio: 1.5,
    tier: 3,
    groups: ['htri'],
    prims: hBands(1.5, [0xea2839, 0x1a206d, 0xffd500, 0x00a551]),
  },
  {
    id: 'thailand',
    fr: 'Thaïlande',
    en: 'Thailand',
    ratio: 1.5,
    tier: 2,
    groups: ['htri', 'rwb', 'five'],
    prims: hBands(1.5, [0xa51931, 0xf4f5f8, 0x2d2a4a, 0xf4f5f8, 0xa51931], [1, 1, 2, 1, 1]),
  },
  {
    id: 'costa-rica',
    fr: 'Costa Rica',
    en: 'Costa Rica',
    ratio: 5 / 3,
    tier: 3,
    groups: ['htri', 'rwb', 'five'],
    prims: hBands(5 / 3, [0x002b7f, WHITE, 0xce1126, WHITE, 0x002b7f], [1, 1, 2, 1, 1]),
  },
  {
    id: 'egypt',
    fr: 'Égypte',
    en: 'Egypt',
    ratio: 1.5,
    tier: 2,
    groups: ['htri', 'arab'],
    prims: [...hBands(1.5, [0xce1126, WHITE, BLACK]), egyptEagle()],
  },
  {
    id: 'yemen',
    fr: 'Yémen',
    en: 'Yemen',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'arab'],
    prims: hBands(1.5, [0xce1126, WHITE, BLACK]),
  },
  {
    id: 'lebanon',
    fr: 'Liban',
    en: 'Lebanon',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'redwhite'],
    prims: lebanon(),
  },
  {
    id: 'argentina',
    fr: 'Argentine',
    en: 'Argentina',
    ratio: 1.6,
    tier: 2,
    groups: ['htri'],
    prims: [
      ...hBands(1.6, [0x74acdf, WHITE, 0x74acdf]),
      { s: [0.8, 0.5, 0.13], c: 0xf6b40e, n: 16, k: 0.62 },
      { o: [0.8, 0.5, 0.075], c: 0xf6b40e },
    ],
  },
  // --- Bicolors ---
  {
    id: 'poland',
    fr: 'Pologne',
    en: 'Poland',
    ratio: 1.6,
    tier: 2,
    groups: ['bicolor', 'redwhite'],
    prims: hBands(1.6, [WHITE, 0xdc143c]),
  },
  {
    id: 'indonesia',
    fr: 'Indonésie',
    en: 'Indonesia',
    ratio: 1.5,
    tier: 2,
    groups: ['bicolor', 'redwhite'],
    prims: hBands(1.5, [0xff0000, WHITE]),
  },
  {
    id: 'monaco',
    fr: 'Monaco',
    en: 'Monaco',
    ratio: 1.25,
    tier: 3,
    groups: ['bicolor', 'redwhite'],
    prims: hBands(1.25, [0xce1126, WHITE]),
  },
  {
    id: 'ukraine',
    fr: 'Ukraine',
    en: 'Ukraine',
    ratio: 1.5,
    tier: 1,
    groups: ['bicolor'],
    prims: hBands(1.5, [0x0057b7, 0xffd700]),
  },
  {
    id: 'burkina-faso',
    fr: 'Burkina Faso',
    en: 'Burkina Faso',
    ratio: 1.5,
    tier: 3,
    groups: ['bicolor', 'africa', 'star'],
    prims: [...hBands(1.5, [0xef2b2d, 0x009e49]), { s: [0.75, 0.5, 0.16], c: 0xfcd116 }],
  },
  {
    id: 'benin',
    fr: 'Bénin',
    en: 'Benin',
    ratio: 1.5,
    tier: 3,
    groups: ['africa', 'gyr'],
    prims: [
      { r: [0, 0, 1.5, 0.5], c: 0xfcd116 },
      { r: [0, 0.5, 1.5, 0.5], c: 0xe8112d },
      { r: [0, 0, 0.6, 1], c: 0x008751 },
    ],
  },
  {
    id: 'madagascar',
    fr: 'Madagascar',
    en: 'Madagascar',
    ratio: 1.5,
    tier: 3,
    groups: ['africa', 'gwr'],
    prims: [
      { r: [0, 0, 1.5, 0.5], c: 0xfc3d32 },
      { r: [0, 0.5, 1.5, 0.5], c: 0x007e3a },
      { r: [0, 0, 0.5, 1], c: WHITE },
    ],
  },
  // --- Crosses ---
  {
    id: 'switzerland',
    fr: 'Suisse',
    en: 'Switzerland',
    ratio: 1,
    tier: 1,
    groups: ['nordic', 'redwhite'],
    prims: [
      { r: [0, 0, 1, 1], c: 0xda291c },
      { r: [0.1875, 0.40625, 0.625, 0.1875], c: WHITE },
      { r: [0.40625, 0.1875, 0.1875, 0.625], c: WHITE },
    ],
  },
  {
    id: 'denmark',
    fr: 'Danemark',
    en: 'Denmark',
    ratio: 37 / 28,
    tier: 2,
    groups: ['nordic', 'redwhite'],
    prims: [
      { r: [0, 0, 37 / 28, 1], c: 0xc8102e },
      ...nordic(37 / 28, WHITE, 12 / 28, 4 / 28, 12 / 28, 4 / 28),
    ],
  },
  {
    id: 'sweden',
    fr: 'Suède',
    en: 'Sweden',
    ratio: 1.6,
    tier: 1,
    groups: ['nordic'],
    prims: [{ r: [0, 0, 1.6, 1], c: 0x006aa7 }, ...nordic(1.6, 0xfecc02, 0.5, 0.2, 0.4, 0.2)],
  },
  {
    id: 'norway',
    fr: 'Norvège',
    en: 'Norway',
    ratio: 22 / 16,
    tier: 2,
    groups: ['nordic'],
    prims: [
      { r: [0, 0, 22 / 16, 1], c: 0xba0c2f },
      ...nordic(22 / 16, WHITE, 6 / 16, 4 / 16, 6 / 16, 4 / 16),
      ...nordic(22 / 16, 0x00205b, 7 / 16, 2 / 16, 7 / 16, 2 / 16),
    ],
  },
  {
    id: 'finland',
    fr: 'Finlande',
    en: 'Finland',
    ratio: 18 / 11,
    tier: 2,
    groups: ['nordic'],
    prims: [
      { r: [0, 0, 18 / 11, 1], c: WHITE },
      ...nordic(18 / 11, 0x002f6c, 5 / 11, 3 / 11, 4 / 11, 3 / 11),
    ],
  },
  {
    id: 'iceland',
    fr: 'Islande',
    en: 'Iceland',
    ratio: 25 / 18,
    tier: 3,
    groups: ['nordic'],
    prims: [
      { r: [0, 0, 25 / 18, 1], c: 0x02529c },
      ...nordic(25 / 18, WHITE, 7 / 18, 4 / 18, 7 / 18, 4 / 18),
      ...nordic(25 / 18, 0xdc1e35, 8 / 18, 2 / 18, 8 / 18, 2 / 18),
    ],
  },
  {
    id: 'united-kingdom',
    fr: 'Royaume-Uni',
    en: 'United Kingdom',
    ratio: 2,
    tier: 1,
    groups: ['jack'],
    prims: unionJack(0, 0, 2, 1),
  },
  {
    id: 'australia',
    fr: 'Australie',
    en: 'Australia',
    ratio: 2,
    tier: 1,
    groups: ['jack'],
    prims: australiaLike(false),
  },
  {
    id: 'new-zealand',
    fr: 'Nouvelle-Zélande',
    en: 'New Zealand',
    ratio: 2,
    tier: 2,
    groups: ['jack'],
    prims: australiaLike(true),
  },
  {
    id: 'jamaica',
    fr: 'Jamaïque',
    en: 'Jamaica',
    ratio: 2,
    tier: 2,
    groups: ['triangle'],
    prims: jamaica(),
  },
  // --- Stars, stripes, cantons ---
  {
    id: 'usa',
    fr: 'États-Unis',
    en: 'United States',
    ratio: 1.9,
    tier: 1,
    groups: ['canton', 'rwb'],
    prims: usa(),
  },
  {
    id: 'greece',
    fr: 'Grèce',
    en: 'Greece',
    ratio: 1.5,
    tier: 1,
    groups: ['canton'],
    prims: greece(),
  },
  {
    id: 'chile',
    fr: 'Chili',
    en: 'Chile',
    ratio: 1.5,
    tier: 2,
    groups: ['canton', 'rwb', 'star'],
    prims: [
      ...hBands(1.5, [WHITE, 0xd52b1e]),
      { r: [0, 0, 0.5, 0.5], c: 0x0039a6 },
      { s: [0.25, 0.25, 0.12], c: WHITE },
    ],
  },
  {
    id: 'panama',
    fr: 'Panama',
    en: 'Panama',
    ratio: 1.5,
    tier: 3,
    groups: ['canton', 'rwb', 'star'],
    prims: [
      { r: [0, 0, 1.5, 1], c: WHITE },
      { r: [0.75, 0, 0.75, 0.5], c: 0xda121a },
      { r: [0, 0.5, 0.75, 0.5], c: 0x072357 },
      { s: [0.375, 0.25, 0.12], c: 0x072357 },
      { s: [1.125, 0.75, 0.12], c: 0xda121a },
    ],
  },
  {
    id: 'cuba',
    fr: 'Cuba',
    en: 'Cuba',
    ratio: 2,
    tier: 2,
    groups: ['triangle', 'rwb', 'star'],
    prims: [
      ...hBands(2, [0x002a8f, WHITE, 0x002a8f, WHITE, 0x002a8f]),
      { p: [0, 0, Math.sqrt(3) / 2, 0.5, 0, 1], c: 0xcf142b },
      { s: [0.29, 0.5, 0.13], c: WHITE },
    ],
  },
  {
    id: 'czechia',
    fr: 'Tchéquie',
    en: 'Czechia',
    ratio: 1.5,
    tier: 2,
    groups: ['triangle', 'rwb'],
    prims: [...hBands(1.5, [WHITE, 0xd7141a]), { p: [0, 0, 0.75, 0.5, 0, 1], c: 0x11457e }],
  },
  {
    id: 'philippines',
    fr: 'Philippines',
    en: 'Philippines',
    ratio: 2,
    tier: 3,
    groups: ['triangle', 'rwb'],
    prims: philippines(),
  },
  {
    id: 'kuwait',
    fr: 'Koweït',
    en: 'Kuwait',
    ratio: 2,
    tier: 3,
    groups: ['arab'],
    prims: [
      ...hBands(2, [0x007a3d, WHITE, 0xce1126]),
      { p: [0, 0, 0.5, 1 / 3, 0.5, 2 / 3, 0, 1], c: BLACK },
    ],
  },
  {
    id: 'uae',
    fr: 'Émirats arabes unis',
    en: 'United Arab Emirates',
    ratio: 2,
    tier: 3,
    groups: ['arab'],
    prims: [...hBands(2, [0x00732f, WHITE, BLACK]), { r: [0, 0, 0.5, 1], c: 0xff0000 }],
  },
  {
    id: 'qatar',
    fr: 'Qatar',
    en: 'Qatar',
    ratio: 28 / 11,
    tier: 3,
    groups: ['serrated'],
    prims: [{ r: [0, 0, 28 / 11, 1], c: 0x8a1538 }, serrated(0.62, 0.24, 9, WHITE)],
  },
  {
    id: 'bahrain',
    fr: 'Bahreïn',
    en: 'Bahrain',
    ratio: 5 / 3,
    tier: 3,
    groups: ['serrated'],
    prims: [{ r: [0, 0, 5 / 3, 1], c: 0xce1126 }, serrated(0.3, 0.2, 5, WHITE)],
  },
  // --- Discs, stars & crescents ---
  {
    id: 'japan',
    fr: 'Japon',
    en: 'Japan',
    ratio: 1.5,
    tier: 1,
    groups: ['disc'],
    prims: [
      { r: [0, 0, 1.5, 1], c: WHITE },
      { o: [0.75, 0.5, 0.3], c: 0xbc002d },
    ],
  },
  {
    id: 'bangladesh',
    fr: 'Bangladesh',
    en: 'Bangladesh',
    ratio: 5 / 3,
    tier: 2,
    groups: ['disc'],
    prims: [
      { r: [0, 0, 5 / 3, 1], c: 0x006a4e },
      { o: [0.75, 0.5, 1 / 3], c: 0xf42a41 },
    ],
  },
  {
    id: 'laos',
    fr: 'Laos',
    en: 'Laos',
    ratio: 1.5,
    tier: 3,
    groups: ['disc'],
    prims: [
      ...hBands(1.5, [0xce1126, 0x002868, 0xce1126], [1, 2, 1]),
      { o: [0.75, 0.5, 0.2], c: WHITE },
    ],
  },
  {
    id: 'china',
    fr: 'Chine',
    en: 'China',
    ratio: 1.5,
    tier: 1,
    groups: ['redstar'],
    prims: china(),
  },
  {
    id: 'vietnam',
    fr: 'Viêt Nam',
    en: 'Vietnam',
    ratio: 1.5,
    tier: 2,
    groups: ['redstar', 'star'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0xda251d },
      { s: [0.75, 0.5, 0.3], c: 0xffff00 },
    ],
  },
  {
    id: 'morocco',
    fr: 'Maroc',
    en: 'Morocco',
    ratio: 1.5,
    tier: 2,
    groups: ['redstar', 'crescent'],
    prims: [{ r: [0, 0, 1.5, 1], c: 0xc1272d }, pentagram(0.75, 0.52, 0.27, 0x006233, 0.04)],
  },
  {
    id: 'somalia',
    fr: 'Somalie',
    en: 'Somalia',
    ratio: 1.5,
    tier: 3,
    groups: ['star', 'africa'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0x4189dd },
      { s: [0.75, 0.52, 0.22], c: WHITE },
    ],
  },
  {
    id: 'turkey',
    fr: 'Turquie',
    en: 'Turkey',
    ratio: 1.5,
    tier: 1,
    groups: ['crescent', 'redstar'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0xe30a17 },
      ...crescent(0.5, 0.5, 0.25, WHITE, 0xe30a17, 0.0625, 0, 0.2),
      { s: [0.88, 0.5, 0.125], c: WHITE, rot: -Math.PI / 2 },
    ],
  },
  {
    id: 'tunisia',
    fr: 'Tunisie',
    en: 'Tunisia',
    ratio: 1.5,
    tier: 3,
    groups: ['crescent', 'redstar'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0xe70013 },
      { o: [0.75, 0.5, 0.25], c: WHITE },
      ...crescent(0.74, 0.5, 0.19, 0xe70013, WHITE, 0.05, 0, 0.15),
      { s: [0.8, 0.5, 0.1], c: 0xe70013, rot: -Math.PI / 2 },
    ],
  },
  {
    id: 'pakistan',
    fr: 'Pakistan',
    en: 'Pakistan',
    ratio: 1.5,
    tier: 2,
    groups: ['crescent'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0x01411c },
      { r: [0, 0, 0.375, 1], c: WHITE },
      ...crescent(0.94, 0.52, 0.28, WHITE, 0x01411c, 0.07, -0.06, 0.24),
      { s: [1.09, 0.36, 0.09], c: WHITE, rot: aim(1.09, 0.36, 0.94, 0.52) + Math.PI },
    ],
  },
  {
    id: 'israel',
    fr: 'Israël',
    en: 'Israel',
    ratio: 11 / 8,
    tier: 2,
    groups: ['rwb'],
    prims: [
      { r: [0, 0, 11 / 8, 1], c: WHITE },
      { r: [0, 0.1, 11 / 8, 0.15], c: 0x0038b8 },
      { r: [0, 0.75, 11 / 8, 0.15], c: 0x0038b8 },
      ...hexagram(11 / 16, 0.5, 0.19, 0x0038b8, 0.035),
    ],
  },
  {
    id: 'brazil',
    fr: 'Brésil',
    en: 'Brazil',
    ratio: 20 / 14,
    tier: 1,
    groups: ['disc'],
    prims: brazil(),
  },
  {
    id: 'portugal',
    fr: 'Portugal',
    en: 'Portugal',
    ratio: 1.5,
    tier: 2,
    groups: ['gwr'],
    prims: [
      { r: [0, 0, 0.6, 1], c: 0x006600 },
      { r: [0.6, 0, 0.9, 1], c: 0xff0000 },
      { o: [0.6, 0.5, 0.2], c: 0xffe000 },
      { o: [0.6, 0.5, 0.13], c: 0xff0000 },
      { r: [0.555, 0.43, 0.09, 0.12], c: WHITE },
    ],
  },
  // --- Simple flags added for variety ---
  {
    id: 'myanmar',
    fr: 'Birmanie',
    en: 'Myanmar',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'gyr', 'star'],
    prims: [...hBands(1.5, [0xfecb00, 0x34b233, 0xea2839]), { s: [0.75, 0.56, 0.42], c: WHITE }],
  },
  {
    id: 'sudan',
    fr: 'Soudan',
    en: 'Sudan',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'arab', 'triangle'],
    prims: [...hBands(2, [0xd21034, WHITE, BLACK]), { p: [0, 0, 0.7, 0.5, 0, 1], c: 0x007229 }],
  },
  {
    id: 'togo',
    fr: 'Togo',
    en: 'Togo',
    ratio: 1.618,
    tier: 3,
    groups: ['canton', 'gyr', 'africa', 'star'],
    prims: [
      ...hBands(1.618, [0x006a4e, 0xffce00, 0x006a4e, 0xffce00, 0x006a4e]),
      { r: [0, 0, 0.6, 0.6], c: 0xd21034 },
      { s: [0.3, 0.31, 0.19], c: WHITE },
    ],
  },
  {
    id: 'liberia',
    fr: 'Liberia',
    en: 'Liberia',
    ratio: 1.9,
    tier: 3,
    groups: ['canton', 'rwb', 'star'],
    prims: [
      ...hBands(
        1.9,
        Array.from({ length: 11 }, (_, i) => (i % 2 === 0 ? 0xbf0a30 : WHITE)),
      ),
      { r: [0, 0, 5 / 11, 5 / 11], c: 0x002868 },
      { s: [2.5 / 11, 2.6 / 11, 0.15], c: WHITE },
    ],
  },
  {
    id: 'botswana',
    fr: 'Botswana',
    en: 'Botswana',
    ratio: 1.5,
    tier: 3,
    groups: ['htri', 'africa'],
    prims: [
      { r: [0, 0, 1.5, 1], c: 0x75aadb },
      { r: [0, 0.354, 1.5, 0.292], c: WHITE },
      { r: [0, 0.396, 1.5, 0.208], c: BLACK },
    ],
  },
  {
    id: 'georgia',
    fr: 'Géorgie',
    en: 'Georgia',
    ratio: 1.5,
    tier: 3,
    groups: ['redwhite'],
    prims: [
      { r: [0, 0, 1.5, 1], c: WHITE },
      { r: [0.65, 0, 0.2, 1], c: 0xff0000 },
      { r: [0, 0.4, 1.5, 0.2], c: 0xff0000 },
      ...[
        [0.325, 0.2],
        [1.175, 0.2],
        [0.325, 0.8],
        [1.175, 0.8],
      ].flatMap(([x, y]): FlagPrim[] => [
        { r: [x - 0.1, y - 0.03, 0.2, 0.06], c: 0xff0000 },
        { r: [x - 0.03, y - 0.1, 0.06, 0.2], c: 0xff0000 },
      ]),
    ],
  },
  {
    id: 'honduras',
    fr: 'Honduras',
    en: 'Honduras',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'five', 'star'],
    prims: [
      ...hBands(2, [0x00bce4, WHITE, 0x00bce4]),
      ...[
        [1, 0.5],
        [0.8, 0.42],
        [0.8, 0.58],
        [1.2, 0.42],
        [1.2, 0.58],
      ].map(([x, y]): FlagPrim => ({ s: [x, y, 0.055], c: 0x00bce4 })),
    ],
  },
  {
    id: 'libya',
    fr: 'Libye',
    en: 'Libya',
    ratio: 2,
    tier: 3,
    groups: ['htri', 'crescent'],
    prims: [
      ...hBands(2, [0xe70013, BLACK, 0x239e46], [1, 2, 1]),
      ...crescent(0.97, 0.5, 0.18, WHITE, BLACK, 0.05, 0, 0.145),
      { s: [1.12, 0.5, 0.07], c: WHITE, rot: -Math.PI / 2 },
    ],
  },
  {
    id: 'singapore',
    fr: 'Singapour',
    en: 'Singapore',
    ratio: 1.5,
    tier: 2,
    groups: ['bicolor', 'redwhite', 'crescent'],
    prims: [
      ...hBands(1.5, [0xef3340, WHITE]),
      ...crescent(0.3, 0.25, 0.16, WHITE, 0xef3340, 0.06, 0, 0.15),
      ...[0, 1, 2, 3, 4].map((i): FlagPrim => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        return { s: [0.42 + Math.cos(a) * 0.075, 0.25 + Math.sin(a) * 0.075, 0.03], c: WHITE };
      }),
    ],
  },
];

export const FLAG_BY_ID: Record<string, FlagDef> = Object.fromEntries(FLAGS.map((f) => [f.id, f]));
