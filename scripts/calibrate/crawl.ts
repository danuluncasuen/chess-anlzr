// Collects rated chess.com games across rating bands and time controls for the calibration.
// Requests go one at a time (chess.com asks for serial access), with a generic client name.
// Every game counts for both players, each in their own (time control, rating band) cell.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const API = 'https://api.chess.com/pub'
const HEADERS = { 'User-Agent': 'rating-calibration-script/1.0' }
/** Pause between requests, so the crawl stays a light load on the API. */
const REQUEST_GAP_MS = 400

export const TIME_CLASSES = ['bullet', 'blitz', 'rapid'] as const
export type CalibrationTimeClass = (typeof TIME_CLASSES)[number]
/** Rating bands: [400, 600), [600, 800), … [2400, 2600). */
export const BAND_LOW = 400
export const BAND_WIDTH = 200
export const BAND_COUNT = 11

/** A sampled game, with just what the calibration needs. */
export interface SampleGame {
  uuid: string
  url: string
  timeClass: CalibrationTimeClass
  timeControl: string
  endTime: number
  pgn: string
  white: { username: string; rating: number }
  black: { username: string; rating: number }
}

interface RawGame {
  uuid: string
  url: string
  pgn?: string
  time_control: string
  time_class: string
  end_time: number
  rated: boolean
  rules: string
  white: { username: string; rating: number }
  black: { username: string; rating: number }
}

/** The band index for a rating, or null outside 400–2600. */
export function bandOf(rating: number): number | null {
  const band = Math.floor((rating - BAND_LOW) / BAND_WIDTH)
  return band >= 0 && band < BAND_COUNT ? band : null
}

export function bandLabel(band: number): string {
  const low = BAND_LOW + band * BAND_WIDTH
  return `${low}–${low + BAND_WIDTH}`
}

/** Plies in a PGN (moves only: no headers, comments, move numbers or result). */
export function plyCount(pgn: string): number {
  const body = pgn
    .split('\n')
    .filter((line) => !line.startsWith('['))
    .join(' ')
    .replace(/\{[^}]*\}/g, ' ')
  return body.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)).length
}

/** Games worth analyzing: rated standard chess from the normal start, at least 20 plies. */
function eligible(raw: RawGame): raw is RawGame & { pgn: string } {
  return (
    raw.rated &&
    raw.rules === 'chess' &&
    (TIME_CLASSES as readonly string[]).includes(raw.time_class) &&
    !!raw.pgn &&
    !raw.pgn.includes('[SetUp "1"]') &&
    plyCount(raw.pgn) >= 20
  )
}

export function readGames(dataDir: string): SampleGame[] {
  const file = join(dataDir, 'games.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as SampleGame)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function crawl(dataDir: string, { perCell, maxRequests }: { perCell: number; maxRequests: number }) {
  const gamesFile = join(dataDir, 'games.jsonl')
  const games = readGames(dataDir)
  const taken = new Set(games.map((g) => g.uuid))
  const counts = new Map<string, number>()
  const cell = (tc: string, band: number) => `${tc}:${band}`
  const deficit = (tc: string, rating: number) => {
    const band = bandOf(rating)
    return band === null ? 0 : Math.max(0, perCell - (counts.get(cell(tc, band)) ?? 0))
  }
  const count = (g: SampleGame) => {
    for (const side of [g.white, g.black]) {
      const band = bandOf(side.rating)
      if (band !== null) counts.set(cell(g.timeClass, band), (counts.get(cell(g.timeClass, band)) ?? 0) + 1)
    }
  }
  games.forEach(count)
  const target = TIME_CLASSES.length * BAND_COUNT * perCell
  const filled = () => [...counts.values()].reduce((s, c) => s + Math.min(c, perCell), 0)

  let requests = 0
  async function getJson<T>(url: string): Promise<T | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      requests++
      const res = await fetch(url, { headers: HEADERS })
      await sleep(REQUEST_GAP_MS)
      if (res.status === 429) {
        console.log('  rate limited, waiting a minute')
        await sleep(60_000)
        continue
      }
      if (!res.ok) return null
      return (await res.json()) as T
    }
    return null
  }

  // Candidates: players seen, with their rating per time control (unknown for seeds).
  const ratings = new Map<string, Map<string, number>>()
  const visited = new Set<string>()
  const seeds: string[] = []
  for (const title of ['GM', 'IM', 'FM', 'CM', 'NM']) {
    const list = await getJson<{ players: string[] }>(`${API}/titled/${title}`)
    seeds.push(...shuffle(list?.players ?? []).slice(0, 15))
  }
  for (const country of ['US', 'IN', 'GB', 'DE', 'BR', 'PH', 'ES', 'FR', 'TR', 'NG']) {
    const list = await getJson<{ players: string[] }>(`${API}/country/${country}/players`)
    seeds.push(...shuffle(list?.players ?? []).slice(0, 25))
  }
  shuffle(seeds)
  console.log(`${games.length} games on file, ${filled()}/${target} cell slots filled; ${seeds.length} seed players`)

  const nextPlayer = (): string | null => {
    let best: string | null = null
    let bestGain = 0
    for (const [user, byTc] of ratings) {
      if (visited.has(user)) continue
      const gain = Math.max(...TIME_CLASSES.map((tc) => (byTc.has(tc) ? deficit(tc, byTc.get(tc)!) : 0)))
      if (gain > bestGain) [best, bestGain] = [user, gain]
    }
    if (best) return best
    while (seeds.length) {
      const seed = seeds.pop()!
      if (!visited.has(seed)) return seed
    }
    return null
  }

  while (filled() < target && requests < maxRequests) {
    const user = nextPlayer()
    if (!user) break
    visited.add(user)
    const archives = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(user)}/games/archives`)
    const latest = archives?.archives.at(-1)
    if (!latest) continue
    const archive = await getJson<{ games: RawGame[] }>(latest)
    const raws = (archive?.games ?? []).filter(eligible)

    // Everyone met is a candidate, with the rating they had then.
    for (const raw of raws) {
      for (const side of [raw.white, raw.black]) {
        const name = side.username.toLowerCase()
        if (!ratings.has(name)) ratings.set(name, new Map())
        ratings.get(name)!.set(raw.time_class, side.rating)
      }
    }

    // Up to two games from this player, in different time controls, where they fill a gap.
    const chosen: SampleGame[] = []
    for (const raw of shuffle(raws)) {
      if (chosen.length === 2) break
      if (taken.has(raw.uuid) || chosen.some((g) => g.timeClass === raw.time_class)) continue
      const me = raw.white.username.toLowerCase() === user ? raw.white : raw.black
      if (deficit(raw.time_class, me.rating) === 0) continue
      const game: SampleGame = {
        uuid: raw.uuid,
        url: raw.url,
        timeClass: raw.time_class as CalibrationTimeClass,
        timeControl: raw.time_control,
        endTime: raw.end_time,
        pgn: raw.pgn,
        white: { username: raw.white.username, rating: raw.white.rating },
        black: { username: raw.black.username, rating: raw.black.rating },
      }
      chosen.push(game)
      taken.add(game.uuid)
      count(game)
      appendFileSync(gamesFile, JSON.stringify(game) + '\n')
    }
    if (chosen.length) {
      console.log(`[${requests} requests] ${filled()}/${target} filled · +${chosen.length} from a ${chosen.map((g) => g.timeClass).join('/')} player`)
    }
  }

  console.log(`\nDone after ${requests} requests: ${readGames(dataDir).length} games, ${filled()}/${target} cell slots filled.`)
  printCells(counts, perCell)
}

function printCells(counts: Map<string, number>, perCell: number) {
  console.log(`\nPlayers per cell (target ${perCell}):`)
  console.log('band'.padEnd(11) + TIME_CLASSES.map((tc) => tc.padStart(8)).join(''))
  for (let band = 0; band < BAND_COUNT; band++) {
    console.log(bandLabel(band).padEnd(11) + TIME_CLASSES.map((tc) => String(counts.get(`${tc}:${band}`) ?? 0).padStart(8)).join(''))
  }
}

function shuffle<T>(xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[xs[i], xs[j]] = [xs[j]!, xs[i]!]
  }
  return xs
}
