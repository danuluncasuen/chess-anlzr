// Accuracy as Lichess computes it (https://lichess.org/page/accuracy, lila's AccuracyPercent.scala).
import type { Color } from '../types'
import { winProbability, type MoveAnalysis } from './classify'

/**
 * Accuracy of one move (0..100) from the drop in the mover's winning chances,
 * both in percent. No drop = 100; a 10-point drop ≈ 63; a 30-point drop ≈ 24.
 */
export function moveAccuracy(winPctBefore: number, winPctAfter: number): number {
  const drop = Math.max(0, winPctBefore - winPctAfter)
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * drop) - 3.166924740191411
  return Math.min(100, Math.max(0, raw))
}

/**
 * A player's accuracy over a game (0..100), or null if they made no moves.
 * The mean of two averages of their move accuracies:
 * - weighted by how volatile the game was around each move, so quiet moves count less;
 * - harmonic, so a few big blunders pull the result down hard.
 */
export function gameAccuracy(moves: MoveAnalysis[], color: Color): number | null {
  return accuracyOver(moves, color, (m) => ({
    accuracy: moveAccuracy(m.winProbBefore * 100, m.winProbAfter * 100),
    weight: 1,
  }))
}

/**
 * Of the winning chances lost by missing a hard-to-find move, the share that counts against the
 * player: only the best move kept them, so missing it is forgiven half of the gap to the
 * second-best move (scaled by how hard the position was).
 */
export const HARD_MISS_SHARE = 0.5

/**
 * The typical gain of playAccuracy over gameAccuracy (median over 72 player-games of 700–1250
 * rated chess.com players, 2026-11-12), taken back off so an ordinary game keeps its estimate and
 * the rating calibration (made on plain accuracy) still holds: only games harder or easier than
 * usual move.
 */
export const TYPICAL_DIFFICULTY_GAIN = 0.7

/**
 * Accuracy with the difficulty of the moves taken into account (0..100), for the rating estimates;
 * null if the player made no moves. Like gameAccuracy, except that:
 * - missing a hard-to-find move costs less: see HARD_MISS_SHARE;
 * - hard positions count up to twice as much, so finding the one move that holds earns more;
 * - the typical gain from both is taken back off (TYPICAL_DIFFICULTY_GAIN).
 */
export function playAccuracy(moves: MoveAnalysis[], color: Color): number | null {
  const raw = accuracyOver(moves, color, (m) => {
    const drop = Math.max(0, m.winProbBefore - m.winProbAfter)
    const gap = m.secondBestWinProb === null ? 0 : Math.max(0, m.winProbBefore - m.secondBestWinProb)
    const forgiven = (1 - HARD_MISS_SHARE) * m.difficulty * Math.min(drop, gap)
    return { accuracy: moveAccuracy(100, 100 - (drop - forgiven) * 100), weight: 1 + m.difficulty }
  })
  return raw === null ? null : Math.min(100, Math.max(0, raw - TYPICAL_DIFFICULTY_GAIN))
}

/** The accuracy formula above, with each move's accuracy and extra weight given by `score`. */
function accuracyOver(
  moves: MoveAnalysis[],
  color: Color,
  score: (m: MoveAnalysis) => { accuracy: number; weight: number },
): number | null {
  if (moves.length === 0) return null

  // White's winning chances (%) at every position, start included.
  const winPcts = [
    winProbability(moves[0]!.evalBefore) * 100,
    ...moves.map((m) => winProbability(m.evalAfter) * 100),
  ]
  const volatility = volatilityWeights(winPcts)

  const scored = moves.flatMap((m, i) => {
    if (m.color !== color) return []
    const { accuracy, weight } = score(m)
    return [{ accuracy, weight: volatility[i]! * weight }]
  })
  if (scored.length === 0) return null

  const weightSum = scored.reduce((s, x) => s + x.weight, 0)
  const weighted = scored.reduce((s, x) => s + x.accuracy * x.weight, 0) / weightSum
  // A move with 0 accuracy makes the harmonic mean 0 (1/0 = Infinity), as in Lichess.
  const harmonic = scored.length / scored.reduce((s, x) => s + 1 / x.accuracy, 0)
  return (weighted + harmonic) / 2
}

/**
 * One weight per move: the standard deviation of winning chances in a window of
 * positions around it, clamped to 0.5..12. Window size grows with game length (2..8).
 */
function volatilityWeights(winPcts: number[]): number[] {
  const moveCount = winPcts.length - 1
  const size = Math.min(8, Math.max(2, Math.floor(moveCount / 10)))
  const first = winPcts.slice(0, size)
  const windows: number[][] = [
    // Pad the start so every move gets a window.
    ...Array.from({ length: Math.min(size, winPcts.length) - 2 }, () => first),
    ...Array.from({ length: Math.max(0, winPcts.length - size + 1) }, (_, i) =>
      winPcts.slice(i, i + size),
    ),
  ]
  return windows.slice(0, moveCount).map((w) => Math.min(12, Math.max(0.5, stdDev(w))))
}

function stdDev(xs: number[]): number {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length)
}

/** Accuracy at or below this shows as red, at or above ACCURACY_GREEN as green, a smooth scale between. */
const ACCURACY_RED = 55
const ACCURACY_GREEN = 92
const RED_HUE = 0
const GREEN_HUE = 130

/** A color hue (0 = red … 130 = green) for a game's accuracy, for coloring how well it was played. */
export function accuracyHue(accuracy: number): number {
  const t = (accuracy - ACCURACY_RED) / (ACCURACY_GREEN - ACCURACY_RED)
  return Math.round(RED_HUE + Math.min(1, Math.max(0, t)) * (GREEN_HUE - RED_HUE))
}

/** A word for how well a game was played, by accuracy (shown with the color, so it's never color alone). */
export function accuracyWord(accuracy: number): string {
  if (accuracy >= 90) return 'excellent'
  if (accuracy >= 80) return 'good'
  if (accuracy >= 70) return 'decent'
  if (accuracy >= 60) return 'shaky'
  return 'poor'
}
