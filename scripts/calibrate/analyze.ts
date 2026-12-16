// Analyzes the sampled games with the app's own engine settings (Stockfish 19 lite, same depth and
// lines as the app), in parallel child processes, one engine each. Resumable: finished games are
// kept in analyses-<shard>.jsonl and skipped next time.
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ANALYSIS_LINES, analyzeGame, DEFAULT_DEPTH } from '../../src/analysis/analyzeGame'
import type { Analysis, Game } from '../../src/types'
import { readGames, type SampleGame } from './crawl'
import { nodeEngine } from './nodeEngine'

export interface SampleAnalysis {
  uuid: string
  analysis: Analysis
}

export function readAnalyses(dataDir: string): Map<string, Analysis> {
  const done = new Map<string, Analysis>()
  if (!existsSync(dataDir)) return done
  for (const file of readdirSync(dataDir).filter((f) => /^analyses-\d+\.jsonl$/.test(f))) {
    for (const line of readFileSync(join(dataDir, file), 'utf8').split('\n')) {
      if (!line) continue
      const { uuid, analysis } = JSON.parse(line) as SampleAnalysis
      done.set(uuid, analysis)
    }
  }
  return done
}

/** Starts `jobs` worker processes over the games not analyzed yet, and reports progress. */
export async function analyzeAll(dataDir: string, script: string, jobs: number): Promise<void> {
  const games = readGames(dataDir)
  const todo = games.length - readAnalyses(dataDir).size
  console.log(`${games.length} games, ${todo} to analyze with ${jobs} engines (depth ${DEFAULT_DEPTH}, ${ANALYSIS_LINES} lines)`)
  if (todo <= 0) return

  const started = Date.now()
  let finished = 0
  await Promise.all(
    Array.from(
      { length: jobs },
      (_, shard) =>
        new Promise<void>((resolve, reject) => {
          const child = spawn(process.execPath, [script, 'analyze-shard', String(shard), String(jobs)], {
            stdio: ['ignore', 'pipe', 'inherit'],
          })
          child.stdout.setEncoding('utf8')
          child.stdout.on('data', (chunk: string) => {
            for (const line of chunk.split('\n')) {
              if (!line.startsWith('done ')) continue
              finished++
              const perGame = (Date.now() - started) / finished
              const left = Math.round(((todo - finished) * perGame) / 60_000)
              console.log(`${finished}/${todo} games · ${line.slice(5)} · ~${left} min left`)
            }
          })
          child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`shard ${shard} exited with ${code}`))))
        }),
    ),
  )
  console.log(`Analyzed ${finished} games in ${Math.round((Date.now() - started) / 60_000)} min.`)
}

/** One worker: analyzes every `of`-th unanalyzed game starting at `shard`. */
export async function analyzeShard(dataDir: string, shard: number, of: number): Promise<void> {
  const done = readAnalyses(dataDir)
  const mine = readGames(dataDir).filter((g, i) => i % of === shard && !done.has(g.uuid))
  const engine = nodeEngine()
  const out = join(dataDir, `analyses-${shard}.jsonl`)
  for (const sample of mine) {
    const started = Date.now()
    try {
      const analysis = await analyzeGame(engine, asGame(sample), { depth: DEFAULT_DEPTH, lines: ANALYSIS_LINES })
      appendFileSync(out, JSON.stringify({ uuid: sample.uuid, analysis } satisfies SampleAnalysis) + '\n')
      console.log(`done ${sample.timeClass} ${analysis.plies.length - 1} plies in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    } catch (err) {
      console.error(`skipped ${sample.url}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  engine.dispose()
}

/** The fields analyzeGame and classifyGame use. */
export function asGame(sample: SampleGame): Game {
  return {
    id: sample.uuid,
    username: sample.white.username.toLowerCase(),
    source: 'chesscom',
    url: sample.url,
    endTime: sample.endTime * 1000,
    timeClass: sample.timeClass,
    timeControl: sample.timeControl,
    myColor: 'white',
    result: 'draw',
    myRating: sample.white.rating,
    opponentName: sample.black.username,
    opponentRating: sample.black.rating,
    opening: null,
    pgn: sample.pgn,
  }
}
