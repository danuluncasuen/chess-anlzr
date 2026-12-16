// How hard a move was to find, so the rating estimate can credit hard positions (see playAccuracy).
import { Chess, type PieceSymbol } from 'chess.js'

/**
 * Positions where Stockfish's best move is this much (winning chances, 0..1) better than its
 * second-best start to count as hard; at HARD_GAP and beyond they're as hard as it gets. Below
 * EASY_GAP several moves are about as good, so there's nothing special to find.
 */
export const EASY_GAP = 0.05
export const HARD_GAP = 0.3

/** At or above this difficulty a move counts as hard to find, for the explanation in the verdict. */
export const HARD = 0.5

/**
 * How hard the position was to play (0 = easy, 1 = only one move holds and it's far better than
 * anything else), from the gap between Stockfish's best and second-best moves. Forced and obvious
 * moves are never hard, however big the gap: positions with at most 3 legal moves, and recaptures
 * on the square the opponent just captured on.
 */
export function moveDifficulty(m: {
  fenBefore: string
  bestMoveUci: string | null
  winProbBefore: number
  secondBestWinProb: number | null
  /** The opponent's move just before, if any. */
  previous: { uci: string; captured: PieceSymbol | null } | null
}): number {
  if (m.secondBestWinProb === null || !m.bestMoveUci) return 0
  const gap = m.winProbBefore - m.secondBestWinProb
  if (gap <= EASY_GAP) return 0
  const recapture = !!m.previous?.captured && m.bestMoveUci.slice(2, 4) === m.previous.uci.slice(2, 4)
  if (recapture || new Chess(m.fenBefore).moves().length <= 3) return 0
  return Math.min(1, (gap - EASY_GAP) / (HARD_GAP - EASY_GAP))
}
