// Photo tagging (server) and the app (colour pickers, colour harmony) must use
// the same colour names, or tagged colours are dropped or score nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PRIMARY_COLOR_VALUES } from './visionConfig.mjs'

test('vision colours match the app palette', async () => {
  const source = await readFile(new URL('../src/lib/colourUtils.ts', import.meta.url), 'utf8')
  const block = source.slice(source.indexOf('export const COLOUR_MAP'), source.indexOf('}', source.indexOf('export const COLOUR_MAP')))
  const appNames = [...block.matchAll(/^\s*(?:'([^']+)'|([A-Za-z]+)):\s*'#/gm)].map((m) => m[1] ?? m[2])
  assert.ok(appNames.length > 20)
  assert.deepEqual([...PRIMARY_COLOR_VALUES].sort(), [...appNames].sort())
})
