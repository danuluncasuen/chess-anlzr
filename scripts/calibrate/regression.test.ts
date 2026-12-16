import { describe, expect, it } from 'vitest'
import { correlation, fitRidge, predict } from './regression'

describe('fitRidge', () => {
  // y = 3 + 2·a − 0.5·b, exactly.
  const xs = [
    [1, 4],
    [2, 1],
    [3, 7],
    [4, 2],
    [5, 5],
    [6, 3],
  ]
  const ys = xs.map(([a, b]) => 3 + 2 * a! - 0.5 * b!)

  it('recovers an exact linear relation without shrinkage', () => {
    const model = fitRidge(xs, ys, 0)
    expect(predict(model, [10, 0])).toBeCloseTo(23, 6)
    expect(predict(model, [0, 10])).toBeCloseTo(-2, 6)
  })

  it('shrinks the fit toward the mean as lambda grows', () => {
    const tight = fitRidge(xs, ys, 0)
    const loose = fitRidge(xs, ys, 100)
    const spread = (m: typeof tight) => Math.abs(predict(m, [10, 0]) - m.intercept)
    expect(spread(loose)).toBeLessThan(spread(tight))
  })
})

describe('correlation', () => {
  it('is 1 for a perfect positive relation and -1 for a negative one', () => {
    expect(correlation([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 10)
    expect(correlation([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1, 10)
  })
})
