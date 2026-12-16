import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { classifyGame, type MoveAnalysis } from './classify'
import { playerMetrics } from './metrics'

const PGN = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. c3 d6 *'
const level: PositionEval = { score: { type: 'cp', value: 20 }, bestMove: null, depth: 12 }
const base = classifyGame(PGN, {
  gameId: 'g',
  engineId: 'test',
  depth: 12,
  plies: Array.from({ length: 15 }, () => level),
  analyzedAt: 0,
})

/** The game with some of the moves (by ply) changed. */
const withMoves = (changes: Record<number, Partial<MoveAnalysis>>) =>
  base.map((m) => (changes[m.ply] ? { ...m, ...changes[m.ply] } : m))

describe('playerMetrics', () => {
  // White's counted moves are plies 9, 11 and 13; the rest are opening (≤ 8) or Black's.
  const moves = withMoves({
    1: { class: 'blunder', centipawnLoss: 300 }, // opening: skipped
    9: { class: 'blunder', centipawnLoss: 800, winProbLoss: 0.4 }, // counts as 500
    11: { difficulty: 1, winProbLoss: 0 }, // a tactical position, found
    13: { class: 'blunder', centipawnLoss: 300, evalBefore: { type: 'cp', value: 900 } }, // decided: skipped
  })

  it('skips the opening and decided positions, and caps each move’s loss', () => {
    expect(playerMetrics(moves, 'white')).toMatchObject({
      moves: 2,
      acpl: 250,
      blunderRate: 0.5,
      mistakeRate: 0,
      bestRate: 0.5,
      tactical: 1,
      tacticsFound: 1,
    })
  })

  it('counts a missed tactic as not found, and has no tactics share without tactical positions', () => {
    const missed = withMoves({ 11: { difficulty: 1, winProbLoss: 0.3 } })
    expect(playerMetrics(missed, 'white')?.tacticsFound).toBe(0)
    expect(playerMetrics(base, 'black')).toMatchObject({ tactical: 0, tacticsFound: null })
  })

  it('is null for a player with no counted moves', () => {
    expect(playerMetrics(base.slice(0, 8), 'white')).toBeNull()
  })
})
