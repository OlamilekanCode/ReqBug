import { useEffect, useState } from 'react'

interface CopyButtonProps {
  readonly label: string
  readonly value: string
}

export function CopyButton({ label, value }: CopyButtonProps) {
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => {
    if (result === null) {
      return
    }

    const timer = setTimeout(() => setResult(null), 2_000)

    return () => clearTimeout(timer)
  }, [result])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setResult('Copied')
    } catch {
      setResult('Copy failed')
    }
  }

  return (
    <button type="button" onClick={copy}>
      <span aria-live="polite">{result ?? label}</span>
    </button>
  )
}
