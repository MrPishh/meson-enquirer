/**
 * `npm run offered` — what Meson's website offered on a date, from the bot's own daily record (src/website-offers.js).
 *
 *   npm run offered                         the latest entry
 *   npm run offered -- 2027-01-05           that day (UTC)
 *   npm run offered -- 2027-01-05 bitlayer  one chain only
 */
import { savedOffers } from '../src/website-offers.js'

const args = process.argv.slice(2)
const day = args.find((a) => /^\d{4}-\d\d-\d\d$/.test(a))
const chain = args.find((a) => a !== day)?.toLowerCase()
const all = await savedOffers()
const entries = day ? all.filter((e) => e.at.startsWith(day)) : all.slice(-1)

if (!entries.length) {
  const before = all.filter((e) => e.at < day).at(-1)
  const after = all.find((e) => e.at > day)
  console.log(all.length ? `nothing was saved on ${day} (UTC) — nearest: ${[before, after].filter(Boolean).map((e) => e.at).join(' and ')}` : 'nothing saved yet')
  process.exit(1)
}
for (const e of entries) {
  console.log(`\nsaved ${e.at}`)
  const ids = Object.keys(e.chains).filter((id) => !chain || id === chain)
  if (!ids.length) console.log(`  ${chain}: not offered`)
  for (const id of ids) {
    const { name, tokens, hidden } = e.chains[id]
    const shown = (keep) => Object.entries(tokens).filter(([i]) => keep(Number(i))).map(([, symbol]) => symbol).join(', ') || 'none'
    console.log(`  ${id} (${name}): ${hidden ? shown((i) => !hidden.includes(i)) : `${shown(() => true)} — which of these were hidden could not be read`}${hidden?.length ? `   [not in the menus: ${shown((i) => hidden.includes(i))}]` : ''}`)
    if (chain && e.limits?.[id]) console.log(`    limits: ${Object.entries(e.limits[id]).map(([t, [min, max]]) => `${t} ${min}–${max}`).join(', ')}`)
  }
}
