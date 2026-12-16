// Rating calibration: sample chess.com games across ratings and time controls, analyze them like
// the app does, and fit the rating model. Data goes to calibration/ (not committed).
//
//   npm run calibrate -- crawl [players per cell, default 18] [max requests, default 2000]
//   npm run calibrate -- analyze [parallel engines, default: CPU cores − 2]
//   npm run calibrate -- fit
import { mkdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeAll, analyzeShard } from './analyze'
import { crawl } from './crawl'
import { fit } from './fit'

const DATA_DIR = join(process.cwd(), 'calibration')
mkdirSync(DATA_DIR, { recursive: true })
const [command, ...args] = process.argv.slice(2)
const num = (i: number, fallback: number) => (args[i] ? Number(args[i]) : fallback)

switch (command) {
  case 'crawl':
    await crawl(DATA_DIR, { perCell: num(0, 18), maxRequests: num(1, 2000) })
    break
  case 'analyze':
    await analyzeAll(DATA_DIR, fileURLToPath(import.meta.url), num(0, Math.max(1, availableParallelism() - 2)))
    break
  case 'analyze-shard':
    await analyzeShard(DATA_DIR, num(0, 0), num(1, 1))
    process.exit(0)
    break
  case 'fit':
    fit(DATA_DIR)
    break
  default:
    console.log('Usage: npm run calibrate -- crawl | analyze | fit (see scripts/calibrate/cli.ts)')
    process.exitCode = 1
}
