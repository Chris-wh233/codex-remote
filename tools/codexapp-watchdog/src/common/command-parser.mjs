export function tokenizeCommand(input) {
  const tokens = []
  let current = ''
  let quote = null
  const source = String(input ?? '').trim()

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    const next = source[index + 1]
    if (character === '\\' && quote !== "'") {
      const escapesQuotedCharacter = quote === '"' && (next === '"' || next === '\\')
      const escapesUnquotedCharacter = !quote && (next === '"' || next === "'" || /\s/u.test(next ?? ''))
      if (escapesQuotedCharacter || escapesUnquotedCharacter) {
        current += next
        index += 1
      } else {
        current += character
      }
      continue
    }

    if (quote) {
      if (character === quote) quote = null
      else current += character
      continue
    }

    if (character === '"' || character === "'") {
      quote = character
      continue
    }

    if (/\s/u.test(character)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }

    current += character
  }

  if (quote) throw new Error('引号没有闭合。')
  if (current) tokens.push(current)
  return tokens
}

export function parseBoolean(value) {
  const normalized = String(value ?? '').toLowerCase()
  if (['on', 'true', '1', 'yes'].includes(normalized)) return true
  if (['off', 'false', '0', 'no'].includes(normalized)) return false
  throw new Error('值必须是 on 或 off。')
}

export function parseInteger(value, name, minimum, maximum) {
  if (!/^\d+$/u.test(String(value ?? ''))) {
    throw new Error(`${name} 必须是整数。`)
  }
  const parsed = Number(value)
  if (parsed < minimum || parsed > maximum) {
    throw new Error(`${name} 必须在 ${minimum} 到 ${maximum} 之间。`)
  }
  return parsed
}
