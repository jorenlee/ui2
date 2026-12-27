// Agent metadata and escape sequences are transport data, not conversation text.
export function normalizeAnimoReply(value) {
  let text = String(value ?? '').trim()
  const fallback = 'The reply could not be displayed. Please try again.'
  for (let depth = 0; depth < 5 && /^(?:\{|"|```(?:json)?\s*\{)/i.test(text); depth++) {
    let candidate = text.replace(/^```(?:json)?\s*|\s*```$/gi, '')
    let payload
    for (let layer = 0; layer < 5; layer++) {
      try {
        const json = candidate.replace(/"(?:\\.|[^"\\])*"/g, quoted =>
          quoted.replace(/[\u0000-\u001f]/g, character => JSON.stringify(character).slice(1, -1)))
        const decoded = JSON.parse(json)
        if (typeof decoded === 'string') { candidate = decoded.trim(); continue }
        if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) payload = decoded
        break
      } catch {
        const decoded = candidate.replace(/\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])/g, escape => JSON.parse('"' + escape + '"'))
        if (candidate === decoded) break
        candidate = decoded
      }
    }
    if (!payload) {
      if (/(?:action|reply|answer|source_ids)[\\"\s]*:/.test(text)) return fallback
      break
    }
    const reply = payload.reply ?? payload.answer
    if (typeof reply !== 'string') return fallback
    text = reply.trim()
  }
  if (/^\{/.test(text) && /"(?:reply|answer|action)"\s*:/.test(text)) return fallback
  return text.replace(/\\r\\n|\\[nr]/g, '\n').replace(/\\t/g, ' ').replace(/\\"/g, '"').trim()
}
