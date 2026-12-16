import { describe, expect, it } from 'vitest'
import { bandLabel, bandOf, plyCount } from './crawl'

describe('bandOf', () => {
  it('puts ratings in 200-point bands from 400 to 2600', () => {
    expect(bandOf(400)).toBe(0)
    expect(bandOf(599)).toBe(0)
    expect(bandOf(1250)).toBe(4)
    expect(bandOf(2599)).toBe(10)
    expect(bandLabel(4)).toBe('1200–1400')
  })

  it('leaves ratings outside the bands out', () => {
    expect(bandOf(399)).toBeNull()
    expect(bandOf(2600)).toBeNull()
  })
})

describe('plyCount', () => {
  it('counts moves only, ignoring headers, clock comments, move numbers and the result', () => {
    const pgn = '[Event "Live Chess"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
    expect(plyCount(pgn)).toBe(7)
  })
})
