import { pgnToPositions } from '../chess/positions'
import type { Engine, PositionEval } from '../engine/types'
import type { Analysis, Game } from '../types'

/** Search depth of every analysis (the rating calibration in scripts/calibrate uses the same). */
export const DEFAULT_DEPTH = 12
/**
 * Engine lines per position: the best move and the second-best, so a brilliant move can be told
 * apart from one of several good moves, and hard-to-find moves recognized. Analyses with fewer
 * lines get redone.
 */
export const ANALYSIS_LINES = 2

export interface AnalyzeOptions {
  depth: number
  /** Engine lines per position; 2 also scores the second-best move (for brilliant moves). */
  lines?: number
  signal?: AbortSignal
  /** Called after each position with how many are done out of the total. */
  onProgress?: (done: number, total: number) => void
}

/** Evaluates every position of a game. Rejects with an AbortError if cancelled. */
export async function analyzeGame(
  engine: Engine,
  game: Game,
  { depth, lines = 1, signal, onProgress }: AnalyzeOptions,
): Promise<Analysis> {
  const engineId = await engine.init()
  const { positions } = pgnToPositions(game.pgn)

  const plies: PositionEval[] = []
  for (const fen of positions) {
    plies.push(await engine.evaluate(fen, { depth, lines, signal }))
    onProgress?.(plies.length, positions.length)
  }

  return { gameId: game.id, engineId, depth, lines, plies, analyzedAt: Date.now() }
}
