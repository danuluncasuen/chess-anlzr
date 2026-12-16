// Per-game measures of how a player played, the inputs to the rating model (see rating.ts and
// scripts/calibrate). Computed the same way in the app and in the calibration scripts.
import type { Color } from '../types'
import { gameAccuracy } from './accuracy'
import type { MoveAnalysis } from './classify'
import { HARD } from './difficulty'

/** Moves played before this ply count as opening theory and are skipped (there's no opening book). */
export const SKIP_PLIES = 8
/** Positions already decided (either side ahead by more than this, or a mate on the board) are skipped. */
export const DECIDED_CP = 500
/** A single move's centipawn loss counts at most this much in the average. */
export const MAX_MOVE_LOSS = 500
/** A move this close to the engine's best (centipawns) counts as a best move. */
export const BEST_MARGIN_CP = 10
/** A tactical position's move counts as found if it lost at most this much winning chance. */
export const FOUND_LOSS = 0.02

export interface PlayerMetrics {
  /** The player's moves counted (after skipping the opening and decided positions). */
  moves: number
  /** Average centipawn loss per counted move. */
  acpl: number
  /** Blunders, mistakes and inaccuracies per counted move. */
  blunderRate: number
  mistakeRate: number
  inaccuracyRate: number
  /** Share of counted moves that were the engine's or within BEST_MARGIN_CP of it. */
  bestRate: number
  /** Counted moves in tactical positions: only one move held, far better than the rest. */
  tactical: number
  /** Share of those the player found, or null if there were none. */
  tacticsFound: number | null
  /** The game accuracy (all moves, Lichess formula). */
  accuracy: number
}

/** How `color` played in a game, or null if they made no counted moves. */
export function playerMetrics(moves: MoveAnalysis[], color: Color): PlayerMetrics | null {
  const accuracy = gameAccuracy(moves, color)
  const counted = moves.filter((m) => m.color === color && m.ply > SKIP_PLIES && !isDecided(m))
  if (accuracy === null || counted.length === 0) return null

  const share = (test: (m: MoveAnalysis) => boolean) => counted.filter(test).length / counted.length
  const tactical = counted.filter((m) => m.difficulty >= HARD)
  return {
    moves: counted.length,
    acpl: counted.reduce((s, m) => s + Math.min(MAX_MOVE_LOSS, m.centipawnLoss), 0) / counted.length,
    blunderRate: share((m) => m.class === 'blunder'),
    mistakeRate: share((m) => m.class === 'mistake'),
    inaccuracyRate: share((m) => m.class === 'inaccuracy'),
    bestRate: share((m) => m.centipawnLoss <= BEST_MARGIN_CP),
    tactical: tactical.length,
    tacticsFound: tactical.length ? tactical.filter((m) => m.winProbLoss <= FOUND_LOSS).length / tactical.length : null,
    accuracy,
  }
}

/** Whether the position before the move was already decided. */
function isDecided(m: MoveAnalysis): boolean {
  const s = m.evalBefore
  return s.type === 'mate' || Math.abs(s.value) > DECIDED_CP
}
