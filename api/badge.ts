// Vercel serverless function: GET /api/badge?username=<user>&style=<style>&color=<color>
// Looks up the user's IndoGitHubers contribution rank and returns a shields.io SVG badge.

const DATA_URL =
  'https://raw.githubusercontent.com/tya-code/most-active-github-users-counter/master/indogithubers.json'

const STYLES = new Set([
  'flat',
  'flat-square',
  'plastic',
  'for-the-badge',
  'social',
])

const DATA_TTL_MS = 60 * 60 * 1000

interface User {
  username: string
  contributionRank: number
}

let cachedRanks: { at: number; ranks: Map<string, number> } | null = null

async function loadRanks(): Promise<Map<string, number>> {
  if (cachedRanks && Date.now() - cachedRanks.at < DATA_TTL_MS) {
    return cachedRanks.ranks
  }
  const res = await fetch(DATA_URL)
  if (!res.ok) throw new Error(`data fetch failed: ${res.status}`)
  const data = (await res.json()) as { users: User[] }
  const ranks = new Map<string, number>()
  for (const user of data.users) {
    ranks.set(user.username.toLowerCase(), user.contributionRank)
  }
  cachedRanks = { at: Date.now(), ranks }
  return ranks
}

// shields.io static badge path segments escape "-" as "--" and "_" as "__".
function shieldsSegment(text: string): string {
  return encodeURIComponent(text.replace(/-/g, '--').replace(/_/g, '__'))
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const username = (params.get('username') ?? '').trim()
  const style = STYLES.has(params.get('style') ?? '')
    ? (params.get('style') as string)
    : 'flat'
  const requestedColor = (params.get('color') ?? '').trim()
  const color = /^[0-9a-z]{1,20}$/i.test(requestedColor)
    ? requestedColor
    : 'blue'

  let message = 'unranked'
  let badgeColor = 'lightgrey'
  let cacheControl = 'public, max-age=3600, s-maxage=3600'

  if (!username) {
    message = 'missing username'
    badgeColor = 'red'
  } else {
    try {
      const rank = (await loadRanks()).get(username.toLowerCase())
      if (rank !== undefined) {
        message = `rank #${rank}`
        badgeColor = color
      }
    } catch {
      message = 'unavailable'
      badgeColor = 'red'
      cacheControl = 'public, max-age=60, s-maxage=60'
    }
  }

  const shieldsUrl = `https://img.shields.io/badge/${shieldsSegment('IndoGitHubers')}-${shieldsSegment(message)}-${badgeColor}?style=${style}`
  let svg: string
  try {
    const res = await fetch(shieldsUrl)
    if (!res.ok) throw new Error(`shields responded ${res.status}`)
    svg = await res.text()
  } catch {
    return new Response('badge render failed', {
      status: 502,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  })
}
