// Bundles the calibration CLI (TypeScript, importing the app's own analysis code) into one Node script.
import { defineConfig } from 'rolldown'

export default defineConfig({
  input: 'scripts/calibrate/cli.ts',
  platform: 'node',
  external: ['stockfish'],
  output: { file: 'node_modules/.calibrate/cli.mjs', format: 'esm' },
})
