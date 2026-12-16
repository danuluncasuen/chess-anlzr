// Ridge regression on standardized features: small, dependency-free, enough for a handful of
// features and a few thousand samples.

export interface LinearModel {
  /** Feature means and standard deviations used to standardize inputs. */
  mean: number[]
  std: number[]
  /** Weights on the standardized features, and the intercept. */
  weights: number[]
  intercept: number
}

/** Fits y ≈ intercept + Σ weights·standardized(x), shrinking weights toward 0 by `lambda`. */
export function fitRidge(xs: number[][], ys: number[], lambda: number): LinearModel {
  const n = xs.length
  const k = xs[0]?.length ?? 0
  if (n === 0 || ys.length !== n) throw new Error('fitRidge needs as many targets as samples')
  const mean = Array.from({ length: k }, (_, j) => xs.reduce((s, x) => s + x[j]!, 0) / n)
  const std = mean.map((m, j) => Math.sqrt(xs.reduce((s, x) => s + (x[j]! - m) ** 2, 0) / n) || 1)
  const z = xs.map((x) => x.map((v, j) => (v - mean[j]!) / std[j]!))
  const yMean = ys.reduce((s, y) => s + y, 0) / n

  // Normal equations: (ZᵀZ + λI) w = Zᵀ(y − ȳ).
  const a = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => z.reduce((s, r) => s + r[i]! * r[j]!, 0) + (i === j ? lambda : 0)),
  )
  const b = Array.from({ length: k }, (_, i) => z.reduce((s, r, t) => s + r[i]! * (ys[t]! - yMean), 0))
  return { mean, std, weights: solve(a, b), intercept: yMean }
}

export function predict(model: LinearModel, x: number[]): number {
  return x.reduce((s, v, j) => s + model.weights[j]! * ((v - model.mean[j]!) / model.std[j]!), model.intercept)
}

/** Pearson correlation. */
export function correlation(a: number[], b: number[]): number {
  const n = a.length
  const ma = a.reduce((s, x) => s + x, 0) / n
  const mb = b.reduce((s, x) => s + x, 0) / n
  let sab = 0
  let saa = 0
  let sbb = 0
  for (let i = 0; i < n; i++) {
    sab += (a[i]! - ma) * (b[i]! - mb)
    saa += (a[i]! - ma) ** 2
    sbb += (b[i]! - mb) ** 2
  }
  return sab / Math.sqrt(saa * sbb)
}

/** Solves a·x = b by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const k = b.length
  const m = a.map((row, i) => [...row, b[i]!])
  for (let col = 0; col < k; col++) {
    let pivot = col
    for (let r = col + 1; r < k; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r
    ;[m[col], m[pivot]] = [m[pivot]!, m[col]!]
    for (let r = col + 1; r < k; r++) {
      const f = m[r]![col]! / m[col]![col]!
      for (let c = col; c <= k; c++) m[r]![c]! -= f * m[col]![c]!
    }
  }
  const x = new Array<number>(k).fill(0)
  for (let r = k - 1; r >= 0; r--) {
    let s = m[r]![k]!
    for (let c = r + 1; c < k; c++) s -= m[r]![c]! * x[c]!
    x[r] = s / m[r]![r]!
  }
  return x
}
