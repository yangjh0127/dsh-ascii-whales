import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

test('cached spine projection preserves both original distance formulas and first-segment ties', async () => {
  const bundle = await build({ entryPoints: ['vendor/ascii-sharks/geometry.ts'], bundle: true, write: false, format: 'esm' })
  const { SpineGeometry } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
  // Warm the cache on the last segment, then query a point exactly tied
  // between the first and last segment. Original index order must win.
  const tied = new SpineGeometry(4)
  tied.prepare(new Float32Array([0, 0, 0, 10, 10, 10, 10, 0]))
  tied.nearest(10, 0)
  assert.equal(tied.segment, 2)
  tied.nearest(5, 0)
  assert.equal(tied.segment, 0)
  assert.equal(tied.distance2, 25)
  let seed = 7
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (const relative of [false, true]) for (let scene = 0; scene < 30; scene++) {
    const spine = Float32Array.from({ length: 40 }, () => (random() - .5) * 4000)
    if (scene === 0) spine.fill(0)
    const geometry = new SpineGeometry(20)
    geometry.prepare(spine)
    for (let sample = 0; sample < 300; sample++) {
      const px = (random() - .5) * 6000, py = (random() - .5) * 6000
      let best = Infinity, segment = 0, fraction = 0
      for (let k = 0; k < 19; k++) {
        const ax = spine[k * 2], ay = spine[k * 2 + 1]
        const sx = spine[k * 2 + 2] - ax, sy = spine[k * 2 + 3] - ay
        const len2 = sx * sx + sy * sy || 1
        const u = Math.min(1, Math.max(0, ((px - ax) * sx + (py - ay) * sy) / len2))
        const d2 = relative ? (px - ax - sx * u) ** 2 + (py - ay - sy * u) ** 2
          : (px - (ax + sx * u)) ** 2 + (py - (ay + sy * u)) ** 2
        if (d2 < best) { best = d2; segment = k; fraction = u }
      }
      geometry.nearest(px, py, relative)
      assert.equal(geometry.distance2, best)
      assert.equal(geometry.segment, segment)
      assert.equal(geometry.fraction, fraction)
    }
  }
})

test('whale fin classifiers reject longitudinally impossible points before transcendental work', async () => {
  const bundle = await build({ entryPoints: ['vendor/ascii-sharks/whales.ts'], bundle: true, write: false, format: 'esm' })
  const { humpbackFlipper, whaleFlukes } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
  const sin = Math.sin, pow = Math.pow
  let expensive = 0
  try {
    Math.sin = (...args) => { expensive++; return sin(...args) }
    Math.pow = (...args) => { expensive++; return pow(...args) }
    for (const s of [0, .1, .15, .65, .8]) {
      assert.equal(humpbackFlipper(s, 20, 100), false)
      assert.equal(whaleFlukes(s, .1), false)
    }
  } finally { Math.sin = sin; Math.pow = pow }
  assert.equal(expensive, 0)
})

test('row spans preserve every raster cell through bends, endpoints, grid extremes and resizing', async t => {
  const bundle = await build({ stdin: { contents: `export { World } from './vendor/ascii-sharks/world.ts'; export { AsciiRenderer } from './vendor/ascii-sharks/renderer.ts'; export { Painter } from './vendor/ascii-kanji-sharks/painter.js';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm' })
  const { World, AsciiRenderer, Painter } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
  const ctx = new Proxy({ getImageData: () => ({ data: new Uint8ClampedArray(64 * 64 * 4) }), measureText: () => ({ actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 3 }) }, { get: (o, k) => o[k] ?? (() => {}) })
  const canvas = () => ({ getContext: () => ctx })
  const oldDoc = globalThis.document, oldStyle = globalThis.getComputedStyle
  globalThis.document = { createElement: canvas }; globalThis.getComputedStyle = () => ({ fontFamily: 'serif' })
  t.after(() => { globalThis.document = oldDoc; globalThis.getComputedStyle = oldStyle })
  for (const mode of ['ascii', 'hanzi', 'kanji']) for (const kind of ['whale', 'orca']) for (const grid of [.1, 1, 10]) {
    const make = () => mode === 'kanji' ? new Painter(canvas(), grid) : new AsciiRenderer(canvas(), false, grid, .05, 1, mode)
    const clipped = make(), full = make()
    full.geometry.rowBounds = (...args) => { args.at(-2).fill(-Infinity); args.at(-1).fill(Infinity) }
    if (mode === 'kanji') {
      clipped.resize(241, 173, 1)
      const world = new World([{ kind, size: 1.2 }], 0)
      world.resize(241, 173, clipped.cellWidth, clipped.cellHeight)
      world.sharks[0].nodes.fill(-100000)
      const prepare = clipped.geometry.prepare.bind(clipped.geometry)
      clipped.geometry.prepare = () => assert.fail('Offscreen whales need no geometry cache')
      clipped.rasterShark(world.sharks[0], 1)
      clipped.geometry.prepare = prepare
    }
    for (const size of [.1, 1.2, 10]) {
      const world = new World([{ kind, size }], 0)
      for (const r of [clipped, full]) r.resize(241, 173, 1.25)
      world.resize(241, 173, clipped.cellWidth, clipped.cellHeight)
      const sh = world.sharks[0]
      for (const bend of [0, .5, 2]) {
        for (let k = 0; k < 20; k++) { sh.nodes[k * 2] = 120 + Math.cos(k * bend) * sh.length * k / 19; sh.nodes[k * 2 + 1] = 80 + Math.sin(k * bend) * sh.length * k / 19 }
        sh.turn = bend; sh.phase = bend * 2
        if (mode === 'kanji') {
          for (const r of [clipped, full]) { r.frame++; r.touched.length = 0; r.rasterShark(sh, 1) }
          assert.deepEqual([...clipped.touched].sort((a,b)=>a-b), [...full.touched].sort((a,b)=>a-b))
          for (const key of ['layer','depth','glyph','color','fill']) for (const i of full.touched) assert.equal(clipped[key][i], full[key][i], `${mode}/${kind}/${grid}/${size}/${bend}: ${key}[${i}]`)
        } else {
          clipped.rasterizeSharks(world.sharks, 1); full.rasterizeSharks(world.sharks, 1)
          for (const key of ['sharkFlag','sharkShade','sharkGlyph','sharkShadow']) assert.deepEqual(clipped[key], full[key], `${mode}/${kind}/${grid}/${size}/${bend}: ${key}`)
        }
      }
    }
  }
})
