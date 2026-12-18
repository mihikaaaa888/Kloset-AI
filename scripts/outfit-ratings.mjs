#!/usr/bin/env node
// How often Kloset's outfit rules agree with people.
//
// Reads the human-rated outfits in data/outfit-ratings.json (format in
// docs/outfit-ratings.md), scores each one with the engine's own rules
// (reviewOutfit in src/lib/stylist.ts, no likes or history), and reports:
//   - agreement: of every (better-rated, worse-rated) pair of outfits for the
//     same occasion, how often the better one also scores higher (50% = chance)
//   - the average score per rating
//   - the outfits the rules got most wrong, to show which rule to fix
//
// Usage: npm run eval:outfits [-- path/to/ratings.json]

import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ratingsPath = resolve(process.argv[2] ?? join(root, 'data/outfit-ratings.json'))

const RATING_VALUE = { good: 2, ok: 1, bad: 0 }
const CATEGORIES = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories']
const OCCASIONS = ['work', 'casual', 'formal', 'date-night', 'weekend', 'travel', 'gym', 'special-event']
const WEATHER = ['hot', 'warm', 'cool', 'cold', 'rainy']

// The engine is TypeScript with the @/ alias; bundle just what it needs.
// Supabase is stubbed: the bundled colour config is used, and nothing is fetched.
async function loadEngine() {
  const dir = await mkdtemp(join(tmpdir(), 'kloset-ratings-'))
  const outfile = join(dir, 'engine.mjs')
  try {
    await build({
      stdin: {
        contents: "export { reviewOutfit } from '@/lib/stylist'\nexport { BUNDLED_COLOUR_CONFIG } from '@/lib/colourHarmonyService'\nexport { COLOUR_MAP } from '@/lib/colourUtils'\n",
        resolveDir: root,
        loader: 'ts',
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile,
      logLevel: 'error',
      plugins: [{
        name: 'kloset-alias',
        setup(b) {
          b.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'supabase-stub', namespace: 'stub' }))
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase = null', loader: 'js' }))
          b.onResolve({ filter: /^@\// }, async (args) => b.resolve(`./src/${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }))
        },
      }],
    })
    return await import(pathToFileURL(outfile).href)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function problemsWith(entry, index) {
  const where = `entry ${index + 1}${entry?.id ? ` (${entry.id})` : ''}`
  const problems = []
  if (!(entry?.rating in RATING_VALUE)) problems.push(`${where}: rating must be good, ok or bad`)
  if (!OCCASIONS.includes(entry?.occasion)) problems.push(`${where}: occasion must be one of ${OCCASIONS.join(', ')}`)
  if (entry?.setting && !['beach', 'city', 'cold', 'festive', 'active'].includes(entry.setting)) problems.push(`${where}: setting must be beach, city, cold, festive or active`)
  if (entry?.weather && !WEATHER.includes(entry.weather)) problems.push(`${where}: weather must be one of ${WEATHER.join(', ')}`)
  if (!Array.isArray(entry?.items) || entry.items.length < 2) problems.push(`${where}: needs at least 2 items`)
  for (const item of entry?.items ?? []) {
    if (!CATEGORIES.includes(item?.category)) problems.push(`${where}: item category must be one of ${CATEGORIES.join(', ')}`)
    if (!Array.isArray(item?.colour) || !item.colour.length) problems.push(`${where}: each item needs a colour list`)
  }
  return problems
}

function toClothingItem(item, entryId, index) {
  const now = new Date().toISOString()
  return {
    id: `${entryId}-${index}`,
    name: item.name ?? [item.colour?.[0], item.subcategory ?? item.category].filter(Boolean).join(' '),
    category: item.category,
    subcategory: item.subcategory,
    neckline_closure: item.neckline_closure,
    construction: item.construction,
    imageUrl: null,
    imageSource: 'none',
    colour: item.colour.map((c) => String(c).toLowerCase()),
    material: item.material,
    pattern: item.pattern ?? 'solid',
    fit: item.fit,
    formality: item.formality,
    seasons: item.seasons ?? [],
    occasions: item.occasions ?? [],
    isFavourite: false,
    timesWorn: 0,
    createdAt: now,
    updatedAt: now,
  }
}

const genderProfile = (gender) => gender ? {
  id: 'ratings', name: '', ageRange: '25-34', occupation: '', lifestyle: '', stylePreferences: [], typicalOccasions: [],
  favouriteColours: [], avoidColours: [], genderStylePreference: gender, recommendationFrequency: 'on-demand',
  onboardingComplete: true, createdAt: '', updatedAt: '',
} : null

const pct = (n) => `${(n * 100).toFixed(0)}%`

async function main() {
  let ratings
  try {
    ratings = JSON.parse(await readFile(ratingsPath, 'utf8'))
  } catch (error) {
    console.error(`[ratings] could not read ${ratingsPath}: ${error.message}`)
    process.exit(2)
  }
  const entries = Array.isArray(ratings) ? ratings : ratings.outfits
  if (!Array.isArray(entries)) {
    console.error('[ratings] expected { "outfits": [...] }')
    process.exit(2)
  }
  const problems = entries.flatMap(problemsWith)
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(2)
  }
  if (!entries.length) {
    console.log('[ratings] no rated outfits yet. Add some to data/outfit-ratings.json (see docs/outfit-ratings.md).')
    return
  }

  const { reviewOutfit, BUNDLED_COLOUR_CONFIG, COLOUR_MAP } = await loadEngine()
  // Colour harmony only knows Kloset's palette (the names photo tagging picks
  // from); any other name scores no colour points, which skews the check.
  const palette = new Map(Object.keys(COLOUR_MAP).map((name) => [name.toLowerCase(), name]))
  const offPalette = entries.flatMap((entry, index) => entry.items.flatMap((item) => item.colour
    .filter((colour) => !palette.has(String(colour).toLowerCase()))
    .map((colour) => `entry ${index + 1}${entry.id ? ` (${entry.id})` : ''}: "${colour}" isn't a Kloset colour`)))
  if (offPalette.length) {
    console.error(`${offPalette.join('\n')}\nUse one of: ${[...palette.values()].join(', ')}`)
    process.exit(2)
  }
  const scored = entries.map((entry, index) => {
    const id = entry.id ?? `#${index + 1}`
    const items = entry.items.map((item, i) => toClothingItem(item, id, i))
    const request = { occasion: entry.occasion, weather: entry.weather ?? 'warm', mood: 'confident', ...(entry.setting ? { setting: entry.setting } : {}) }
    const review = reviewOutfit(items, request, genderProfile(entry.gender), BUNDLED_COLOUR_CONFIG)
    return { id, entry, value: RATING_VALUE[entry.rating], ...review }
  })

  // Pairwise agreement within each occasion: a good work outfit is only
  // compared with other work outfits.
  let agree = 0
  let pairs = 0
  for (let i = 0; i < scored.length; i++) {
    for (let j = i + 1; j < scored.length; j++) {
      const [a, b] = [scored[i], scored[j]]
      if (a.entry.occasion !== b.entry.occasion || a.value === b.value) continue
      const [better, worse] = a.value > b.value ? [a, b] : [b, a]
      pairs += 1
      if (better.score > worse.score) agree += 1
      else if (better.score === worse.score) agree += 0.5
    }
  }

  console.log(`\nRated outfits: ${scored.length}  (${['good', 'ok', 'bad'].map((r) => `${scored.filter((s) => s.entry.rating === r).length} ${r}`).join(', ')})`)
  console.log(pairs
    ? `Agreement: ${pct(agree / pairs)} of ${pairs} better/worse pairs ranked the right way round (50% = chance)`
    : 'Agreement: needs outfits with different ratings for the same occasion')

  console.log('\nAverage score by rating:')
  for (const rating of ['good', 'ok', 'bad']) {
    const group = scored.filter((s) => s.entry.rating === rating)
    if (group.length) console.log(`  ${rating.padEnd(4)} ${(group.reduce((sum, s) => sum + s.score, 0) / group.length).toFixed(1).padStart(6)}  (${group.length})`)
  }

  const blockedGood = scored.filter((s) => s.entry.rating === 'good' && s.blocked.length)
  const passedBad = scored.filter((s) => s.entry.rating === 'bad' && !s.blocked.length)
  if (blockedGood.length) {
    console.log('\nGood outfits a hard rule would never allow:')
    for (const s of blockedGood) console.log(`  ${s.id} (${s.entry.occasion}): ${s.blocked.join(', ')}`)
  }

  // The biggest misses: bad outfits scored highest, good outfits scored lowest.
  const show = (s) => `  ${s.id.padEnd(8)} ${s.entry.occasion.padEnd(13)} score ${s.score.toFixed(1).padStart(6)}  ${(s.entry.reasons ?? []).join('; ')}`
  const byScore = [...scored].sort((a, b) => b.score - a.score)
  const topBad = byScore.filter((s) => s.entry.rating === 'bad').slice(0, 5)
  const lowGood = [...byScore].reverse().filter((s) => s.entry.rating === 'good').slice(0, 5)
  if (topBad.length) console.log(`\nBad outfits the rules liked most (${passedBad.length} of ${scored.filter((s) => s.entry.rating === 'bad').length} bad ones pass every hard rule):\n${topBad.map(show).join('\n')}`)
  if (lowGood.length) console.log(`\nGood outfits the rules liked least:\n${lowGood.map(show).join('\n')}`)
  console.log('')
}

main().catch((error) => {
  console.error('[ratings] failed:', error)
  process.exit(1)
})
