#!/usr/bin/env node
// Builds onepace/catalog.json from the One Pace Google Sheets, the onepace.net
// releases RSS, and Nyaa (for seeders + content size).
//
// Why a static catalog: onepace.net and nyaa.si send no CORS headers, and Shiru
// only bypasses CORS on Android. The extension fetches this JSON from GitHub raw
// instead, which is CORS-enabled everywhere.
//
// Usage:
//   node onepace/scripts/build-catalog.mjs            # network build
//   node onepace/scripts/build-catalog.mjs --no-nyaa  # skip seeders/size enrichment

import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'catalog.json')
const CACHE = join(HERE, '.cache')

const SHEET_ID = '1HQRMJgu_zArp-sLnvFMDzOyjdsht87eFLECxMK858lA'
const RSS_URL = 'https://onepace.net/en/releases/rss.xml'
const NYAA_SEARCH = 'https://nyaa.si/?f=0&c=1_2&q=%22One+Pace%22&p='

// Tab names in the One Pace episode spreadsheet, taken from the live tab bar.
// onepace-stremio/scripts/arcs.json is close but spells "Arabasta" and lists a
// "Specials" tab that does not exist; an unknown tab returns the Arc Overview
// sheet instead of an error, so fetchArc validates the header.
const ARCS = [
  'Romance Dawn', 'Orange Town', 'Syrup Village', 'Gaimon', 'Baratie',
  'Arlong Park', "The Adventures of Buggy's Crew", 'Loguetown',
  'Reverse Mountain', 'Whisky Peak', 'The Trials of Koby-Meppo',
  'Little Garden', 'Drum Island', 'Alabasta', 'Jaya', 'Skypiea',
  'Long Ring Long Land', 'Water Seven', 'Enies Lobby', 'Post-Enies Lobby',
  'Thriller Bark', 'Sabaody Archipelago', 'Amazon Lily', 'Impel Down',
  'The Adventures of the Straw Hats', 'Marineford', 'Post-War',
  'Return to Sabaody', 'Fishman Island', 'Punk Hazard', 'Dressrosa', 'Zou',
  'Whole Cake Island', 'Reverie', 'Wano', 'Egghead'
].sort((a, b) => b.length - a.length) // longest first for title parsing

const noNyaa = process.argv.includes('--no-nyaa')

function log (...args) {
  console.error(new Date().toISOString().slice(11, 19), ...args)
}

async function cached (name, fn) {
  const path = join(CACHE, name)
  try {
    return await readFile(path, 'utf8')
  } catch {}
  const text = await fn()
  await mkdir(CACHE, { recursive: true })
  await writeFile(path, text)
  return text
}

async function getText (url) {
  const res = await fetch(url, { headers: { 'user-agent': 'shiru-onepace-catalog/1.0' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}: ${url}`)
  return res.text()
}

// --- tiny CSV parser (quoted fields, embedded commas/newlines) -------------
function parseCsv (text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' } else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' } else if (c !== '\r') field += c
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows
}

function unescapeXml (value = '') {
  return value
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function xmlTag (xml, tag) {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml)
  return match ? unescapeXml(match[1].trim()) : ''
}

// "Ep. 890-891, 894" -> [890,891,894]. Non-numeric specials are skipped.
function parseCoveredAnimeEpisodes (value = '') {
  const episodes = new Set()
  const cleaned = value.replace(/Ep\.\s*/gi, '')
  for (const part of cleaned.split(/,/)) {
    const token = part.trim()
    if (/intro/i.test(token)) continue // a recap of a later episode is not coverage
    if (/^\d+$/.test(token)) episodes.add(Number(token))
    else if (/^\d+\s*-\s*\d+$/.test(token)) {
      const [first, last] = token.split('-').map(Number)
      for (let ep = first; ep <= last; ep++) episodes.add(ep)
    }
  }
  return episodes
}

// --- sheets ----------------------------------------------------------------
async function fetchArc (arc) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(arc)}`
  const cacheName = `sheet-${arc.replaceAll(/[^a-z0-9]+/gi, '_')}.csv`
  const text = await cached(cacheName, () => getText(url))
  const csv = parseCsv(text)
  if (!csv[0]?.some(cell => cell.trim() === 'One Pace Episode')) {
    throw new Error(`unexpected sheet layout for tab ${arc} (unknown tab returns Arc Overview)`)
  }
  const rows = csv.slice(1) // header
  return rows.map(row => {
    const name = (row[1] ?? '').trim()
    const covered = parseCoveredAnimeEpisodes(row[3] ?? '')
    const numberMatch = name.match(/(\d+)\s*$/)
    return {
      arc,
      name,
      number: numberMatch ? Number(numberMatch[1]) : null,
      covered,
      crc: (row[6] ?? '').trim().toUpperCase() || null,
      crcExtended: (row[7] ?? '').trim().toUpperCase() || null
    }
  }).filter(row => row.name && row.covered.size)
}

function indexArc (rows) {
  const crc = new Map()
  const crcExtended = new Map()
  const byNumber = new Map()
  for (const row of rows) {
    if (row.crc) crc.set(row.crc, row)
    if (row.crcExtended) crcExtended.set(row.crcExtended, row)
    if (row.number !== null) byNumber.set(row.number, row)
  }
  return { crc, crcExtended, byNumber }
}

// --- rss -------------------------------------------------------------------
// The RSS description carries the tracks inside each release, e.g.
// <dt>Subtitle tracks</dt><dd>en, es-LatAm</dd><dt>Audio tracks</dt><dd>ja</dd>
function parseTracks (description) {
  const field = name => {
    const match = new RegExp(`<dt>${name}</dt>\\s*<dd>(.*?)</dd>`, 's').exec(description)
    return match ? match[1].split(',').map(value => value.trim()).filter(Boolean) : []
  }
  return { subs: field('Subtitle tracks'), audio: field('Audio tracks'), dubtitles: field('Dubtitles') }
}

function parseRss (xml) {
  const items = []
  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = match[1]
    const title = xmlTag(item, 'title')
    const hash = xmlTag(item, 'torrent:infoHash').toLowerCase()
    if (!hash) continue
    const magnet = xmlTag(item, 'torrent:magnetURI')
    const pubDate = xmlTag(item, 'pubDate')
    const category = xmlTag(item, 'category')
    const languages = parseTracks(xmlTag(item, 'description'))
    const resolutionMatch = title.match(/\[(\d+)p\]/)
    items.push({
      title,
      hash,
      magnet,
      category,
      languages,
      date: pubDate ? new Date(pubDate).toISOString() : null,
      resolution: resolutionMatch ? Number(resolutionMatch[1]) : null,
      crc: title.match(/\[([0-9A-F]{8})\]/)?.[1] ?? null
    })
  }
  return items
}

function parseTitleArc (title) {
  for (const arc of ARCS) {
    const at = title.toLowerCase().indexOf(arc.toLowerCase())
    if (at === -1) continue
    const rest = title.slice(at + arc.length)
    const number = rest.match(/^\s*(\d+)/)
    return { arc, number: number ? Number(number[1]) : null }
  }
  return { arc: null, number: null }
}

// --- nyaa ------------------------------------------------------------------
function parseSize (text) {
  const match = /([\d.]+)\s*(B|KiB|MiB|GiB|TiB)/i.exec(text)
  if (!match) return 0
  const units = { B: 1, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 }
  return Math.round(parseFloat(match[1]) * (units[match[2].toUpperCase()] ?? 1))
}

async function fetchNyaa () {
  const map = new Map()
  for (let page = 1; page <= 20; page++) {
    const html = await cached(`nyaa-${page}.html`, () => getText(`${NYAA_SEARCH}${page}`))
    let found = 0
    for (const match of html.matchAll(/<tr class="(?:default|success|danger)">([\s\S]*?)<\/tr>/g)) {
      const row = match[1]
      const hash = row.match(/urn:btih:([0-9a-fA-F]{40})/)?.[1]?.toLowerCase()
      if (!hash || map.has(hash)) continue
      const size = parseSize(row.match(/class="text-center">([\d.]+ [KMGT]iB)<\/td>/)?.[1] ?? '')
      const afterDate = row.split(/data-timestamp="\d+">[^<]*<\/td>/)[1] ?? ''
      const numbers = [...afterDate.matchAll(/<td class="text-center">(\d+)<\/td>/g)].map(m => Number(m[1]))
      map.set(hash, { size, seeders: numbers[0] ?? 0, leechers: numbers[1] ?? 0, downloads: numbers[2] ?? 0 })
      found++
    }
    log(`nyaa page ${page}: ${found} new`)
    if (found < 70) break
  }
  return map
}

// --- build -----------------------------------------------------------------
function checkCatalog (catalog) {
  for (const [episode, rows] of Object.entries(catalog.episodes)) {
    const seen = new Set()
    for (const row of rows) {
      assert.match(row.hash, /^[0-9a-f]{40}$/, `bad hash for ep ${episode}: ${row.hash}`)
      assert.ok(row.onepace.covered.includes(Number(episode)), `ep ${episode} missing from covered range: ${row.title}`)
      assert.match(row.magnet, /^magnet:\?xt=urn:btih:/, `bad magnet for ep ${episode}: ${row.title}`)
      assert.ok(!seen.has(row.hash), `duplicate hash for ep ${episode}: ${row.hash}`)
      assert.ok([1080, 720, 480, null].includes(row.onepace.resolution), `unexpected resolution: ${row.onepace.resolution}`)
      seen.add(row.hash)
    }
  }
}

async function main () {
  const arcIndexes = new Map()
  for (const arc of [...ARCS].sort()) {
    try {
      const rows = await fetchArc(arc)
      arcIndexes.set(arc, indexArc(rows))
      log(`sheet ${arc}: ${rows.length} rows`)
    } catch (error) {
      log(`sheet ${arc}: skipped (${error.message})`)
    }
  }

  const rss = parseRss(await cached('onepace-releases.rss', () => getText(RSS_URL)))
  log(`rss: ${rss.length} torrent items`)

  const nyaa = noNyaa ? new Map() : await fetchNyaa()
  log(`nyaa: ${nyaa.size} hashes`)

  const perEpisode = new Map()
  let matched = 0
  let skipped = 0

  for (const item of rss) {
    const fromTitle = parseTitleArc(item.title)
    let row = null
    let extended = false

    if (item.crc) {
      for (const index of arcIndexes.values()) {
        if (index.crc.has(item.crc)) { row = index.crc.get(item.crc); break }
        if (index.crcExtended.has(item.crc)) { row = index.crcExtended.get(item.crc); extended = true; break }
      }
    }
    if (!row && fromTitle.arc && fromTitle.number !== null) {
      const rowFromNumber = arcIndexes.get(fromTitle.arc)?.byNumber.get(fromTitle.number)
      if (rowFromNumber) row = rowFromNumber
    }

    // No sheet row means no trustworthy anime-episode mapping. Arc packs only
    // carry manga-chapter ranges in their titles, so mapping them to the whole
    // arc invents coverage (e.g. "Wano Act 1" -> all of Wano). Skip them.
    const covered = row?.covered ?? null
    const label = row ? `${row.arc} ${row.number ?? ''}`.trim() : fromTitle.arc
    if (!covered?.size) { skipped++; continue }

    const episodes = [...covered].sort((a, b) => a - b)
    const first = episodes[0]
    const last = episodes.at(-1)
    const peer = nyaa.get(item.hash)
    const resolution = item.resolution ? `[${item.resolution}p]` : ''
    const entry = {
      title: `[One Pace] ${label}${extended ? ' Extended' : ''} [${first}-${last}] ${resolution}${item.crc ? ` [${item.crc}]` : ''}`.replace(/\s+/g, ' ').trim(),
      hash: item.hash,
      magnet: item.magnet,
      size: peer?.size ?? 0,
      seeders: peer?.seeders ?? 0,
      leechers: peer?.leechers ?? 0,
      downloads: peer?.downloads ?? 0,
      date: item.date,
      languages: item.languages,
      onepace: { arc: row.arc, episode: row.number, resolution: item.resolution, extended, covered: episodes }
    }
    for (const episode of episodes) {
      const list = perEpisode.get(episode) ?? []
      if (!list.some(existing => existing.hash === entry.hash)) list.push(entry)
      perEpisode.set(episode, list)
    }
    matched++
  }

  for (const list of perEpisode.values()) {
    list.sort((a, b) => (b.onepace.resolution ?? 0) - (a.onepace.resolution ?? 0) || b.seeders - a.seeders || a.onepace.arc.localeCompare(b.onepace.arc))
  }

  const episodes = Object.fromEntries([...perEpisode.entries()].sort((a, b) => a[0] - b[0]).map(([episode, list]) => [String(episode), list]))
  const catalog = {
    generated: new Date().toISOString(),
    sources: { sheets: `https://docs.google.com/spreadsheets/d/${SHEET_ID}`, rss: RSS_URL, nyaa: 'https://nyaa.si/?c=1_2&q=%22One+Pace%22' },
    stats: { rssItems: rss.length, matched, skipped, episodes: perEpisode.size, nyaaHashes: nyaa.size },
    episodes
  }
  checkCatalog(catalog)
  await writeFile(OUT, JSON.stringify(catalog, null, 2) + '\n')
  log(`wrote ${OUT}: ${matched} matched, ${skipped} skipped, ${perEpisode.size} episodes`)
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
