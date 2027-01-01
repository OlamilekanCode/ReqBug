export function saveFile(name: string, content: BlobPart): void {
  // A generic type keeps the browser from ever rendering captured HTML.
  const url = URL.createObjectURL(
    new Blob([content], { type: 'application/octet-stream' }),
  )
  const link = document.createElement('a')

  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
