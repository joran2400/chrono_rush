import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, RectNode, Stage, StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * BLACKJACK - win ONE hand against the dealer. Cards: 2-10 face value,
 * J / Q / K = 10, Ace = 1 or 11. Hit (CARTE) to draw, Stand (RESTER) to let the
 * dealer play: the dealer reveals the hidden card and draws until 17 or more.
 * Over 21 = bust. A single hand is ~45% for a good player, so the player gets
 * several hands (3 at low levels, 2 at high levels); a tie (push) is replayed
 * for free. Flat, minimal table: plain cards, live totals, two buttons and a
 * one-line reminder of the rules.
 */
const LEVELS = [
  { hands: 3, per: 7, speed: 1 },
  { hands: 3, per: 6.6, speed: 1.05 },
  { hands: 3, per: 6.2, speed: 1.1 },
  { hands: 2, per: 6.2, speed: 1.15 },
  { hands: 2, per: 5.8, speed: 1.2 },
];

export interface Card {
  /** 1 = Ace, 11 = J, 12 = Q, 13 = K. */
  rank: number;
  /** 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
  suit: number;
}

export type HandOutcome = 'win' | 'lose' | 'push';

/** Best total of a hand: aces count 11 when that does not bust. */
export function handValue(cards: readonly Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 1) aces++;
    total += c.rank === 1 ? 1 : Math.min(10, c.rank);
  }
  if (aces > 0 && total + 10 <= 21) return { total: total + 10, soft: true };
  return { total, soft: false };
}

export function isBlackjack(cards: readonly Card[]): boolean {
  return cards.length === 2 && handValue(cards).total === 21;
}

/** Dealer rule: draws while under 17 (stands on every 17, soft or hard). */
export function dealerDraws(cards: readonly Card[]): boolean {
  return handValue(cards).total < 17;
}

/** Outcome of a finished hand from the player's point of view. */
export function compareHands(player: readonly Card[], dealer: readonly Card[]): HandOutcome {
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  if (p > 21) return 'lose';
  const pb = isBlackjack(player);
  const db = isBlackjack(dealer);
  if (pb || db) return pb && db ? 'push' : pb ? 'win' : 'lose';
  if (d > 21) return 'win';
  return p > d ? 'win' : p < d ? 'lose' : 'push';
}

/** The shoe: `decks` shuffled 52-card decks; read cyclically (never runs dry). */
export class Shoe {
  readonly cards: Card[];
  pos = 0;
  constructor(cards: Card[]) {
    this.cards = cards;
  }
  at(i: number): Card {
    return this.cards[i % this.cards.length];
  }
  draw(): Card {
    return this.at(this.pos++);
  }
}

export function freshDecks(decks: number): Card[] {
  const out: Card[] = [];
  for (let d = 0; d < decks; d++)
    for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) out.push({ rank: r, suit: s });
  return out;
}

/**
 * Plays a hand out from a known shoe position (driver / tests): the player
 * already holds `player`, the dealer `dealer` (hole card included), the player
 * hits `hits` times then stands. Returns the outcome and the next position.
 */
export function playOut(
  shoe: Shoe,
  pos: number,
  player: readonly Card[],
  dealer: readonly Card[],
  hits: number,
): { outcome: HandOutcome; pos: number } {
  const p = player.slice();
  const d = dealer.slice();
  for (let i = 0; i < hits; i++) {
    p.push(shoe.at(pos++));
    if (handValue(p).total >= 21) break;
  }
  if (handValue(p).total > 21) return { outcome: 'lose', pos };
  while (dealerDraws(d)) d.push(shoe.at(pos++));
  return { outcome: compareHands(p, d), pos };
}

export type Goal = 'win' | 'lose';

/**
 * Perfect-information search: can a sequence of decisions reach `goal`
 * (win one hand / lose every hand) from a fresh deal at `at` with `left` hands?
 */
export function canReach(shoe: Shoe, at: number, left: number, goal: Goal, depth = 0): boolean {
  if (left <= 0) return goal === 'lose';
  if (depth > 6) return false;
  const pl = [shoe.at(at), shoe.at(at + 2)];
  const de = [shoe.at(at + 1), shoe.at(at + 3)];
  const start = at + 4;
  const next = (o: HandOutcome, pos: number) =>
    o === 'win'
      ? goal === 'win'
      : canReach(shoe, pos, o === 'push' ? left : left - 1, goal, depth + 1);
  if (isBlackjack(pl) || isBlackjack(de)) return next(compareHands(pl, de), start);
  const seen = new Set<string>();
  for (let h = 0; h <= 6; h++) {
    const r = playOut(shoe, start, pl, de, h);
    const key = `${r.outcome}:${r.pos}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (next(r.outcome, r.pos)) return true;
  }
  return false;
}

/**
 * Test-driver planner: number of hits to take now so that some line of play
 * reaches `goal`. Falls back to basic strategy when nothing does.
 */
export function planHits(
  shoe: Shoe,
  pos: number,
  player: readonly Card[],
  dealer: readonly Card[],
  handsLeft: number,
  goal: Goal = 'win',
): number {
  for (let h = 0; h <= 6; h++) {
    const r = playOut(shoe, pos, player, dealer, h);
    const ok =
      r.outcome === 'win'
        ? goal === 'win'
        : canReach(shoe, r.pos, r.outcome === 'push' ? handsLeft : handsLeft - 1, goal, 1);
    if (ok) return h;
  }
  return basicHits(player, dealer[0]);
}

/** Simplified basic strategy: 1 = hit, 0 = stand. */
export function basicHits(player: readonly Card[], up: Card): number {
  const { total, soft } = handValue(player);
  const u = up.rank === 1 ? 11 : Math.min(10, up.rank);
  if (soft) return total <= 17 || (total === 18 && u >= 9) ? 1 : 0;
  if (total <= 11) return 1;
  if (total === 12) return u >= 4 && u <= 6 ? 0 : 1;
  if (total <= 16) return u >= 7 ? 1 : 0;
  return 0;
}

// --- Vector playing cards ----------------------------------------------------------

const CARD_W = 128;
const CARD_H = 180;
const RED = 0xe23b4e;
const BLACK = 0x1b1d2e;
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FELT = 0x15573d;
const CARD_BACK = 0x2f4fb8;

interface Part {
  node: StageNode;
  lx: number;
  ly: number;
  /** Local rotation added to the card's. */
  lr: number;
}

/** Heart outline (unit ~1 tall), optionally upside down (spade body). */
function heartPts(r: number, flip = false): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 36; i++) {
    const t = (i / 36) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push((x / 17) * r, ((flip ? -y : y) / 17) * r + (flip ? -r * 0.12 : r * 0.12));
  }
  return pts;
}

/** Suit symbol of radius ~r at local (x, y): list of parts. */
function suitParts(stage: Stage, suit: number, x: number, y: number, r: number): Part[] {
  const c = suit === 1 || suit === 2 ? RED : BLACK;
  const out: Part[] = [];
  const add = (node: StageNode, lx: number, ly: number) => out.push({ node, lx, ly, lr: 0 });
  if (suit === 1) add(stage.poly(0, 0, heartPts(r), { fill: c }), x, y);
  else if (suit === 2)
    add(stage.poly(0, 0, [0, -r, r * 0.72, 0, 0, r, -r * 0.72, 0], { fill: c }), x, y);
  else if (suit === 0) {
    add(stage.poly(0, 0, heartPts(r * 0.95, true), { fill: c }), x, y - r * 0.08);
    add(
      stage.poly(0, 0, [0, -r * 0.15, r * 0.32, r * 0.42, -r * 0.32, r * 0.42], { fill: c }),
      x,
      y + r * 0.6,
    );
  } else {
    const k = r * 0.42;
    add(stage.circle(0, 0, k, { fill: c }), x, y - r * 0.42);
    add(stage.circle(0, 0, k, { fill: c }), x - r * 0.45, y + r * 0.12);
    add(stage.circle(0, 0, k, { fill: c }), x + r * 0.45, y + r * 0.12);
    add(
      stage.poly(0, 0, [0, -r * 0.3, r * 0.3, r * 0.42, -r * 0.3, r * 0.42], { fill: c }),
      x,
      y + r * 0.55,
    );
  }
  return out;
}

/** A card on the table: its nodes move together; flips by squashing scaleX. */
class CardView {
  x: number;
  y: number;
  rot = 0;
  private fx = 0;
  private fy = 0;
  private frot = 0;
  private tx = 0;
  private ty = 0;
  private trot = 0;
  private t = 1;
  private dur = 0.2;
  private wait = 0;
  private flipT = -1;
  faceUp = false;
  readonly body: RectNode;
  private back: Part[] = [];
  private face: Part[] = [];
  private onArrive?: () => void;

  constructor(
    stage: Stage,
    readonly card: Card,
    x: number,
    y: number,
    depth: number,
  ) {
    this.x = x;
    this.y = y;
    this.body = stage.rect(x, y, CARD_W, CARD_H, {
      fill: NEON.white,
      radius: 12,
      stroke: 0xc9cdd8,
      strokeWidth: 2,
    });
    this.body.setDepth(depth);
    const d = depth + 0.01;
    const add = (list: Part[], node: StageNode, lx: number, ly: number, lr = 0) => {
      node.setDepth(d);
      list.push({ node, lx, ly, lr });
    };
    // Back: plain blue panel inside the white border.
    add(
      this.back,
      stage.rect(0, 0, CARD_W - 16, CARD_H - 16, { fill: CARD_BACK, radius: 8 }),
      0,
      0,
    );
    // Face: big rank + small suit in the top-left corner, one big suit in the middle.
    const color = card.suit === 1 || card.suit === 2 ? RED : BLACK;
    const label = RANKS[card.rank];
    const cornerX = -CARD_W / 2 + 24 + (label.length > 1 ? 6 : 0);
    const cornerY = -CARD_H / 2 + 28;
    add(this.face, stage.text(0, 0, label, { size: 38, color }), cornerX, cornerY);
    for (const p of suitParts(stage, card.suit, -CARD_W / 2 + 24, cornerY + 36, 11))
      add(this.face, p.node, p.lx, p.ly);
    if (card.rank > 10) {
      add(this.face, stage.text(0, 0, label, { size: 64, color }), 10, 24);
    } else {
      for (const p of suitParts(stage, card.suit, 10, 26, card.rank === 1 ? 38 : 30))
        add(this.face, p.node, p.lx, p.ly);
    }
    for (const p of this.face) p.node.depth = d + 0.01;
    this.sync();
  }

  moveTo(x: number, y: number, rot: number, dur: number, wait = 0, onArrive?: () => void): void {
    this.fx = this.x;
    this.fy = this.y;
    this.frot = this.rot;
    this.tx = x;
    this.ty = y;
    this.trot = rot;
    this.t = 0;
    this.dur = Math.max(0.01, dur);
    this.wait = wait;
    // A re-layout while still travelling keeps the pending arrival callback.
    if (onArrive) this.onArrive = onArrive;
  }

  flip(): void {
    this.flipT = 0;
  }

  setDepth(d: number): void {
    this.body.setDepth(d);
    for (const p of this.back) p.node.setDepth(d + 0.01);
    for (const p of this.face) p.node.setDepth(d + 0.02);
  }

  update(dt: number, speed: number): void {
    if (this.t < 1) {
      if (this.wait > 0) this.wait -= dt;
      else {
        this.t = Math.min(1, this.t + dt / this.dur);
        const e = 1 - Math.pow(1 - this.t, 3);
        this.x = this.fx + (this.tx - this.fx) * e;
        this.y = this.fy + (this.ty - this.fy) * e;
        this.rot = this.frot + (this.trot - this.frot) * e;
        if (this.t >= 1) {
          const cb = this.onArrive;
          this.onArrive = undefined;
          cb?.();
        }
      }
    }
    if (this.flipT >= 0) {
      const before = this.flipT;
      this.flipT = Math.min(1, this.flipT + (dt * speed) / 0.26);
      if (before < 0.5 && this.flipT >= 0.5) this.faceUp = !this.faceUp;
      if (this.flipT >= 1) this.flipT = -1;
    }
    this.sync();
  }

  private sync(): void {
    const sx = this.flipT >= 0 ? Math.max(0.02, Math.abs(Math.cos(Math.PI * this.flipT))) : 1;
    // Lift while flipping.
    const lift = this.flipT >= 0 ? 1 + 0.08 * Math.sin(Math.PI * this.flipT) : 1;
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    const put = (n: StageNode, lx: number, ly: number, lr: number) => {
      const x = lx * sx * lift;
      const y = ly * lift;
      n.x = this.x + x * c - y * s;
      n.y = this.y + x * s + y * c;
      n.rotation = this.rot + lr;
      n.scaleX = sx * lift;
      n.scaleY = lift;
    };
    put(this.body, 0, 0, 0);
    for (const p of this.back) {
      p.node.visible = !this.faceUp;
      put(p.node, p.lx, p.ly, p.lr);
    }
    for (const p of this.face) {
      p.node.visible = this.faceUp;
      put(p.node, p.lx, p.ly, p.lr);
    }
  }

  get moving(): boolean {
    return this.t < 1 || this.flipT >= 0;
  }

  destroy(): void {
    this.body.destroy();
    for (const p of [...this.back, ...this.face]) p.node.destroy();
  }
}

// --- Texts ---------------------------------------------------------------------------

const TEXT: Record<
  Lang,
  {
    hit: string;
    stand: string;
    dealer: string;
    you: string;
    hand: string;
    rules: string;
    bust: string;
    win: string;
    bj: string;
    dealerBust: string;
    lose: string;
    dealerBj: string;
    push: string;
    lastHand: string;
  }
> = {
  fr: {
    hit: 'CARTE',
    stand: 'RESTER',
    dealer: 'CROUPIER',
    you: 'TOI',
    hand: 'Main',
    rules: 'Bats le croupier sans dépasser 21\nFigures = 10 · As = 1 ou 11',
    bust: 'Dépassé !',
    win: 'GAGNÉ !',
    bj: 'BLACKJACK !',
    dealerBust: 'Croupier dépassé : GAGNÉ !',
    lose: 'Le croupier gagne…',
    dealerBj: 'Blackjack du croupier…',
    push: 'Égalité : on rejoue !',
    lastHand: 'Dernière main !',
  },
  en: {
    hit: 'HIT',
    stand: 'STAND',
    dealer: 'DEALER',
    you: 'YOU',
    hand: 'Hand',
    rules: 'Beat the dealer without going over 21\nFace cards = 10 · Ace = 1 or 11',
    bust: 'Bust!',
    win: 'YOU WIN!',
    bj: 'BLACKJACK!',
    dealerBust: 'Dealer busts: YOU WIN!',
    lose: 'Dealer wins…',
    dealerBj: 'Dealer blackjack…',
    push: 'Tie: replay!',
    lastHand: 'Last hand!',
  },
};

/** Updates a text only when it changed (avoids a re-render every frame). */
function setLabel(node: TextNode, text: string, color: number): void {
  node.setText(text);
  if (node.textStyle.color !== color) node.setColor(color);
}

export type TableState = 'dealing' | 'player' | 'dealer' | 'between' | 'done';

interface Button {
  bg: RectNode;
  label: TextNode;
}

export class BlackjackGame extends MiniGame {
  state: TableState = 'dealing';
  shoe!: Shoe;
  player: Card[] = [];
  dealer: Card[] = [];
  hands = 3;
  handsLeft = 3;
  handNo = 0;
  pushes = 0;
  hitBtn!: Button;
  standBtn!: Button;
  private lang: Lang = 'fr';
  private speed = 1;
  private views: CardView[] = [];
  private playerViews: CardView[] = [];
  private dealerViews: CardView[] = [];
  private dealerY = 230;
  private playerY = 540;
  private shoeX = 640;
  private shoeY = 90;
  private banner!: TextNode;
  private pTotal!: TextNode;
  private dTotal!: TextNode;
  private handText!: TextNode;
  private avatar!: AvatarNode;
  private depthSeq = 20;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.lang = this.ctx.lang;
    this.speed = p.speed;
    this.hands = Math.max(1, Math.round(p.hands));
    this.handsLeft = this.hands;
    this.timeLimit = this.hands * p.per;
    // Fair deal: reshuffle the rare shoes that no line of play could win (or
    // could only win, e.g. a blackjack on the first hand). Keeps it pure luck
    // for the player while every round stays winnable and losable.
    let cards = this.rng.shuffle(freshDecks(4));
    for (let i = 0; i < 40; i++) {
      const shoe = new Shoe(cards);
      if (canReach(shoe, 0, this.hands, 'win') && canReach(shoe, 0, this.hands, 'lose')) break;
      cards = this.rng.shuffle(cards);
    }
    this.shoe = new Shoe(cards);
    const st = this.stage;
    const H = st.height;
    const tx = TEXT[this.lang];
    this.dealerY = Math.round(H * 0.25);
    this.playerY = Math.round(H * 0.52);
    // Cards fly in from off-screen (top right).
    this.shoeX = st.width + CARD_W;
    this.shoeY = -CARD_H;

    // Plain felt.
    st.rect(st.cx, H / 2, st.width, H, { fill: FELT }).setDepth(0);
    const dim = mix(NEON.white, FELT, 0.4);

    this.handText = st.text(st.cx, 64, '', { size: 26, color: dim });
    this.handText.setDepth(5);

    // Dealer: name then total above the cards; player: total then name below.
    const dTop = this.dealerY - CARD_H / 2;
    st.text(st.cx, dTop - 74, tx.dealer, { size: 24, color: dim }).setDepth(5);
    this.dTotal = st.text(st.cx, dTop - 34, '', { size: 40 });
    this.dTotal.setDepth(5);
    const pBottom = this.playerY + CARD_H / 2;
    this.pTotal = st.text(st.cx, pBottom + 38, '', { size: 40 });
    this.pTotal.setDepth(5);
    st.text(st.cx, pBottom + 78, tx.you, { size: 24, color: dim }).setDepth(5);
    this.avatar = st.avatar(72, pBottom + 52, 34);
    this.avatar.setDepth(5);

    // Result message between the two hands.
    this.banner = st.text(st.cx, (this.dealerY + this.playerY) / 2, '', { size: 44 });
    this.banner.setDepth(200);

    // Buttons.
    const btnY = Math.max(pBottom + 190, H - 260);
    this.hitBtn = this.button(st.cx - 160, btnY, tx.hit, NEON.green, () => this.hit());
    this.standBtn = this.button(st.cx + 160, btnY, tx.stand, NEON.orange, () => this.stand());
    this.hitBtn.bg.setTag('hit');
    this.standBtn.bg.setTag('stand');

    // One quiet reminder of the rules.
    st.text(st.cx, Math.min(H - 60, btnY + 135), tx.rules, {
      size: 24,
      color: dim,
      bold: false,
      wrapWidth: st.width - 80,
    }).setDepth(5);

    this.startHand();
  }

  private button(x: number, y: number, text: string, color: number, cb: () => void): Button {
    const st = this.stage;
    const bg = st.rect(x, y, 290, 112, { fill: color, radius: 22 });
    bg.setDepth(50);
    bg.hitPadding = 8;
    bg.onTap(cb);
    const label = st.text(x, y, text, { size: 42, color: NEON.bg });
    label.setDepth(51);
    return { bg, label };
  }

  private setButtons(on: boolean): void {
    for (const b of [this.hitBtn, this.standBtn]) b.bg.alpha = b.label.alpha = on ? 1 : 0.3;
  }

  private showBanner(text: string, color: number): void {
    this.banner.setText(text).setColor(color);
    this.banner.scale = 0.8;
    this.stage.tween(this.banner, { scale: 1 }, 0.2, 'quadOut');
  }

  private updateHandText(): void {
    this.handText.setText(
      `${TEXT[this.lang].hand} ${Math.min(this.hands, this.handNo)}/${this.hands}`,
    );
  }

  private totalText(cards: Card[], hidden: boolean): string {
    if (cards.length === 0) return '';
    const v = handValue(hidden ? cards.slice(0, 1) : cards);
    const label = v.soft && v.total < 21 ? `${v.total - 10} / ${v.total}` : `${v.total}`;
    return hidden ? `${label} + ?` : label;
  }

  private refreshTotals(): void {
    const dealerHidden = this.dealerViews.length > 1 && !this.dealerViews[1].faceUp;
    const shownPlayer = this.playerViews.filter((v) => v.faceUp).map((v) => v.card);
    const shownDealer = this.dealerViews.filter((v) => v.faceUp).map((v) => v.card);
    const pv = handValue(shownPlayer).total;
    const tx = TEXT[this.lang];
    let pText = this.totalText(shownPlayer, false);
    let pColor: number = NEON.white;
    if (pv > 21) {
      pText = `${pv} ${tx.bust}`;
      pColor = NEON.red;
    } else if (isBlackjack(shownPlayer)) {
      pText = 'BLACKJACK';
      pColor = NEON.yellow;
    } else if (pv === 21) pColor = NEON.yellow;
    const size = pText.length > 10 ? 30 : 40;
    if (this.pTotal.textStyle.size !== size)
      this.pTotal.textStyle = { ...this.pTotal.textStyle, size };
    setLabel(this.pTotal, pText, pColor);
    const dv = handValue(shownDealer).total;
    const base = this.totalText(shownDealer, false);
    setLabel(
      this.dTotal,
      !dealerHidden && dv > 21 ? `${dv} !` : base,
      dv > 21 ? NEON.red : NEON.white,
    );
  }

  /** Deals a card to a side; `faceUp` false = the dealer's hole card. */
  private deal(
    to: 'player' | 'dealer',
    faceUp: boolean,
    wait: number,
    onArrive?: () => void,
  ): void {
    const card = this.shoe.draw();
    const list = to === 'player' ? this.player : this.dealer;
    const views = to === 'player' ? this.playerViews : this.dealerViews;
    list.push(card);
    const v = new CardView(this.stage, card, this.shoeX, this.shoeY, (this.depthSeq += 1));
    views.push(v);
    this.views.push(v);
    this.layoutSide(to, wait, () => {
      this.ctx.sfx('tap');
      if (faceUp) v.flip();
      onArrive?.();
    });
  }

  /** Spreads the cards of a side, centered; the last one gets the callback. */
  private layoutSide(to: 'player' | 'dealer', wait: number, onArrive?: () => void): void {
    const views = to === 'player' ? this.playerViews : this.dealerViews;
    const y = to === 'player' ? this.playerY : this.dealerY;
    const n = views.length;
    const gap = Math.min(CARD_W * 0.8, (this.stage.width - 120 - CARD_W) / Math.max(1, n - 1));
    const x0 = this.stage.cx - ((n - 1) * gap) / 2;
    views.forEach((v, i) => {
      const last = i === n - 1;
      v.moveTo(
        x0 + i * gap,
        y,
        0,
        last ? 0.26 / this.speed : 0.18,
        last ? wait : 0,
        last ? onArrive : undefined,
      );
    });
  }

  private startHand(): void {
    for (const v of this.views) v.destroy();
    this.views = [];
    this.playerViews = [];
    this.dealerViews = [];
    this.player = [];
    this.dealer = [];
    this.handNo++;
    this.state = 'dealing';
    this.setButtons(false);
    this.updateHandText();
    this.avatar.mood = 'idle';
    this.showBanner(
      this.handsLeft === 1 && this.hands > 1 ? TEXT[this.lang].lastHand : '',
      NEON.yellow,
    );
    const g = 0.2 / this.speed;
    this.deal('player', true, 0);
    this.deal('dealer', true, g);
    this.deal('player', true, 2 * g);
    this.deal('dealer', false, 3 * g, () => {
      this.stage.delay(0.28 / this.speed, () => this.afterDeal());
    });
  }

  private afterDeal(): void {
    if (this.finished) return;
    this.showBanner('', NEON.white);
    if (isBlackjack(this.player) || isBlackjack(this.dealer)) {
      this.state = 'dealer';
      if (isBlackjack(this.dealer)) this.revealHole(() => this.finishHand());
      else this.finishHand();
      return;
    }
    this.state = 'player';
    this.setButtons(true);
  }

  private hit(): void {
    if (this.state !== 'player' || this.finished) return;
    this.state = 'dealing';
    this.setButtons(false);
    this.ctx.haptic('light');
    this.deal('player', true, 0, () => {
      this.stage.delay(0.27 / this.speed, () => {
        if (this.finished) return;
        const v = handValue(this.player).total;
        if (v > 21) this.finishHand();
        else if (v === 21) this.stand(true);
        else {
          this.state = 'player';
          this.setButtons(true);
        }
      });
    });
  }

  private stand(auto = false): void {
    if ((!auto && this.state !== 'player') || this.finished) return;
    this.state = 'dealer';
    this.setButtons(false);
    this.ctx.sfx('whoosh');
    this.revealHole(() => this.dealerPlay());
  }

  private revealHole(then: () => void): void {
    const hole = this.dealerViews[1];
    if (hole && !hole.faceUp) {
      hole.flip();
      this.stage.delay(0.4 / this.speed, then);
    } else then();
  }

  private dealerPlay(): void {
    if (this.finished) return;
    if (dealerDraws(this.dealer)) {
      this.deal('dealer', true, 0.1, () =>
        this.stage.delay(0.3 / this.speed, () => this.dealerPlay()),
      );
      return;
    }
    this.finishHand();
  }

  private finishHand(): void {
    if (this.finished) return;
    const o = compareHands(this.player, this.dealer);
    const tx = TEXT[this.lang];
    const pv = handValue(this.player).total;
    const dv = handValue(this.dealer).total;
    this.state = 'between';
    if (o === 'win') {
      this.showBanner(
        isBlackjack(this.player) ? tx.bj : dv > 21 ? tx.dealerBust : tx.win,
        NEON.yellow,
      );
      this.avatar.mood = 'happy';
      for (const v of this.playerViews) this.stage.burst(v.x, v.y, NEON.yellow, 8, 260);
      this.state = 'done';
      this.win(this.handNo === 1);
      return;
    }
    if (o === 'push') {
      this.pushes++;
      this.showBanner(tx.push, NEON.cyan);
      this.ctx.sfx('tick');
    } else {
      this.handsLeft--;
      this.updateHandText();
      this.avatar.mood = 'sad';
      this.stage.shake(6);
      this.showBanner(
        pv > 21 ? tx.bust : isBlackjack(this.dealer) ? tx.dealerBj : tx.lose,
        NEON.red,
      );
      if (this.handsLeft <= 0) {
        this.state = 'done';
        this.lose();
        return;
      }
    }
    this.stage.delay(1.05 / this.speed, () => {
      if (!this.finished) this.startHand();
    });
  }

  protected override step(dt: number): void {
    for (const v of this.views) v.update(dt, this.speed);
    this.refreshTotals();
    if (this.state === 'player' && this.timeLeftRatio < 0.25) this.avatar.mood = 'scared';
  }

  /** Cards dealt and still animating (driver waits for a settled table). */
  get busy(): boolean {
    return this.views.some((v) => v.moving);
  }
}

/** Test driver: plays through the real buttons, reading the (seeded) shoe. */
function drive(g: BlackjackGame, stage: Stage, step: (dt: number) => void, goal: Goal): void {
  let planned = -1;
  for (let i = 0; i < 60 * 60 && !g.finished; i++) {
    if (g.state === 'player' && !g.busy) {
      if (planned < 0)
        planned = planHits(g.shoe, g.shoe.pos, g.player, g.dealer, g.handsLeft, goal);
      if (planned > 0) {
        planned--;
        stage.tap(g.hitBtn.bg);
      } else {
        planned = -1;
        stage.tap(g.standBtn.bg);
      }
    }
    if (g.state !== 'player' && g.state !== 'dealing') planned = -1;
    step(1 / 60);
  }
}

export default defineMiniGame({
  id: 'blackjack',
  name: { fr: 'Blackjack', en: 'Blackjack' },
  category: 'logic',
  instruction: { fr: 'Gagne une main de blackjack !', en: 'Win one hand of blackjack!' },
  help: {
    fr: 'Approche 21 sans dépasser. Plus que le croupier = gagné. As = 1 ou 11.',
    en: 'Get close to 21 without going over. Beat the dealer to win. Ace = 1 or 11.',
  },
  create: () => new BlackjackGame(),
  // One hand ~40-48% (excluding ties, replayed) depending on the strategy; several hands.
  simulateSuccessRate: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const hand = 0.4 + 0.08 * skill;
    const rushed = 1 - 0.08 * Math.min(1.25, d) * (1 - skill);
    return Math.min(0.97, (1 - Math.pow(1 - hand, p.hands)) * rushed);
  },
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    // Expected hands played until the first win, ~4 s each.
    const hand = 0.4 + 0.08 * skill;
    const played = Math.min(p.hands, 1 / hand);
    return Math.min(p.hands * p.per, played * (4.6 - skill));
  },
  testDriver: {
    solve(game, stage, step) {
      drive(game as BlackjackGame, stage, step, 'win');
    },
    fail(game, stage, step) {
      drive(game as BlackjackGame, stage, step, 'lose');
    },
  },
});
