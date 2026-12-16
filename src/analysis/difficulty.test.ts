import { describe, expect, it } from 'vitest'
import { moveDifficulty } from './difficulty'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
/** Black king in check from the rook on h1: only Kg8 and Kg7. */
const FORCED = '7k/8/8/8/8/8/8/K6R b - - 0 1'

const position = (gap: number, overrides: Partial<Parameters<typeof moveDifficulty>[0]> = {}) =>
  moveDifficulty({
    fenBefore: START,
    bestMoveUci: 'e2e4',
    winProbBefore: 0.6,
    secondBestWinProb: 0.6 - gap,
    previous: null,
    ...overrides,
  })

describe('moveDifficulty', () => {
  it('grows with the gap between the best and second-best moves', () => {
    expect(position(0.02)).toBe(0) // several moves about as good
    expect(position(0.175)).toBeCloseTo(0.5, 5)
    expect(position(0.3)).toBe(1)
    expect(position(0.6)).toBe(1)
  })

  it('is 0 without a second-best score', () => {
    expect(position(0, { secondBestWinProb: null })).toBe(0)
  })

  it('is 0 for forced moves and recaptures, however big the gap', () => {
    expect(position(0.5, { fenBefore: FORCED, bestMoveUci: 'h8g8' })).toBe(0)
    expect(position(0.5, { previous: { uci: 'd7e4', captured: 'p' } })).toBe(0) // takes back on e4
    expect(position(0.5, { previous: { uci: 'd7d5', captured: null } })).toBe(1)
  })
})
