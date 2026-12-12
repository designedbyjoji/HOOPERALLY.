/**
 * Court photos: drop a picture named after the court id into src/assets/courts/
 * (e.g. src/assets/courts/c1.jpg). Courts without one fall back to the drawn CourtArt.
 */
const files = import.meta.glob('../assets/courts/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const byId: Record<string, string> = {}
for (const [path, url] of Object.entries(files)) {
  const id = path.split('/').pop()!.replace(/\.[^.]+$/, '')
  byId[id] = url
}

export function courtPhoto(courtId: string): string | undefined {
  return byId[courtId]
}
