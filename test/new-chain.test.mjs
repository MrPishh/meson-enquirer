/**
 * A chain Meson adds is covered by the deposit check without a restart or code change: listed by Meson but not in the bot's table yet, it makes the bot read the live table at once.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { useFakeSettings, encodedSwap, json } from './helpers.mjs'

useFakeSettings()
const { findDeposit } = await import('../src/deposit.js')

test('a deposit on a chain added since the table was last read is found and named', async () => {
  const contract = '0x25aB3Efd52e6470681CE037cD546Dc60726948D3'
  const hash = '0x' + 'e1'.repeat(32)
  const encoded = encodedSwap().replace(/01f502$/, 'fff107')
  // The live table: enough chains to be believed, plus the new one.
  const chain = (n, extra = {}) => ({ id: `c${n}`, name: `Chain ${n}`, shortSlip44: '0xee' + n.toString(16).padStart(2, '0'), addressFormat: 'ethers', tokens: [], ...extra })
  const table = [...Array.from({ length: 45 }, (_, n) => chain(n)), chain(99, { id: 'newchain', name: 'New Chain', shortSlip44: '0xfff1', tokens: [{ tokenIndex: 7, symbol: 'NEW' }] })]
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/api/v1/list')) return json({ result: [{ id: 'newchain', address: contract }] })
    if (u.includes('rpcs.meson.fi')) return json({ data: { newchain: [{ url: 'https://node/new', healthy: true }] } })
    if (u === 'https://node/new') return json({ result: { status: '0x1', logs: [{ address: contract.toLowerCase(), topics: ['0x8d92c805c252261fcfff21ee60740eb8a38922469a7e6ee396976d57c22fc1c9', encoded] }] } })
    if (u.endsWith('.js')) return new Response(table.map((c) => JSON.stringify(c)).join(','))
    return new Response('<script src="/_next/static/chunks/main.js"></script>')
  }
  const found = await findDeposit(hash)
  assert.equal(found?.encoded, encoded)
  assert.equal(found.from, 'New Chain')
  assert.equal(found.token, 'NEW')
})
