import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, FileText, Loader2, ArrowRight, BookOpen } from 'lucide-react'
import { formatBytes } from '../utils/formatters'
import { loadPdfManifest, loadPdfShard } from '../utils/pdfIndexClient'

const EXAMPLE_QUERIES = [
  'strict scrutiny',
  'major questions',
  'Wong Kim Ark',
  'Loper Bright',
  'Youngstown',
  'Groff',
]

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildSnippet(text, query) {
  const lower = text.toLowerCase()
  const qLower = query.toLowerCase()
  const idx = lower.indexOf(qLower)
  if (idx === -1) return text.slice(0, 180)
  const start = Math.max(0, idx - 85)
  const end = Math.min(text.length, idx + query.length + 115)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return `${prefix}${text.slice(start, end)}${suffix}`
}

function HighlightedSnippet({ snippet, query }) {
  if (!query) return <span>{snippet}</span>
  const parts = snippet.split(new RegExp(`(${escapeRegex(query)})`, 'ig'))
  return (
    <span>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={i} className="rounded bg-[#b48a3e]/25 px-0.5 font-semibold text-[#5c3d09]">
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </span>
  )
}

export default function PdfFullTextSearch({ onOpenCasePage }) {
  const [manifest, setManifest] = useState(null)
  const [selectedTerm, setSelectedTerm] = useState('all')
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [loadingManifest, setLoadingManifest] = useState(false)
  const [loadingShards, setLoadingShards] = useState(false)
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 0 })
  const [error, setError] = useState(null)

  // In-memory cache of loaded shard files so switching queries is instant (<20ms)
  const shardCacheRef = useRef(new Map())
  const [cacheVersion, setCacheVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function loadManifest() {
      try {
        setLoadingManifest(true)
        const json = await loadPdfManifest()
        if (!cancelled) {
          setManifest(json)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(err.message || '加载 PDF 索引失败')
      } finally {
        if (!cancelled) setLoadingManifest(false)
      }
    }
    loadManifest()
    return () => {
      cancelled = true
    }
  }, [])

  const targetShards = useMemo(() => {
    if (!manifest?.shards) return []
    if (selectedTerm === 'all') return manifest.shards
    return manifest.shards.filter((s) => s.term === selectedTerm)
  }, [manifest, selectedTerm])

  const ensureShardsLoaded = async (shardsToLoad) => {
    const missing = shardsToLoad.filter((s) => !shardCacheRef.current.has(s.file))
    if (missing.length === 0) return
    setLoadingShards(true)
    setLoadProgress({ loaded: 0, total: missing.length })
    try {
      let done = 0
      await Promise.all(
        missing.map(async (sh) => {
          const docs = await loadPdfShard(sh.file)
          shardCacheRef.current.set(sh.file, docs)
          done += 1
          setLoadProgress({ loaded: done, total: missing.length })
        })
      )
      setCacheVersion((v) => v + 1)
    } catch (err) {
      setError(err.message || '分片索引加载失败')
    } finally {
      setLoadingShards(false)
    }
  }

  const runSearch = async (rawQuery) => {
    const q = rawQuery.trim()
    setQuery(rawQuery)
    setSubmittedQuery(q)
    if (q.length < 2 || targetShards.length === 0) return
    await ensureShardsLoaded(targetShards)
  }

  // Re-ensure shards if term changes while a query is active
  useEffect(() => {
    if (submittedQuery.length >= 2 && targetShards.length > 0) {
      ensureShardsLoaded(targetShards)
    }
  }, [selectedTerm, manifest])

  const results = useMemo(() => {
    const q = submittedQuery.trim()
    if (q.length < 2 || !manifest) return []
    const qLower = q.toLowerCase()
    const hits = []

    for (const sh of targetShards) {
      const docs = shardCacheRef.current.get(sh.file)
      if (!docs) continue
      for (const doc of docs) {
        const matchedPages = []
        let firstSnippet = ''
        for (const [pageNum, pageText] of doc.p) {
          if (pageText.toLowerCase().includes(qLower)) {
            matchedPages.push(pageNum)
            if (!firstSnippet) {
              firstSnippet = buildSnippet(pageText, q)
            }
          }
        }
        if (matchedPages.length > 0) {
          hits.push({
            id: doc.id,
            docket: doc.d,
            name: doc.n,
            titleZh: doc.z,
            term: doc.t,
            pages: matchedPages,
            snippet: firstSnippet,
          })
        }
      }
    }

    hits.sort((a, b) => b.pages.length - a.pages.length || b.term.localeCompare(a.term))
    return hits
  }, [submittedQuery, targetShards, cacheVersion, manifest])

  const terms = useMemo(() => {
    if (!manifest?.shards) return []
    const uniq = [...new Set(manifest.shards.map((s) => s.term))]
    const rolling = uniq.filter((t) => t !== 'landmarks').sort((a, b) => b.localeCompare(a))
    if (uniq.includes('landmarks')) rolling.push('landmarks')
    return rolling
  }, [manifest])

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#efeae0] pb-3.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#8c1d24]" />
            <h2 className="font-serif-legal text-base font-bold text-[#1c1f24]">
              判决书 PDF 全文检索（按需分片加载）
            </h2>
          </div>
          {manifest && (
            <span className="font-mono-legal text-xs text-[#656b76]">
              已索引 {manifest.total_pdfs} 份判决书 · 共 {manifest.total_pages.toLocaleString()} 页 · 分片总计{' '}
              {formatBytes(manifest.total_bytes)}
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            runSearch(query)
          }}
          className="mt-4 flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7a7f89]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入先例名、审查标准或法条原文（如 strict scrutiny、major questions、Groff）..."
              aria-label="判决书 PDF 全文搜索"
              className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] py-2.5 pr-4 pl-10 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={selectedTerm}
            onChange={(e) => setSelectedTerm(e.target.value)}
            aria-label="全文检索开庭期范围"
            className="rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2.5 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            <option value="all">全部判决书 ({manifest?.total_pdfs || 152} 份)</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t === 'landmarks' ? '经典先例库 (Landmark Cases)' : `October Term ${t}`}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={loadingShards || loadingManifest}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1c3557] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#142742] disabled:opacity-60"
          >
            {loadingShards ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>检索全文</span>
          </button>
        </form>

        {/* Example legal terms */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[#7a7f89]">法学检索示例：</span>
          {EXAMPLE_QUERIES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => runSearch(ex)}
              className="rounded-full border border-[#ded8cc] bg-[#faf8f4] px-2.5 py-0.5 font-mono-legal text-[11px] text-[#3d424b] transition hover:border-[#8c1d24] hover:text-[#8c1d24]"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#8c1d24]/30 bg-white p-4 text-xs text-[#8c1d24]">
          {error}
        </div>
      )}

      {loadingShards && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#e2dcd0] bg-white py-10 text-sm text-[#545963]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1c3557]" />
          <span>
            正在按需加载全文索引分片（{loadProgress.loaded} / {loadProgress.total}），加载后本地缓存，后续搜索毫秒级响应...
          </span>
        </div>
      )}

      {!loadingShards && submittedQuery.length >= 2 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[#545963]">
            <span>
              在判决书原文中检索「<strong className="text-[#1c1f24]">{submittedQuery}</strong>」共命中{' '}
              <strong className="font-mono-legal text-[#8c1d24]">{results.length}</strong> 份判决书（共{' '}
              <strong className="font-mono-legal text-[#1c3557]">
                {results.reduce((acc, r) => acc + r.pages.length, 0)}
              </strong>{' '}
              页）
            </span>
          </div>

          {results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-white p-10 text-center text-sm text-[#656b76]">
              在所选开庭期的判决书全文中未命中「{submittedQuery}」，可尝试更换英文法律术语或切换为「全部开庭期」。
            </div>
          ) : (
            <div className="space-y-3">
              {results.slice(0, 60).map((hit) => (
                <article
                  key={hit.id}
                  className="rounded-xl border border-[#e3ddd2] bg-white p-4 shadow-2xs transition hover:border-[#bfb6a5] sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-[#1c3557] px-2 py-0.5 font-mono-legal font-semibold text-[#f7f1e3]">
                        OT {hit.term}
                      </span>
                      <span className="rounded border border-[#ded8cc] bg-[#f7f4ed] px-2 py-0.5 font-mono-legal text-[#3d424b]">
                        No. {hit.docket}
                      </span>
                      <span className="rounded-full bg-[#8c1d24]/10 px-2 py-0.5 font-mono-legal text-[11px] font-semibold text-[#8c1d24]">
                        命中 {hit.pages.length} 页
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenCasePage(hit.id, hit.pages[0])}
                      className="inline-flex items-center gap-1 rounded-md bg-[#1c3557] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-[#142742]"
                    >
                      <span>直达第 {hit.pages[0]} 页</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenCasePage(hit.id, hit.pages[0])}
                    className="mt-2 block text-left focus:outline-none"
                  >
                    <h3 className="font-serif-legal text-base font-bold text-[#1c1f24] hover:text-[#8c1d24]">
                      {hit.name}
                    </h3>
                    {hit.titleZh && <p className="mt-0.5 text-xs font-medium text-[#545963]">{hit.titleZh}</p>}
                  </button>

                  <p className="mt-2 rounded-lg bg-[#faf8f4] px-3 py-2 text-xs leading-relaxed text-[#363c46]">
                    <HighlightedSnippet snippet={hit.snippet} query={submittedQuery} />
                  </p>

                  {/* Clickable matched page anchors */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#7a7f89]">
                      <FileText className="h-3 w-3" />
                      命中页码：
                    </span>
                    {hit.pages.slice(0, 14).map((pg) => (
                      <button
                        key={pg}
                        type="button"
                        onClick={() => onOpenCasePage(hit.id, pg)}
                        className="rounded border border-[#ded8cc] bg-white px-2 py-0.5 font-mono-legal text-[11px] font-medium text-[#1c3557] transition hover:border-[#8c1d24] hover:bg-[#8c1d24] hover:text-white"
                      >
                        P.{pg}
                      </button>
                    ))}
                    {hit.pages.length > 14 && (
                      <span className="text-[11px] text-[#7a7f89]">等 {hit.pages.length} 页</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
