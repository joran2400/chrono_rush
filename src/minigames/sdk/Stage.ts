/**
 * Rendering-agnostic scene graph used by every mini-game.
 *
 * Mini-games never touch Phaser: they create nodes on a Stage, attach tap /
 * pointer handlers and animate with tweens. In the real game a PhaserRenderer
 * mirrors the nodes on screen each frame; in tests and in the simulator the
 * Stage runs headless. Coordinates are virtual units: the play area is
 * `width` x `height` (width is always >= 720, height >= ~900).
 */

export interface ShapeStyle {
  fill?: number;
  fillAlpha?: number;
  stroke?: number;
  strokeWidth?: number;
  /** Stroke opacity (default 1). */
  strokeAlpha?: number;
  /** Rounded corners for rectangles. */
  radius?: number;
  /** Soft drop shadow under the shape: vertical offset in virtual units (e.g. 6). */
  shadow?: number;
  /** Glossy highlight on the upper part (rect / circle): the modern "candy" look. */
  shine?: boolean;
}

export interface TextStyle {
  size?: number;
  color?: number;
  bold?: boolean;
  wrapWidth?: number;
  align?: 'left' | 'center' | 'right';
}

export type NodeKind = 'rect' | 'circle' | 'poly' | 'text' | 'avatar';

/** Facial expression of an avatar node. */
export type AvatarMood = 'idle' | 'happy' | 'sad' | 'scared';

export abstract class StageNode {
  abstract readonly kind: NodeKind;
  x: number;
  y: number;
  scaleX = 1;
  scaleY = 1;
  rotation = 0;
  alpha = 1;
  visible = true;
  depth = 0;
  /** Free label, handy for tests and test drivers (e.g. 'card'). */
  tag = '';
  data: Record<string, unknown> = {};
  destroyed = false;
  /** Set when the visual style / text changed; the renderer redraws then clears it. */
  dirty = true;
  /** Extra hit radius for fat fingers (virtual units). */
  hitPadding = 12;
  /** Renderer-private handle. */
  view: unknown = undefined;
  readonly id: number;
  tapHandlers: Array<() => void> = [];

  constructor(
    readonly stage: Stage,
    x: number,
    y: number,
    public style: ShapeStyle,
  ) {
    this.x = x;
    this.y = y;
    this.id = stage.nextId();
    this.depth = 0;
  }

  set scale(v: number) {
    this.scaleX = v;
    this.scaleY = v;
  }

  get scale(): number {
    return this.scaleX;
  }

  get interactive(): boolean {
    return this.tapHandlers.length > 0;
  }

  setStyle(style: ShapeStyle): this {
    this.style = { ...this.style, ...style };
    this.dirty = true;
    return this;
  }

  setFill(fill: number, fillAlpha?: number): this {
    return this.setStyle(fillAlpha === undefined ? { fill } : { fill, fillAlpha });
  }

  setDepth(d: number): this {
    this.depth = d;
    return this;
  }

  setTag(tag: string, data: Record<string, unknown> = {}): this {
    this.tag = tag;
    this.data = { ...this.data, ...data };
    return this;
  }

  onTap(cb: () => void): this {
    this.tapHandlers.push(cb);
    return this;
  }

  /** Point (stage coords) inside the node, including hitPadding. */
  contains(px: number, py: number): boolean {
    if (!this.visible || this.destroyed) return false;
    let dx = px - this.x;
    let dy = py - this.y;
    if (this.rotation !== 0) {
      const c = Math.cos(-this.rotation);
      const s = Math.sin(-this.rotation);
      [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
    }
    const sx = Math.abs(this.scaleX);
    const sy = Math.abs(this.scaleY);
    // A node squashed to (almost) nothing, e.g. mid card-flip, is not tappable.
    if (sx < 0.05 || sy < 0.05) return false;
    return this.containsLocal(
      dx / this.scaleX,
      dy / this.scaleY,
      this.hitPadding / sx,
      this.hitPadding / sy,
    );
  }

  /** Local-space test; padX / padY are the hit paddings converted to local units. */
  protected abstract containsLocal(lx: number, ly: number, padX: number, padY: number): boolean;

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.tapHandlers = [];
    this.stage.forget(this);
  }
}

export class RectNode extends StageNode {
  readonly kind = 'rect';
  constructor(
    stage: Stage,
    x: number,
    y: number,
    public w: number,
    public h: number,
    style: ShapeStyle,
  ) {
    super(stage, x, y, style);
  }
  setSize(w: number, h: number): this {
    this.w = w;
    this.h = h;
    this.dirty = true;
    return this;
  }
  protected containsLocal(lx: number, ly: number, padX: number, padY: number): boolean {
    return Math.abs(lx) <= this.w / 2 + padX && Math.abs(ly) <= this.h / 2 + padY;
  }
}

export class CircleNode extends StageNode {
  readonly kind = 'circle';
  constructor(
    stage: Stage,
    x: number,
    y: number,
    public r: number,
    style: ShapeStyle,
  ) {
    super(stage, x, y, style);
  }
  protected containsLocal(lx: number, ly: number, padX: number, padY: number): boolean {
    const rx = this.r + padX;
    const ry = this.r + padY;
    return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
  }
}

export class PolyNode extends StageNode {
  readonly kind = 'poly';
  /** Local points [x0, y0, x1, y1, ...] around (0, 0). */
  constructor(
    stage: Stage,
    x: number,
    y: number,
    public points: number[],
    style: ShapeStyle,
  ) {
    super(stage, x, y, style);
  }
  get radius(): number {
    let r = 0;
    for (let i = 0; i < this.points.length; i += 2) {
      r = Math.max(r, Math.hypot(this.points[i], this.points[i + 1]));
    }
    return r;
  }
  protected containsLocal(lx: number, ly: number, padX: number, padY: number): boolean {
    const rx = this.radius + padX;
    const ry = this.radius + padY;
    return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
  }
}

/**
 * The player's selected character (drawn by the renderer from the hero the
 * player picked; the mini-game never knows which one). `r` is the body radius;
 * hit-testing is a circle of that radius. Set `mood` to change its face.
 */
export class AvatarNode extends StageNode {
  readonly kind = 'avatar';
  private moodValue: AvatarMood = 'idle';
  constructor(
    stage: Stage,
    x: number,
    y: number,
    public r: number,
  ) {
    super(stage, x, y, {});
  }
  get mood(): AvatarMood {
    return this.moodValue;
  }
  set mood(m: AvatarMood) {
    if (m !== this.moodValue) {
      this.moodValue = m;
      this.dirty = true;
    }
  }
  protected containsLocal(lx: number, ly: number, padX: number, padY: number): boolean {
    const rx = this.r + padX;
    const ry = this.r + padY;
    return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
  }
}

export class TextNode extends StageNode {
  readonly kind = 'text';
  constructor(
    stage: Stage,
    x: number,
    y: number,
    public text: string,
    public textStyle: TextStyle,
  ) {
    super(stage, x, y, {});
  }
  setText(text: string): this {
    if (text !== this.text) {
      this.text = text;
      this.dirty = true;
    }
    return this;
  }
  setColor(color: number): this {
    this.textStyle = { ...this.textStyle, color };
    this.dirty = true;
    return this;
  }
  protected containsLocal(lx: number, ly: number, padX: number, padY: number): boolean {
    const size = this.textStyle.size ?? 32;
    const lines = this.text.split('\n');
    const w = Math.max(...lines.map((l) => l.length)) * size * 0.55;
    const h = lines.length * size * 1.2;
    return Math.abs(lx) <= w / 2 + padX && Math.abs(ly) <= h / 2 + padY;
  }
}

export type Ease = 'linear' | 'quadOut' | 'quadIn' | 'backOut' | 'sineInOut' | 'cubicOut';

const EASES: Record<Ease, (t: number) => number> = {
  linear: (t) => t,
  quadOut: (t) => 1 - (1 - t) * (1 - t),
  quadIn: (t) => t * t,
  cubicOut: (t) => 1 - Math.pow(1 - t, 3),
  sineInOut: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  backOut: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

type TweenProps = Partial<
  Record<'x' | 'y' | 'scaleX' | 'scaleY' | 'alpha' | 'rotation', number>
> & {
  scale?: number;
};

interface Tween {
  node: StageNode;
  from: Record<string, number>;
  to: Record<string, number>;
  duration: number;
  t: number;
  ease: (t: number) => number;
  onDone?: () => void;
  delay: number;
}

interface Timer {
  at: number;
  cb: () => void;
  every?: number;
}

type PointerCb = (x: number, y: number) => void;

/** Depth of burst particles, always on top. */
const PARTICLE_DEPTH = 1000;

export class Stage {
  readonly nodes: StageNode[] = [];
  private idCounter = 0;
  private tweens: Tween[] = [];
  private timers: Timer[] = [];
  private time = 0;
  private downHandlers: PointerCb[] = [];
  private moveHandlers: PointerCb[] = [];
  private upHandlers: PointerCb[] = [];
  /** Current screen-shake amplitude, read (and decayed) by the renderer. */
  shakeAmount = 0;
  /** Nodes destroyed since the renderer last flushed them. */
  readonly graveyard: StageNode[] = [];
  /** Whether the pointer is currently held down. */
  pointerIsDown = false;

  constructor(
    public width: number,
    public height: number,
  ) {}

  /** Horizontal center of the play area. */
  get cx(): number {
    return this.width / 2;
  }

  get cy(): number {
    return this.height / 2;
  }

  nextId(): number {
    return ++this.idCounter;
  }

  private add<T extends StageNode>(n: T): T {
    // Inherit the depth of the last regular node (burst particles live at 1000).
    let d = 0;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      if (this.nodes[i].depth < PARTICLE_DEPTH) {
        d = Math.max(0, this.nodes[i].depth);
        break;
      }
    }
    n.depth = d;
    this.nodes.push(n);
    return n;
  }

  rect(x: number, y: number, w: number, h: number, style: ShapeStyle = {}): RectNode {
    return this.add(new RectNode(this, x, y, w, h, { fill: 0xffffff, ...style }));
  }

  circle(x: number, y: number, r: number, style: ShapeStyle = {}): CircleNode {
    return this.add(new CircleNode(this, x, y, r, { fill: 0xffffff, ...style }));
  }

  poly(x: number, y: number, points: number[], style: ShapeStyle = {}): PolyNode {
    return this.add(new PolyNode(this, x, y, points, { fill: 0xffffff, ...style }));
  }

  /** Regular polygon (3 = triangle, 4 = diamond, 6 = hexagon...). */
  regular(x: number, y: number, sides: number, r: number, style: ShapeStyle = {}): PolyNode {
    const pts: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
      pts.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    return this.poly(x, y, pts, style);
  }

  star(
    x: number,
    y: number,
    branches: number,
    outer: number,
    inner: number,
    style: ShapeStyle = {},
  ) {
    const pts: number[] = [];
    for (let i = 0; i < branches * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / branches;
      pts.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    return this.poly(x, y, pts, style);
  }

  text(x: number, y: number, str: string, style: TextStyle = {}): TextNode {
    return this.add(
      new TextNode(this, x, y, str, { size: 36, color: 0xffffff, bold: true, ...style }),
    );
  }

  /**
   * The player's own character (cute hero picked before the run), body radius
   * `r`. Use it for the "player" of action games (ship, runner, fighter...).
   */
  avatar(x: number, y: number, r = 40): AvatarNode {
    return this.add(new AvatarNode(this, x, y, r));
  }

  onPointerDown(cb: PointerCb): void {
    this.downHandlers.push(cb);
  }

  onPointerMove(cb: PointerCb): void {
    this.moveHandlers.push(cb);
  }

  onPointerUp(cb: PointerCb): void {
    this.upHandlers.push(cb);
  }

  /** Topmost interactive node under the point. */
  hitTest(x: number, y: number): StageNode | undefined {
    let best: StageNode | undefined;
    for (const n of this.nodes) {
      if (!n.interactive || !n.contains(x, y)) continue;
      if (!best || n.depth >= best.depth) best = n;
    }
    return best;
  }

  // --- Input, fed by the host (Phaser scene or tests) -----------------------

  pointerDown(x: number, y: number): void {
    this.pointerIsDown = true;
    const hit = this.hitTest(x, y);
    if (hit) for (const cb of hit.tapHandlers.slice()) cb();
    for (const cb of this.downHandlers.slice()) cb(x, y);
  }

  pointerMove(x: number, y: number): void {
    for (const cb of this.moveHandlers.slice()) cb(x, y);
  }

  pointerUp(x: number, y: number): void {
    this.pointerIsDown = false;
    for (const cb of this.upHandlers.slice()) cb(x, y);
  }

  /** Test helper: taps the center of a node. */
  tap(node: StageNode): void {
    this.pointerDown(node.x, node.y);
    this.pointerUp(node.x, node.y);
  }

  // --- Animation --------------------------------------------------------------

  tween(
    node: StageNode,
    props: TweenProps,
    duration: number,
    ease: Ease = 'quadOut',
    onDone?: () => void,
    delay = 0,
  ): void {
    const to: Record<string, number> = { ...props } as Record<string, number>;
    if (props.scale !== undefined) {
      to.scaleX = props.scale;
      to.scaleY = props.scale;
      delete to.scale;
    }
    // A new tween on the same property replaces the previous one.
    this.tweens = this.tweens.filter(
      (tw) => !(tw.node === node && Object.keys(to).some((k) => k in tw.to)),
    );
    this.tweens.push({
      node,
      from: {},
      to,
      duration: Math.max(0.0001, duration),
      t: 0,
      ease: EASES[ease],
      onDone,
      delay,
    });
  }

  /** Runs cb after `seconds` (stage time, i.e. paused with the mini-game). */
  delay(seconds: number, cb: () => void): void {
    this.timers.push({ at: this.time + seconds, cb });
  }

  /** Runs cb every `seconds`. */
  every(seconds: number, cb: () => void): void {
    this.timers.push({ at: this.time + seconds, cb, every: seconds });
  }

  shake(amount = 10): void {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  /** Small particle burst (pure visual). */
  burst(x: number, y: number, color: number, count = 10, speed = 260): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const d = speed * (0.4 + Math.random() * 0.6) * 0.5;
      const p = this.circle(x, y, 6 + Math.random() * 6, { fill: color });
      p.depth = PARTICLE_DEPTH;
      this.tween(
        p,
        { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, alpha: 0, scale: 0.3 },
        0.45,
        'quadOut',
        () => p.destroy(),
      );
    }
  }

  /** Advances tweens and timers. */
  update(dt: number): void {
    this.time += dt;
    if (this.tweens.length) {
      const running = this.tweens.slice();
      for (const tw of running) {
        if (tw.node.destroyed) {
          this.removeTween(tw);
          continue;
        }
        if (tw.delay > 0) {
          tw.delay -= dt;
          continue;
        }
        if (tw.t === 0) {
          for (const k of Object.keys(tw.to))
            tw.from[k] = (tw.node as unknown as Record<string, number>)[k];
        }
        tw.t = Math.min(1, tw.t + dt / tw.duration);
        const e = tw.ease(tw.t);
        for (const k of Object.keys(tw.to)) {
          (tw.node as unknown as Record<string, number>)[k] =
            tw.from[k] + (tw.to[k] - tw.from[k]) * e;
        }
        if (tw.t >= 1) {
          this.removeTween(tw);
          tw.onDone?.();
        }
      }
    }
    if (this.timers.length) {
      for (const tm of this.timers.slice()) {
        if (this.time >= tm.at && this.timers.includes(tm)) {
          if (tm.every) tm.at += tm.every;
          else this.timers.splice(this.timers.indexOf(tm), 1);
          tm.cb();
        }
      }
    }
  }

  private removeTween(tw: Tween): void {
    const i = this.tweens.indexOf(tw);
    if (i >= 0) this.tweens.splice(i, 1);
  }

  /** Called by StageNode.destroy(). */
  forget(n: StageNode): void {
    const i = this.nodes.indexOf(n);
    if (i >= 0) this.nodes.splice(i, 1);
    this.graveyard.push(n);
  }

  /** Destroys every node, tween, timer and handler. */
  clear(): void {
    for (const n of this.nodes.slice()) n.destroy();
    this.tweens = [];
    this.timers = [];
    this.downHandlers = [];
    this.moveHandlers = [];
    this.upHandlers = [];
    this.shakeAmount = 0;
  }

  /** True when nothing is left (used by the cleanup tests). */
  get isEmpty(): boolean {
    return (
      this.nodes.length === 0 &&
      this.tweens.length === 0 &&
      this.timers.length === 0 &&
      this.downHandlers.length + this.moveHandlers.length + this.upHandlers.length === 0
    );
  }

  /** Nodes with a given tag (tests & drivers). */
  find(tag: string): StageNode[] {
    return this.nodes.filter((n) => n.tag === tag);
  }
}
