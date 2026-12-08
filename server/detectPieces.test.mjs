import { test } from 'node:test'
import assert from 'node:assert/strict'
import { categoryFromName, cleanDetectedPieces } from './detectPieces.mjs'

test('categoryFromName uses the last garment word', () => {
  assert.equal(categoryFromName('Black puff-sleeve button-up blouse'), 'tops')
  assert.equal(categoryFromName('Maroon tiered mini skirt'), 'bottoms')
  assert.equal(categoryFromName('White shirt dress'), 'dresses')
  assert.equal(categoryFromName('Black crop top'), 'tops')
  assert.equal(categoryFromName('Ribbed tank top'), 'tops')
  assert.equal(categoryFromName('Navy T-shirt'), 'tops')
  assert.equal(categoryFromName('Something shiny'), null)
})

test('cleanDetectedPieces fixes a category the name contradicts', () => {
  const pieces = cleanDetectedPieces({ pieces: [
    { name: 'Black puff-sleeve blouse', category: 'bottoms', box: [100, 100, 600, 500] },
    { name: 'Maroon tiered skirt', category: 'bottoms', box: [100, 450, 600, 900] },
  ] })
  assert.deepEqual(pieces.map((p) => p.category), ['tops', 'bottoms'])
})

test('cleanDetectedPieces keeps only held pieces when something is held up', () => {
  const pieces = cleanDetectedPieces({ pieces: [
    { name: 'Grey printed t-shirt', category: 'tops', held: false, box: [0, 200, 400, 700] },
    { name: 'Navy cami top', category: 'tops', held: true, box: [450, 150, 900, 800] },
    { name: 'Plaid pyjama pants', category: 'bottoms', held: false, box: [0, 700, 400, 1000] },
  ] })
  assert.deepEqual(pieces.map((p) => p.name), ['Navy cami top'])
  assert.equal(pieces[0].held, true)
})

test('cleanDetectedPieces treats a missing held flag as worn', () => {
  const pieces = cleanDetectedPieces({ pieces: [{ name: 'Blue jeans', category: 'bottoms', box: [0, 0, 500, 900] }] })
  assert.equal(pieces[0].held, false)
})

test('cleanDetectedPieces keeps tops/outerwear ambiguity as sent', () => {
  const [piece] = cleanDetectedPieces({ pieces: [{ name: 'Grey sweater', category: 'outerwear', box: [0, 0, 500, 500] }] })
  assert.equal(piece.category, 'outerwear')
})

test('cleanDetectedPieces drops invalid entries', () => {
  assert.deepEqual(cleanDetectedPieces({ pieces: [
    { name: 'Hat', category: 'hats', box: [0, 0, 10, 10] },
    { name: 'Top', category: 'tops', box: [50, 50, 10, 10] },
    { name: 'Top', category: 'tops', box: [0, 0, 10] },
  ] }), [])
  assert.deepEqual(cleanDetectedPieces(null), [])
})
