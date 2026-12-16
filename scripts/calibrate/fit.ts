// Fits the rating model on the analyzed sample and compares it, on held-out games, with the
// estimate the app uses today. Writes the fitted models to calibration/model.json.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { playAccuracy } from '../../src/analysis/accuracy'
import { classifyGame } from '../../src/analysis/classify'
import { playerMetrics, type PlayerMetrics } from '../../src/analysis/metrics'
import { estimateGameRating } from '../../src/analysis/rating'
import type { Color } from '../../src/types'
import { readAnalyses } from './analyze'
import { BAND_COUNT, bandLabel, bandOf, readGames, TIME_CLASSES } from './crawl'
import { correlation, fitRidge, predict } from './regression'

interface Sample {
  game: number
  timeClass: string
  rating: number
  metrics: PlayerMetrics
  /** Difficulty-adjusted accuracy (the uncommitted rule this model replaces). */
  play: number
}

export const FEATURES = [
  'accuracy',
  'ln(1 + ACPL)',
  'blunders/move',
  'mistakes/move',
  'inaccuracies/move',
  'best-move rate',
  'tactics found',
  'tactical share',
] as const

/** The model's inputs for one player-game; `tacticsDefault` stands in when there were no tactics. */
export function features(m: PlayerMetrics, tacticsDefault: number): number[] {
  return [
    m.accuracy,
    Math.log1p(m.acpl),
    m.blunderRate,
    m.mistakeRate,
    m.inaccuracyRate,
    m.bestRate,
    m.tacticsFound ?? tacticsDefault,
    m.tactical / m.moves,
  ]
}

const LAMBDAS = [0.3, 1, 3, 10, 30]
const FOLDS = 5

export function fit(dataDir: string): void {
  const games = readGames(dataDir)
  const analyses = readAnalyses(dataDir)
  const samples: Sample[] = []
  games.forEach((g, i) => {
    const analysis = analyses.get(g.uuid)
    if (!analysis) return
    let moves
    try {
      moves = classifyGame(g.pgn, analysis)
    } catch {
      return
    }
    for (const color of ['white', 'black'] as Color[]) {
      const metrics = playerMetrics(moves, color)
      const play = playAccuracy(moves, color)
      if (metrics && play !== null && metrics.moves >= 5) {
        samples.push({ game: i, timeClass: g.timeClass, rating: g[color].rating, metrics, play })
      }
    }
  })
  console.log(`${samples.length} player-games from ${analyses.size} analyzed games\n`)

  const report: Record<string, unknown> = {}
  const header = 'model'.padEnd(34) + 'MAE'.padStart(7) + 'median'.padStart(8) + 'r'.padStart(7)
  for (const tc of TIME_CLASSES) {
    const set = samples.filter((s) => s.timeClass === tc)
    if (set.length < 40) {
      console.log(`${tc}: only ${set.length} player-games, skipped\n`)
      continue
    }
    const tacticsDefault = mean(set.flatMap((s) => (s.metrics.tacticsFound === null ? [] : [s.metrics.tacticsFound])))
    const x = set.map((s) => features(s.metrics, tacticsDefault))
    const y = set.map((s) => Math.log(s.rating))
    const fold = set.map((s) => s.game % FOLDS)

    const lambda = bestLambda(x, y, fold)
    const full = crossValidate(x, y, fold, lambda)
    const accOnly = crossValidate(
      x.map((r) => [r[0]!]),
      y,
      fold,
      lambda,
    )
    const appNow = set.map((s) => Math.log(estimateGameRating(s.metrics.accuracy)))
    const branch = set.map((s) => Math.log(estimateGameRating(s.play)))

    console.log(`${tc} · ${set.length} player-games · ratings ${Math.min(...set.map((s) => s.rating))}–${Math.max(...set.map((s) => s.rating))}`)
    console.log(header)
    for (const [name, pred] of [
      ['app today (accuracy curve)', appNow],
      ['difficulty branch (uncommitted)', branch],
      ['accuracy only, refit', accOnly],
      [`all metrics (λ=${lambda})`, full],
    ] as const) {
      const errors = pred.map((p, i) => Math.abs(Math.exp(p) - set[i]!.rating))
      console.log(
        name.padEnd(34) +
          String(Math.round(mean(errors))).padStart(7) +
          String(Math.round(median(errors))).padStart(8) +
          correlation(pred, y).toFixed(2).padStart(7),
      )
    }

    // How the held-out predictions of the full model sit against the real rating, band by band.
    console.log('\n  band        n   rated  predicted')
    for (let band = 0; band < BAND_COUNT; band++) {
      const idx = set.flatMap((s, i) => (bandOf(s.rating) === band ? [i] : []))
      if (!idx.length) continue
      console.log(
        `  ${bandLabel(band).padEnd(10)}${String(idx.length).padStart(3)}${String(Math.round(mean(idx.map((i) => set[i]!.rating)))).padStart(8)}${String(Math.round(mean(idx.map((i) => Math.exp(full[i]!))))).padStart(11)}`,
      )
    }

    const model = fitRidge(x, y, lambda)
    const residualSd = Math.sqrt(mean(full.map((p, i) => (p - y[i]!) ** 2)))
    console.log('\n  weights (standardized):')
    FEATURES.forEach((f, j) => console.log(`    ${f.padEnd(20)} ${model.weights[j]!.toFixed(3).padStart(7)}`))
    console.log(`  residual SD ${residualSd.toFixed(3)} (×${Math.exp(residualSd).toFixed(2)} either way)\n`)
    report[tc] = { samples: set.length, lambda, tacticsDefault, residualSd, model }
  }

  const out = join(dataDir, 'model.json')
  writeFileSync(out, JSON.stringify({ features: FEATURES, fittedAt: new Date().toISOString(), ...report }, null, 2))
  console.log(`Wrote ${out}`)
}

/** Held-out predictions: each fold predicted by a model fitted on the other folds. */
function crossValidate(x: number[][], y: number[], fold: number[], lambda: number): number[] {
  const pred = new Array<number>(y.length)
  for (let f = 0; f < FOLDS; f++) {
    const train = y.flatMap((_, i) => (fold[i] === f ? [] : [i]))
    const model = fitRidge(
      train.map((i) => x[i]!),
      train.map((i) => y[i]!),
      lambda,
    )
    y.forEach((_, i) => {
      if (fold[i] === f) pred[i] = predict(model, x[i]!)
    })
  }
  return pred
}

function bestLambda(x: number[][], y: number[], fold: number[]): number {
  const mse = (l: number) => mean(crossValidate(x, y, fold, l).map((p, i) => (p - y[i]!) ** 2))
  return LAMBDAS.reduce((best, l) => (mse(l) < mse(best) ? l : best))
}

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[s.length >> 1]!
}
