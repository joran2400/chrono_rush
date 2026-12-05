import { mix, NEON } from './palette';
import type { RectNode, Stage, StageNode } from './Stage';

export interface ChoiceButton {
  bg: RectNode;
  label: StageNode;
  index: number;
}

/** Accent of each answer slot (never red / green: those mean wrong / right). */
const ACCENTS = [NEON.blue, NEON.purple, NEON.cyan, NEON.orange];

/** Idle fill of the answer button `i`: a soft tinted panel. */
export function choiceFill(i: number): number {
  return mix(ACCENTS[i % ACCENTS.length], NEON.panel, 0.55);
}

/**
 * Answer buttons for quiz-like games: 2 answers = one row, 3-4 = 2x2 grid.
 * Buttons are tagged 'choice' with data.index for test drivers.
 * Look: glossy tinted cards with a soft shadow, popping in one after the other.
 */
export function choiceButtons(
  stage: Stage,
  labels: string[],
  top: number,
  onPick: (index: number, button: ChoiceButton) => void,
): ChoiceButton[] {
  const cols = 2;
  const rows = Math.ceil(labels.length / cols);
  const w = Math.min(320, (stage.width - 60) / cols - 20);
  const h = labels.length <= 2 ? 180 : 150;
  const out: ChoiceButton[] = [];
  labels.forEach((text, i) => {
    const x = stage.cx + ((i % cols) - (cols - 1) / 2) * (w + 24);
    const y = top + Math.floor(i / cols) * (h + 24) + h / 2 - ((rows - 1) * 0) / 2;
    const accent = ACCENTS[i % ACCENTS.length];
    const bg = stage.rect(x, y, w, h, {
      fill: choiceFill(i),
      stroke: accent,
      strokeWidth: 3,
      strokeAlpha: 0.45,
      radius: 24,
      shadow: 6,
      shine: true,
    });
    bg.hitPadding = 6;
    const size = text.length > 14 ? 30 : text.length > 9 ? 36 : 44;
    const label = stage.text(x, y, text, { size, color: NEON.white, wrapWidth: w - 24 });
    // Pop-in (starts at 0.7 so the button stays tappable from the first frame).
    for (const n of [bg, label]) {
      n.scale = 0.7;
      n.alpha = 0;
      stage.tween(n, { scale: 1, alpha: 1 }, 0.25, 'backOut', undefined, i * 0.05);
    }
    const btn: ChoiceButton = { bg, label, index: i };
    bg.setTag('choice', { index: i });
    bg.onTap(() => onPick(i, btn));
    out.push(btn);
  });
  return out;
}

/** Feedback helpers shared by the quiz-like games. */
export function markWrong(stage: Stage, btn: ChoiceButton): void {
  btn.bg.setStyle({ fill: NEON.red, stroke: NEON.white, strokeAlpha: 0.6 });
  // A tap may land mid pop-in: the new scale tween replaces it, so settle alpha.
  btn.bg.alpha = btn.label.alpha = 1;
  btn.bg.scale = 0.92;
  stage.tween(btn.bg, { scale: 1 }, 0.25, 'backOut');
}

export function markRight(stage: Stage, btn: ChoiceButton, strong = true): void {
  btn.bg.setStyle(
    strong
      ? { fill: NEON.green, stroke: NEON.white, strokeAlpha: 0.6 }
      : {
          fill: mix(NEON.green, NEON.panel, 0.4),
          stroke: NEON.green,
          strokeWidth: 8,
          strokeAlpha: 1,
        },
  );
  btn.bg.alpha = btn.label.alpha = 1;
  btn.bg.scale = 1.08;
  btn.label.scale = 1.08;
  stage.tween(btn.bg, { scale: 1 }, 0.3, 'backOut');
  stage.tween(btn.label, { scale: 1 }, 0.3, 'backOut');
}
