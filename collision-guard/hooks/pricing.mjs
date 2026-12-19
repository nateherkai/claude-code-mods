// Shared source. Copied into each mod's hooks/ folder by _dev/sync-shared.mjs.
// Edit it here, then run: node mods/_dev/sync-shared.mjs

// Dollars per million tokens, from the Claude API pricing table (cached 2026-09-25).
// Cache writes cost 1.25x input on the 5-minute TTL and 2x input on the 1-hour TTL.
const TABLE = [
  ['fable-5-1', { input: 10, output: 50, read: 0.25 }],
  ['mythos-5-1', { input: 10, output: 50, read: 0.25 }],
  ['fable-5', { input: 10, output: 50, read: 1.0 }],
  ['opus-5-5', { input: 4, output: 20, read: 0.2 }],
  ['opus-5', { input: 5, output: 25, read: 0.5 }],
  ['opus-4-8', { input: 5, output: 25, read: 0.5 }],
  ['opus-4-7', { input: 5, output: 25, read: 0.5 }],
  ['opus-4-6', { input: 5, output: 25, read: 0.5 }],
  ['sonnet-5-5', { input: 2, output: 10, read: 0.2 }],
  ['sonnet-5', { input: 2, output: 10, read: 0.2 }],
  ['sonnet-4-6', { input: 3, output: 15, read: 0.3 }],
  // Haiku 5.5 has a second rate card for prompts over 100K tokens
  ['haiku-5-5', { input: 0.1, output: 0.5, read: 0.01, long: { over: 100000, input: 0.5, output: 2.5, read: 0.05 } }],
  ['haiku-4-5', { input: 1, output: 5, read: 0.1 }],
]

const FAMILY = {
  fable: 'fable-5-1',
  mythos: 'mythos-5-1',
  opus: 'opus-5-5',
  sonnet: 'sonnet-5-5',
  haiku: 'haiku-5-5',
}

export function normalizeModel(model) {
  return String(model || '')
    .toLowerCase()
    .replace(/^claude-/, '')
    .replace(/\[.*?\]/g, '')
    .replace(/-\d{8}$/, '')
    .trim()
}

// promptTokens picks the long-prompt rate card where a model has one
function card(id, price, promptTokens) {
  const { long, ...base } = price
  if (long && (promptTokens || 0) > long.over) return { id, input: long.input, output: long.output, read: long.read }
  return { id, ...base }
}

export function priceFor(model, promptTokens = 0) {
  const id = normalizeModel(model)
  for (const [key, price] of TABLE) {
    if (id === key || id.startsWith(key + '-') || id.startsWith(key)) {
      // 'opus-5' must not swallow 'opus-5-5': the table lists longer ids first
      return card(key, price, promptTokens)
    }
  }
  for (const [family, key] of Object.entries(FAMILY)) {
    if (id.includes(family)) {
      const found = TABLE.find(([k]) => k === key)
      return card(key, found[1], promptTokens)
    }
  }
  return { id: 'opus-5-5', input: 4, output: 20, read: 0.2 }
}

export function writeRate(model, ttlMinutes, promptTokens = 0) {
  const p = priceFor(model, promptTokens)
  return p.input * (ttlMinutes >= 60 ? 2 : 1.25)
}

// usage: { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens }
export function requestCost(usage, model, ttlMinutes = 60) {
  if (!usage) return 0
  const prompt = totalInput(usage)
  const p = priceFor(model || usage.model, prompt)
  const w = writeRate(model || usage.model, ttlMinutes, prompt)
  return (
    ((usage.input_tokens || 0) * p.input +
      (usage.cache_read_input_tokens || 0) * p.read +
      (usage.cache_creation_input_tokens || 0) * w +
      (usage.output_tokens || 0) * p.output) /
    1e6
  )
}

export function rewriteCost(tokens, model, ttlMinutes = 60) {
  return ((tokens || 0) * writeRate(model, ttlMinutes, tokens)) / 1e6
}

export function readCost(tokens, model) {
  return ((tokens || 0) * priceFor(model, tokens).read) / 1e6
}

export function totalInput(usage) {
  if (!usage) return 0
  return (
    (usage.input_tokens || 0) +
    (usage.cache_read_input_tokens || 0) +
    (usage.cache_creation_input_tokens || 0)
  )
}

// Share of a request's input served from the cache, 0 to 1.
export function cachedShare(usage) {
  const total = totalInput(usage)
  return total > 0 ? (usage.cache_read_input_tokens || 0) / total : 0
}
