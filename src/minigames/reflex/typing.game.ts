import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * TAPE LES MOTS / TYPING - type 2 to 5 short words on an on-screen keyboard
 * (AZERTY in French, QWERTY in English). Typed letters turn green; a single
 * wrong key is fatal: it flashes red, the tile shows the wrong letter and
 * shakes, then the game is lost. Higher levels: more and longer words, less
 * time per letter.
 */
const LEVELS = [
  { words: 2, minLen: 3, maxLen: 4, perLetter: 0.85 },
  { words: 3, minLen: 3, maxLen: 5, perLetter: 0.75 },
  { words: 3, minLen: 4, maxLen: 6, perLetter: 0.66 },
  { words: 4, minLen: 4, maxLen: 7, perLetter: 0.58 },
  { words: 5, minLen: 5, maxLen: 7, perLetter: 0.5 },
];

/** Delay between the fatal wrong key and the failure (time to see the mistake). */
const FAIL_DELAY = 0.45;

/** Common words, written without accents (typed as shown). */
const RAW_WORDS: Record<Lang, string> = {
  fr: `ami bol bus cou dos eau feu fil jeu jus lac lit mer mur nez nid nom oie pot riz roi sac
    sel sol vin ver art but cri gaz mot rat rue sud zoo axe coq ski
    banc bleu bois chat ciel clef cour dent doux film four gris haut jour lait lion lune main
    midi miel mois mont moto neuf noir nord nuit ours page pain papa pied port roue rose seau
    soir taxi tour vase vent vert loup chou joue kiwi lama pull robe yeux ange cube
    dame gare jupe mode note pont puce rire vote zone
    arbre avion balle blanc carte champ chien clown coeur court crabe danse douze fleur froid
    fruit gants glace grand image jambe jaune lampe lapin livre magie maman matin monde nuage
    orage ombre ongle panda photo piano pizza plage pluie poire porte poule prune radio reine
    robot route ruban sable sapin sirop singe soupe sport sucre table tapis tarte temps terre
    tigre train vache ville vingt coton forme heure ligne momie neige olive pomme pouce rouge
    salon stylo tasse tente verre ruche bague jouet rayon
    bateau bonbon cahier camion canard carton chaise chemin cheval cochon crayon dragon enfant
    fraise girafe jambon jardin lettre maison mouton nombre orange papier pirate poulet prince
    renard soleil souris tomate violon voyage bougie citron cerise dessin garage moulin oiseau
    pigeon raisin requin tortue valise bouton banane salade cadeau castor
    abeille biscuit chanson docteur fromage guitare musique poisson sorcier tambour voiture
    cuisine vanille journal chapeau couleur dauphin licorne magasin oreille panneau pompier
    serpent tableau trousse village fourmi hibou`,
  en: `cat dog sun sea sky ice egg arm leg eye ear cup bag bed box car bus van map pen key toy
    hat fox owl bee ant cow pig hen jam tea pie art fun red sad big top day
    book tree moon star rain snow wind fire milk rice cake fish bear wolf duck lion frog crab
    door wall roof lamp bowl fork ship boat bike game ball song road city park farm
    hand foot head nose neck back king girl baby time year week hour gold blue pink gray
    house table water bread sugar apple lemon grape juice honey pizza pasta horse sheep mouse
    tiger zebra camel snake shark whale eagle beach river field plant earth cloud storm music
    dance train plane truck clock chair shelf glass plate knife spoon piano party magic
    dream smile happy green black white brown queen child sport movie photo light
    night heart tooth mouth phone robot candy
    banana orange tomato carrot butter cheese cookie monkey rabbit turtle parrot spider
    garden forest island bridge castle school pencil window mirror bottle basket guitar violin
    rocket planet dragon pirate wizard friend mother father sister summer winter autumn
    flower button candle puzzle circle square silver yellow purple coffee dinner
    chicken giraffe dolphin penguin octopus kitchen bedroom picture blanket teacher doctor
    rainbow thunder morning evening library village country captain monster unicorn
    balloon popcorn pumpkin cabbage lettuce diamond crystal blossom feather lantern`,
};

/** Clean lists: lowercase letters only, 3 to 7 letters, no duplicates. */
export const WORDS: Record<Lang, string[]> = {
  fr: [...new Set(RAW_WORDS.fr.split(/\s+/).filter((w) => /^[a-z]{3,7}$/.test(w)))],
  en: [...new Set(RAW_WORDS.en.split(/\s+/).filter((w) => /^[a-z]{3,7}$/.test(w)))],
};

const LAYOUTS: Record<Lang, string[]> = {
  fr: ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN'],
  en: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
};

const NEXT: Record<Lang, string> = { fr: 'Ensuite :', en: 'Next:' };
const WARNING: Record<Lang, string> = {
  fr: 'Une seule erreur = perdu !',
  en: 'One mistake = game over!',
};

interface Key {
  bg: RectNode;
  label: TextNode;
  letter: string;
}

export class TypingGame extends MiniGame {
  words: string[] = [];
  wordIndex = 0;
  charIndex = 0;
  mistakes = 0;
  /** Wrong key typed: the game is about to fail, input is ignored. */
  wrongKey: string | null = null;
  keys: Key[] = [];
  private tiles: Array<{ bg: RectNode; label: TextNode }> = [];
  private chips: RectNode[] = [];
  private nextLabel!: TextNode;
  private tileY = 0;
  private lang: Lang = 'fr';

  /** The letter the player must type now (uppercase). */
  get expected(): string {
    return this.words[this.wordIndex]?.[this.charIndex] ?? '';
  }

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.lang = this.ctx.lang;
    const count = Math.round(p.words);
    const minLen = Math.round(p.minLen);
    const maxLen = Math.round(p.maxLen);
    const pool = WORDS[this.lang].filter((w) => w.length >= minLen && w.length <= maxLen);
    this.words = this.rng
      .shuffle(pool)
      .slice(0, count)
      .map((w) => w.toUpperCase());
    const letters = this.words.reduce((a, w) => a + w.length, 0);
    this.timeLimit = 1.5 + letters * p.perLetter + count * 0.3;

    const st = this.stage;
    const H = st.height;
    const kbTop = H - 330;
    this.tileY = Math.max(240, Math.min(H * 0.4, kbTop - 250));

    // Word chips (progress), top.
    const chipW = Math.min(130, (st.width - 60) / count - 12);
    this.words.forEach((w, i) => {
      const x = st.cx + (i - (count - 1) / 2) * (chipW + 12);
      const chip = st.rect(x, 70, chipW, 44, {
        fill: mix(NEON.purple, NEON.panel, 0.6),
        radius: 22,
        shadow: 4,
      });
      chip.setDepth(1);
      const t = st.text(x, 70, w, { size: w.length > 6 ? 20 : 24, color: NEON.dim });
      t.setDepth(2);
      this.chips.push(chip);
    });

    // Warning: a mistake is fatal.
    st.text(st.cx, this.tileY + 100, WARNING[this.lang], { size: 26, color: NEON.red }).setDepth(2);
    this.nextLabel = st.text(st.cx, this.tileY + 170, '', { size: 30, color: NEON.dim });
    this.nextLabel.setDepth(2);

    this.buildKeyboard(kbTop);
    this.showWord();
  }

  private buildKeyboard(top: number): void {
    const st = this.stage;
    const panel = st.rect(st.cx, top + 160, st.width - 12, 328, {
      fill: mix(NEON.panel, NEON.bg, 0.3),
      radius: 30,
      shadow: 6,
    });
    panel.setDepth(3);
    const kw = 62;
    const kh = 88;
    const gap = 8;
    LAYOUTS[this.lang].forEach((row, r) => {
      const y = top + 58 + r * (kh + 12);
      row.split('').forEach((letter, c) => {
        const x = st.cx + (c - (row.length - 1) / 2) * (kw + gap);
        const bg = st.rect(x, y, kw, kh, {
          fill: mix(NEON.blue, NEON.panelLight, 0.65),
          radius: 14,
          shadow: 5,
          shine: true,
          stroke: NEON.white,
          strokeWidth: 2,
          strokeAlpha: 0.15,
        });
        bg.setDepth(4);
        bg.hitPadding = gap / 2;
        bg.setTag('key', { letter });
        const label = st.text(x, y - 2, letter, { size: 38, color: NEON.white });
        label.setDepth(5);
        const key: Key = { bg, label, letter };
        bg.onTap(() => this.press(key));
        this.keys.push(key);
      });
    });
  }

  private showWord(): void {
    for (const t of this.tiles) {
      t.bg.destroy();
      t.label.destroy();
    }
    this.tiles = [];
    const st = this.stage;
    const word = this.words[this.wordIndex];
    const n = word.length;
    const gap = 10;
    const w = Math.min(84, (st.width - 60 - (n - 1) * gap) / n);
    word.split('').forEach((ch, i) => {
      const x = st.cx + (i - (n - 1) / 2) * (w + gap);
      const bg = st.rect(x, this.tileY, w, 104, {
        fill: mix(NEON.cyan, NEON.panel, 0.8),
        radius: 18,
        shadow: 6,
        shine: true,
        stroke: NEON.white,
        strokeWidth: 3,
        strokeAlpha: 0.12,
      });
      bg.setDepth(1);
      const label = st.text(x, this.tileY, ch, { size: 56, color: NEON.white });
      label.setDepth(2);
      for (const node of [bg, label]) {
        node.scale = 0.6;
        node.alpha = 0;
        st.tween(node, { scale: 1, alpha: 1 }, 0.25, 'backOut', undefined, i * 0.03);
      }
      this.tiles.push({ bg, label });
    });
    this.highlight();
    const next = this.words[this.wordIndex + 1];
    this.nextLabel.setText(next ? `${NEXT[this.lang]} ${next}` : '');
    const chip = this.chips[this.wordIndex];
    chip.setStyle({
      fill: mix(NEON.yellow, NEON.panel, 0.45),
      stroke: NEON.yellow,
      strokeWidth: 3,
    });
  }

  /** Outlines the tile of the letter to type. */
  private highlight(): void {
    this.tiles.forEach((t, i) => {
      if (i < this.charIndex) return;
      t.bg.setStyle(
        i === this.charIndex
          ? { stroke: NEON.yellow, strokeWidth: 5, strokeAlpha: 1 }
          : { stroke: NEON.white, strokeWidth: 3, strokeAlpha: 0.12 },
      );
    });
  }

  private bump(node: StageNode, from: number): void {
    node.scale = from;
    this.stage.tween(node, { scale: 1 }, 0.22, 'backOut');
  }

  /** Wrong key: red key, the wrong letter shakes on the tile, then game over. */
  private fatal(key: Key): void {
    this.mistakes++;
    this.wrongKey = key.letter;
    key.bg.setStyle({ fill: NEON.red, stroke: NEON.white, strokeWidth: 3, strokeAlpha: 0.9 });
    this.ctx.sfx('tick');
    this.ctx.haptic('medium');
    this.stage.shake(9);
    const tile = this.tiles[this.charIndex];
    if (tile) {
      tile.bg.setStyle({ fill: NEON.red, stroke: NEON.white, strokeWidth: 4, strokeAlpha: 0.9 });
      tile.label.setText(key.letter).setColor(NEON.white);
      const x0 = tile.bg.x;
      const nodes: StageNode[] = [tile.bg, tile.label];
      for (let i = 0; i < 6; i++) {
        this.stage.delay(i * 0.06, () => {
          for (const n of nodes)
            if (!n.destroyed) n.x = x0 + (i % 2 === 0 ? 14 : -14) * (1 - i / 6);
        });
      }
      this.stage.delay(0.36, () => {
        for (const n of nodes) if (!n.destroyed) n.x = x0;
      });
    }
    this.stage.delay(FAIL_DELAY, () => this.lose());
  }

  private press(key: Key): void {
    if (this.finished || this.wrongKey) return;
    this.bump(key.bg, 0.86);
    this.bump(key.label, 0.86);
    if (key.letter !== this.expected) {
      this.fatal(key);
      return;
    }
    key.bg.setStyle({ fill: NEON.green });
    this.stage.delay(0.15, () => {
      if (!key.bg.destroyed) key.bg.setStyle({ fill: mix(NEON.blue, NEON.panelLight, 0.65) });
    });
    this.ctx.sfx('tap');
    const tile = this.tiles[this.charIndex];
    tile.bg.setStyle({ fill: NEON.green, stroke: NEON.white, strokeWidth: 3, strokeAlpha: 0.5 });
    this.bump(tile.bg, 1.15);
    this.bump(tile.label, 1.15);
    this.charIndex++;
    if (this.charIndex < this.words[this.wordIndex].length) {
      this.highlight();
      return;
    }
    // Word done.
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const chip = this.chips[this.wordIndex];
    chip.setStyle({ fill: NEON.green, stroke: NEON.white, strokeWidth: 2, strokeAlpha: 0.5 });
    this.bump(chip, 1.25);
    for (const t of this.tiles) this.stage.burst(t.bg.x, t.bg.y, NEON.green, 4, 200);
    this.wordIndex++;
    this.charIndex = 0;
    if (this.wordIndex >= this.words.length) {
      this.win(this.mistakes === 0 && this.elapsed < this.timeLimit * 0.6);
      return;
    }
    this.showWord();
  }
}

const avgLetters = (d: number): number => {
  const p = levelParams(LEVELS, d);
  return Math.round(p.words) * ((Math.round(p.minLen) + Math.round(p.maxLen)) / 2);
};

export default defineMiniGame({
  id: 'typing',
  name: { fr: 'Tape les mots', en: 'Type the words' },
  category: 'reflex',
  instruction: { fr: 'Tape les mots !', en: 'Type the words!' },
  help: {
    fr: 'Tape chaque mot lettre par lettre. Attention : une seule faute et c’est perdu !',
    en: 'Type each word letter by letter. Careful: a single wrong key and you lose!',
  },
  create: () => new TypingGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.4),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const limit = 1.5 + avgLetters(d) * p.perLetter + Math.round(p.words) * 0.3;
    return durationFromLimit(skill, limit, 0.5, 0.85);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as TypingGame;
      for (let i = 0; i < 80 && !g.finished; i++) {
        const key = g.keys.find((k) => k.letter === g.expected);
        if (key) stage.tap(key.bg);
        step(0.08);
      }
    },
    fail(game, stage, step) {
      const g = game as TypingGame;
      for (let i = 0; i < 30 && !g.finished; i++) {
        const key = g.keys.find((k) => k.letter !== g.expected);
        if (key) stage.tap(key.bg);
        step(0.05);
      }
    },
  },
});
