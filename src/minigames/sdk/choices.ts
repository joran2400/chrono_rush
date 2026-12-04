import { NEON } from './palette';
import type { RectNode, Stage, StageNode } from './Stage';

export interface ChoiceButton {
  bg: RectNode;
  label: StageNode;
  index: number;
}

/**
 * Answer buttons for quiz-like games: 2 answers = one row, 3-4 = 2x2 grid.
 * Buttons are tagged 'choice' with data.index for test drivers.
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
    const bg = stage.rect(x, y, w, h, {
      fill: NEON.panel,
      stroke: NEON.cyan,
      strokeWidth: 4,
      radius: 22,
    });
    bg.hitPadding = 6;
    const size = text.length > 14 ? 30 : text.length > 9 ? 36 : 44;
    const label = stage.text(x, y, text, { size, color: NEON.white, wrapWidth: w - 24 });
    const btn: ChoiceButton = { bg, label, index: i };
    bg.setTag('choice', { index: i });
    bg.onTap(() => onPick(i, btn));
    out.push(btn);
  });
  return out;
}
