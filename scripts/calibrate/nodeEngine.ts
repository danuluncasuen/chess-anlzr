// The app's Stockfish build (lite, single-threaded WASM) running in Node, behind the same
// StockfishEngine wrapper the browser uses, so calibration scores match the app's exactly.
import { createRequire } from 'node:module'
import { StockfishEngine, type EngineWorker } from '../../src/engine/stockfish'

interface NodeStockfish {
  processCommand(command: string): void
  terminate(): void
}

const require = createRequire(import.meta.url)
const loadStockfish = require('stockfish') as (engine: string, onLine: (line: string) => void) => NodeStockfish

/** A Stockfish engine for Node; one per process (the WASM engine is single-threaded). */
export function nodeEngine(): StockfishEngine {
  return new StockfishEngine(() => {
    const worker: EngineWorker = {
      onmessage: null,
      onerror: null,
      postMessage: (command) => stockfish.processCommand(command),
      terminate: () => stockfish.terminate(),
    }
    const stockfish = loadStockfish('lite-single', (line) => worker.onmessage?.({ data: line }))
    return worker
  })
}
