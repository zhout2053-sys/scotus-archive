import React, { useEffect, useState } from 'react'
import { FileText, Download, ExternalLink, ShieldCheck, Bookmark, Search, Loader2, X } from 'lucide-react'
import { formatBytes, resolveLocalAsset } from '../utils/formatters'
import { loadCasePdfPages } from '../utils/pdfIndexClient'

function getSectionPillStyle(type, isActive) {
  if (isActive) {
    if (type === 'dissent') return 'border-[#8c1d24] bg-[#8c1d24] text-white'
    if (type === 'partial') return 'border-amber-700 bg-amber-700 text-white'
    if (type === 'concurrence') return 'border-[#2b6b7a] bg-[#2b6b7a] text-white'
    return 'border-[#1c3557] bg-[#1c3557] text-white'
  }
  if (type === 'dissent') return 'border-[#8c1d24]/25 bg-[#8c1d24]/6 text-[#8c1d24] hover:border-[#8c1d24]'
  if (type === 'partial') return 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-600'
  if (type === 'concurrence') return 'border-[#2b6b7a]/30 bg-[#2b6b7a]/8 text-[#1f525e] hover:border-[#2b6b7a]'
  return 'border-[#d6cfc0] bg-white text-[#1c3557] hover:border-[#1c3557]'
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function makeSnippet(text, query) {
  const lower = text.toLowerCase()
  const idx = lower.indexOf(query.toLowerCase())
  if (idx === -1) return text.slice(0, 140)
  const start = Math.max(0, idx - 60)
  const end = Math.min(text.length, idx + query.length + 90)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

function HighlightSnippet({ snippet, query }) {
  const parts = snippet.split(new RegExp(`(${escapeRegExp(query)})`, 'ig'))
  return (
    <span>
      {parts.map((p, idx) =>
        p.toLowerCase() === query.toLowerCase() ? (
          <mark key={idx} className="rounded bg-[#b48a3e]/25 px-0.5 font-semibold text-[#5c3d09]">
            {p}
          </mark>
        ) : (
          <React.Fragment key={idx}>{p}</React.Fragment>
        )
      )}
    </span>
  )
}

export default function PdfViewer({
  caseId = null,
  localPath,
  sourceUrl,
  filename,
  sizeBytes,
  sections = [],
  pageCount = null,
  initialPage = null,
  title = '官方判决书原文 PDF',
  heightClass = 'h-[72vh] min-h-[520px]',
}) {
  const localHref = resolveLocalAsset(localPath)
  const [activePage, setActivePage] = useState(initialPage || null)
  const [frameKey, setFrameKey] = useState(0)

  // In-case local PDF search state
  const [inPdfQuery, setInPdfQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(null)
  const [searchHits, setSearchHits] = useState([]) // [{ page, count, snippet }]

  useEffect(() => {
    setActivePage(initialPage || null)
    setFrameKey((k) => k + 1)
  }, [localHref, initialPage])

  useEffect(() => {
    // Reset in-PDF search whenever case switches
    setInPdfQuery('')
    setSubmittedQuery('')
    setSearchHits([])
    setSearchError(null)
  }, [caseId, localHref])

  if (!localHref && !sourceUrl) {
    return (
      <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-[#f7f4ed] p-6 text-center text-sm text-[#656b76]">
        本案尚未发布正式 Slip Opinion PDF（可能处于审理中或尚未宣判）。
      </div>
    )
  }

  const effectiveHref = localHref ? (activePage ? `${localHref}#page=${activePage}` : localHref) : null

  const handleJumpPage = (pageNum) => {
    setActivePage(pageNum)
    setFrameKey((k) => k + 1)
  }

  const handleInPdfSearch = async (e) => {
    e.preventDefault()
    const q = inPdfQuery.trim()
    setSubmittedQuery(q)
    if (q.length < 2 || !caseId) {
      setSearchHits([])
      return
    }
    try {
      setSearching(true)
      setSearchError(null)
      const pages = await loadCasePdfPages(caseId)
      const qLower = q.toLowerCase()
      const rx = new RegExp(escapeRegExp(q), 'gi')
      const hits = []
      for (const [pgNum, pgText] of pages) {
        if (pgText.toLowerCase().includes(qLower)) {
          const matches = pgText.match(rx)
          hits.push({
            page: pgNum,
            count: matches ? matches.length : 1,
            snippet: makeSnippet(pgText, q),
          })
        }
      }
      setSearchHits(hits)
      if (hits.length > 0) {
        handleJumpPage(hits[0].page)
      }
    } catch (err) {
      setSearchError(err.message || '本案文本检索失败')
    } finally {
      setSearching(false)
    }
  }

  const clearInPdfSearch = () => {
    setInPdfQuery('')
    setSubmittedQuery('')
    setSearchHits([])
    setSearchError(null)
  }

  const totalMentions = searchHits.reduce((acc, h) => acc + h.count, 0)

  return (
    <div className="overflow-hidden rounded-xl border border-[#ded8cc] bg-white shadow-2xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e1d6] bg-[#f7f4ed] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#8c1d24]/10 text-[#8c1d24]">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-[#1c1f24]">{title}</span>
              {localHref && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#2c5e3b]/12 px-2 py-0.5 text-[11px] font-medium text-[#2c5e3b]">
                  <ShieldCheck className="h-3 w-3" />
                  本地缓存 · 无需代理
                </span>
              )}
              {activePage && (
                <span className="rounded bg-[#1c3557]/10 px-2 py-0.5 font-mono-legal text-[11px] font-semibold text-[#1c3557]">
                  第 {activePage} 页{pageCount ? ` / 共 ${pageCount} 页` : ''}
                </span>
              )}
            </div>
            <p className="truncate font-mono-legal text-xs text-[#6b7280]">
              {filename || localPath || sourceUrl}
              {sizeBytes ? ` · ${formatBytes(sizeBytes)}` : ''}
              {pageCount && !activePage ? ` · 共 ${pageCount} 页` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {localHref && (
            <>
              <a
                href={effectiveHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6cfc0] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1f24] transition hover:border-[#1c3557] hover:text-[#1c3557]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{activePage ? `新标签页打开 (P.${activePage})` : '新标签页打开'}</span>
              </a>
              <a
                href={localHref}
                download={filename || true}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1c3557] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#142742]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下载本地 PDF</span>
              </a>
            </>
          )}
          {!localHref && sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6cfc0] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1f24] hover:border-[#1c3557]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>官方源 PDF</span>
            </a>
          )}
        </div>
      </div>

      {/* Opinion TOC page anchors */}
      {localHref && sections && sections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#e6e1d6] bg-[#faf8f4] px-4 py-2.5">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#545963]">
            <Bookmark className="h-3.5 w-3.5 text-[#8c1d24]" />
            <span>意见目录锚点：</span>
          </span>
          {sections.map((sec, idx) => {
            const isActive = activePage === sec.page
            return (
              <button
                key={`${sec.type}-${sec.page}-${idx}`}
                type="button"
                onClick={() => handleJumpPage(sec.page)}
                title={`${sec.label} (Page ${sec.page})`}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${getSectionPillStyle(
                  sec.type,
                  isActive
                )}`}
              >
                <span>{sec.label_zh || sec.label}</span>
                <span className="font-mono-legal opacity-80">P.{sec.page}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* Single-Case In-PDF Local Search Bar */}
      {localHref && caseId && (
        <div className="border-b border-[#e6e1d6] bg-white px-4 py-2.5">
          <form onSubmit={handleInPdfSearch} className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7f89]" />
              <input
                type="search"
                value={inPdfQuery}
                onChange={(e) => setInPdfQuery(e.target.value)}
                placeholder="在本案 PDF 内搜词并列出命中页码（如 Wong Kim Ark、1401、standing）..."
                aria-label="本案 PDF 内局部搜词"
                className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] py-1.5 pr-8 pl-8 text-xs text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
              />
              {inPdfQuery && (
                <button
                  type="button"
                  onClick={clearInPdfSearch}
                  aria-label="清空本案搜索"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-[#7a7f89] hover:text-[#1c1f24]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching || inPdfQuery.trim().length < 2}
              className="inline-flex items-center gap-1 rounded-lg border border-[#1c3557] bg-[#1c3557] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#142742] disabled:opacity-50"
            >
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              <span>本案搜词</span>
            </button>
          </form>

          {searchError && <p className="mt-2 text-xs text-[#8c1d24]">{searchError}</p>}

          {submittedQuery.length >= 2 && !searching && !searchError && (
            <div className="mt-2.5 space-y-2">
              {searchHits.length === 0 ? (
                <p className="text-xs text-[#656b76]">
                  本案判决书全文未检索到 <strong className="font-mono-legal text-[#1c1f24]">“{submittedQuery}”</strong>。
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[#545963]">
                      命中 <strong className="text-[#8c1d24]">{searchHits.length}</strong> 页（共{' '}
                      <strong>{totalMentions}</strong> 处）：
                    </span>
                    {searchHits.slice(0, 24).map((h) => {
                      const isActive = activePage === h.page
                      return (
                        <button
                          key={h.page}
                          type="button"
                          onClick={() => handleJumpPage(h.page)}
                          className={`rounded border px-2 py-0.5 font-mono-legal text-[11px] font-medium transition ${
                            isActive
                              ? 'border-[#8c1d24] bg-[#8c1d24] text-white'
                              : 'border-[#d6cfc0] bg-[#faf8f4] text-[#1c3557] hover:border-[#1c3557]'
                          }`}
                        >
                          P.{h.page}
                          {h.count > 1 ? ` ×${h.count}` : ''}
                        </button>
                      )
                    })}
                    {searchHits.length > 24 && (
                      <span className="font-mono-legal text-[11px] text-[#7a7f89]">
                        +{searchHits.length - 24} 页
                      </span>
                    )}
                  </div>

                  {/* Active or first hit snippet preview */}
                  {(() => {
                    const activeHit = searchHits.find((h) => h.page === activePage) || searchHits[0]
                    return (
                      <div className="rounded-lg border border-[#ebe6dc] bg-[#faf8f4] px-3 py-2 text-xs leading-relaxed text-[#3d424b]">
                        <span className="mr-1.5 font-mono-legal font-semibold text-[#8c1d24]">
                          [P.{activeHit.page}]
                        </span>
                        <HighlightSnippet snippet={activeHit.snippet} query={submittedQuery} />
                      </div>
                    )
                  })()}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Embedded viewer */}
      {localHref ? (
        <div className="relative bg-[#525659]">
          <iframe
            key={`${effectiveHref}-${frameKey}`}
            src={effectiveHref}
            title={title}
            className={`w-full border-0 ${heightClass}`}
          />
          <div className="border-t border-[#e6e1d6] bg-[#faf8f4] px-4 py-2 text-xs text-[#656b76]">
            点击上方目录锚点或使用「本案搜词」可直达指定页码；如移动端浏览器无法内嵌预览 PDF，请点击右上角「新标签页打开」或「下载本地 PDF」阅读。
          </div>
        </div>
      ) : (
        <div className="bg-[#faf8f4] p-6 text-center text-sm text-[#545963]">
          该 PDF 暂未缓存到本地，您可点击右上角按钮查看官方源文档。
        </div>
      )}
    </div>
  )
}
