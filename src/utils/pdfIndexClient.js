/**
 * Shared lazy-loaded client for sharded PDF full-text search indexes
 * and the cross-case precedent/authority citation reverse-lookup index.
 *
 * Guarantees 0 KB extra download on initial page load; all JSON assets
 * are fetched on demand and cached in memory for instant repeat queries.
 */

let manifestPromise = null
const shardPromises = new Map()
let citationsIndexPromise = null

export function loadPdfManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch('./data/pdf_index/manifest.json').then((res) => {
      if (!res.ok) throw new Error(`无法加载 PDF 索引清单 (HTTP ${res.status})`)
      return res.json()
    })
  }
  return manifestPromise
}

export function loadPdfShard(filename) {
  if (!shardPromises.has(filename)) {
    const p = fetch(`./data/pdf_index/${filename}`).then((res) => {
      if (!res.ok) throw new Error(`分片 ${filename} 加载失败 (HTTP ${res.status})`)
      return res.json()
    })
    shardPromises.set(filename, p)
  }
  return shardPromises.get(filename)
}

/**
 * Load ONLY the single shard containing `caseId` and return its [[pageNum, text], ...] array.
 */
export async function loadCasePdfPages(caseId) {
  if (!caseId) return []
  const manifest = await loadPdfManifest()
  const shards = manifest?.shards || []

  // Fast path: manifest includes per-shard `case_ids`
  let targetShard = shards.find((s) => Array.isArray(s.case_ids) && s.case_ids.includes(caseId))
  if (!targetShard) {
    // Fallback: match by term prefix
    const termPrefix = caseId.split('-')[0]
    const candidates = shards.filter((s) => s.term === termPrefix || s.term === 'landmarks')
    for (const sh of candidates) {
      const docs = await loadPdfShard(sh.file)
      const hit = docs.find((d) => d.id === caseId)
      if (hit) return hit.p || []
    }
    return []
  }

  const docs = await loadPdfShard(targetShard.file)
  const doc = docs.find((d) => d.id === caseId)
  return doc?.p || []
}

export function loadCitationsIndex() {
  if (!citationsIndexPromise) {
    citationsIndexPromise = fetch('./data/citations_index.json').then((res) => {
      if (!res.ok) throw new Error(`无法加载先例引用索引 (HTTP ${res.status})`)
      return res.json()
    })
  }
  return citationsIndexPromise
}
