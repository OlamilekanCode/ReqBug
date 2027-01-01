const jsonTokenPattern = /"(?:[^"\\]+|\\.)*"|[{}[\],:]|[^\s"{}[\],:]+/gu

/**
 * Indents valid JSON without parsing it, so large numbers, duplicate keys
 * and escapes are shown exactly as they were sent.
 */
export function formatJson(text: string): string {
  const tokens = text.match(jsonTokenPattern) ?? []
  let output = ''
  let depth = 0

  const newline = () => `\n${'  '.repeat(depth)}`

  tokens.forEach((token, index) => {
    const previous = tokens[index - 1]
    const isEmptyPair = previous === '{' || previous === '['

    switch (token) {
      case '}':
      case ']':
        depth -= 1
        output += isEmptyPair ? token : newline() + token
        break

      case ',':
        output += token + newline()
        break

      case ':':
        output += ': '
        break

      default:
        output += isEmptyPair ? newline() + token : token

        if (token === '{' || token === '[') {
          depth += 1
        }
    }
  })

  return output
}

export function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

export function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString()
}

export function formatRemaining(milliseconds: number): string {
  const minutes = Math.max(0, Math.ceil(milliseconds / 60_000))
  const hours = Math.floor(minutes / 60)

  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}
