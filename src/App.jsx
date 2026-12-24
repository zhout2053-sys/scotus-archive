import React, { useEffect, useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import {
  FileText,
  Scale,
  BookMarked,
  Clock,
  ArrowRight,
  Download,
  AlertCircle,
  Search,
} from 'lucide-react'
import Header from './components/Header'
import UpdatesTimeline from './components/UpdatesTimeline'
import CaseFilters from './components/CaseFilters'
import CaseCard from './components/CaseCard'
import CaseDetail from './components/CaseDetail'
import PdfQuickModal from './components/PdfQuickModal'
import { formatBytes, formatDate, resolveLocalAsset } from './utils/formatters'

function parseHashRoute() {
  const hash = window.location.hash || ''
  const caseMatch = hash.match(/^#\/case\/(.+)$/)
  if (caseMatch) {
    return { view: 'detail', caseId: decodeURIComponent(caseMatch[1]) }
  }
  if (hash === '#/cases') {
    return { view: 'cases', caseId: null }
  }
  return { view: 'home', caseId: null }
}

export default function App() {
  const [casesData, setCasesData] = useState({ meta: {}, cases: [] })
  const [updatesData, setUpdatesData] = useState({ meta: {}, updates: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [route, setRoute] = useState(() => parseHashRoute())
  const [lastListView, setLastListView] = useState('cases')

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTerm, setSelectedTerm] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [selectedAuthor, setSelectedAuthor] = useState('all')
  const [selectedIssueArea, setSelectedIssueArea] = useState('all')
  const [sortBy, setSortBy] = useState('date_desc')
  const [onlyPdf, setOnlyPdf] = useState(false)
  const [voteFilter, setVoteFilter] = useState('all') // 'all' | 'unanimous' | 'split'

  // Quick PDF preview modal state
  const [quickPdf, setQuickPdf] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function loadData() {
      try {
        setLoading(true)
        const [casesRes, updatesRes] = await Promise.all([
          fetch('./data/cases.json'),
          fetch('./data/updates.json'),
        ])
        if (!casesRes.ok) throw new Error(`加载 cases.json 失败 (HTTP ${casesRes.status})`)
        if (!updatesRes.ok) throw new Error(`加载 updates.json 失败 (HTTP ${updatesRes.status})`)
        const [cJson, uJson] = await Promise.all([casesRes.json(), updatesRes.json()])
        if (cancelled) return
        setCasesData(Array.isArray(cJson) ? { meta: {}, cases: cJson } : cJson)
        setUpdatesData(Array.isArray(uJson) ? { meta: {}, updates: uJson } : uJson)
        setError(null)
      } catch (err) {
        if (!cancelled) setError(err.message || '数据加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadData()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    function onHashChange() {
      setRoute(parseHashRoute())
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const cases = casesData.cases || []
  const updates = updatesData.updates || []
  const meta = casesData.meta || {}

  const navigateToTab = (tab) => {
    window.location.hash = tab === 'cases' ? '#/cases' : '#/'
    setRoute({ view: tab, caseId: null })
  }

  const navigateToCase = (caseId) => {
    if (route.view === 'home' || route.view === 'cases') {
      setLastListView(route.view)
    }
    window.location.hash = `#/case/${encodeURIComponent(caseId)}`
    setRoute({ view: 'detail', caseId })
  }

  const handleGlobalSearchChange = (value) => {
    setSearchQuery(value)
    if (value.trim() && route.view !== 'cases') {
      window.location.hash = '#/cases'
      setRoute({ view: 'cases', caseId: null })
      setSortBy('relevance')
    } else if (!value.trim() && sortBy === 'relevance') {
      setSortBy('date_desc')
    }
  }

  // Build Fuse.js full-text search index
  const fuse = useMemo(() => {
    return new Fuse(cases, {
      includeScore: true,
      threshold: 0.36,
      ignoreLocation: true,
      minMatchCharLength: 2,
      keys: [
        { name: 'name', weight: 3.0 },
        { name: 'summary_zh.title_zh', weight: 2.8 },
        { name: 'docket_number', weight: 2.6 },
        { name: 'citation', weight: 2.0 },
        { name: 'author', weight: 1.8 },
        { name: 'holding_summary', weight: 1.7 },
        { name: 'summary_zh.issue_zh', weight: 1.7 },
        { name: 'summary_zh.facts_zh', weight: 1.3 },
        { name: 'question', weight: 1.4 },
        { name: 'facts', weight: 1.0 },
        { name: 'conclusion', weight: 1.1 },
        { name: 'lower_court', weight: 1.0 },
        { name: 'issue_areas', weight: 1.2 },
        { name: 'term', weight: 1.0 },
      ],
    })
  }, [cases])

  const casesById = useMemo(() => {
    const map = new Map()
    for (const c of cases) {
      if (c?.id) map.set(c.id, c)
    }
    return map
  }, [cases])

  const availableTerms = useMemo(() => {
    return [...new Set(cases.map((c) => c.term).filter(Boolean))].sort((a, b) => b.localeCompare(a))
  }, [cases])

  const availableAuthors = useMemo(() => {
    return [...new Set(cases.map((c) => c.author).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  }, [cases])

  const availableIssueAreas = useMemo(() => {
    const counts = new Map()
    for (const c of cases) {
      for (const area of c.issue_areas || []) {
        counts.set(area, (counts.get(area) || 0) + 1)
      }
    }
    return [...counts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
  }, [cases])

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim()
    let list = q ? fuse.search(q).map((r) => r.item) : [...cases]

    if (selectedTerm !== 'all') {
      list = list.filter((c) => c.term === selectedTerm)
    }
    if (selectedStatus !== 'all') {
      list = list.filter((c) => c.status === selectedStatus)
    }
    if (selectedAuthor !== 'all') {
      list = list.filter((c) => c.author === selectedAuthor)
    }
    if (selectedIssueArea !== 'all') {
      list = list.filter((c) => (c.issue_areas || []).includes(selectedIssueArea))
    }
    if (onlyPdf) {
      list = list.filter((c) => c.pdf?.downloaded && c.pdf?.local_path)
    }
    if (voteFilter === 'unanimous') {
      list = list.filter((c) => {
        const d = c.decision
        if (!d) return false
        return d.minority_vote === 0 && (d.majority_vote ?? 0) >= 8
      })
    } else if (voteFilter === 'split') {
      list = list.filter((c) => {
        const ratio = c.decision?.vote_ratio
        return ratio === '6-3' || ratio === '5-4' || ratio === '5-3' || ratio === '4-4'
      })
    }

    const effectiveSort = q && sortBy === 'relevance' ? 'relevance' : sortBy
    if (effectiveSort === 'date_desc') {
      list.sort((a, b) => {
        const da = a.decided_date || a.argued_date || a.granted_date || ''
        const db = b.decided_date || b.argued_date || b.granted_date || ''
        return db.localeCompare(da) || (b.term || '').localeCompare(a.term || '')
      })
    } else if (effectiveSort === 'date_asc') {
      list.sort((a, b) => {
        const da = a.decided_date || a.argued_date || a.granted_date || ''
        const db = b.decided_date || b.argued_date || b.granted_date || ''
        return da.localeCompare(db)
      })
    } else if (effectiveSort === 'docket') {
      list.sort((a, b) => (a.docket_number || '').localeCompare(b.docket_number || '', undefined, { numeric: true }))
    }

    return list
  }, [cases, fuse, searchQuery, selectedTerm, selectedStatus, selectedAuthor, selectedIssueArea, onlyPdf, voteFilter, sortBy])

  const selectedCase = useMemo(() => {
    if (route.view !== 'detail' || !route.caseId) return null
    return cases.find((c) => c.id === route.caseId) || null
  }, [cases, route])

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedTerm !== 'all' ||
    selectedStatus !== 'all' ||
    selectedAuthor !== 'all' ||
    selectedIssueArea !== 'all' ||
    onlyPdf ||
    voteFilter !== 'all'

  const resetFilters = () => {
    setSearchQuery('')
    setSelectedTerm('all')
    setSelectedStatus('all')
    setSelectedAuthor('all')
    setSelectedIssueArea('all')
    setOnlyPdf(false)
    setVoteFilter('all')
    setSortBy('date_desc')
  }

  const decidedCount = meta.decided_count ?? cases.filter((c) => c.status === 'decided').length
  const pendingCount = meta.pending_count ?? cases.filter((c) => c.status === 'pending').length
  const dismissedCount = meta.dismissed_count ?? cases.filter((c) => c.status === 'dismissed').length

  const featuredMeritsCases = useMemo(() => {
    return cases
      .filter((c) => c.status === 'decided' && (c.decision?.vote_ratio || c.facts))
      .slice(0, 5)
  }, [cases])

  const grantedPdfs = meta.granted_noted_pdfs || []

  return (
    <div className="min-h-screen bg-[#faf8f4] text-[#1c1f24]">
      <Header
        activeTab={route.view === 'detail' ? lastListView : route.view}
        onTabChange={navigateToTab}
        searchQuery={searchQuery}
        onSearchChange={handleGlobalSearchChange}
        onSearchSubmit={() => navigateToTab('cases')}
        lastSyncedAt={meta.generated_at}
        totalCases={cases.length}
        pdfCount={meta.pdf_cached_count ?? cases.filter((c) => c.pdf?.downloaded).length}
      />

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#1c3557] border-t-transparent" />
            <p className="mt-3 text-sm text-[#656b76]">正在加载本地案例索引与判决动态...</p>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-xl rounded-xl border border-[#8c1d24]/30 bg-white p-6 text-center shadow-2xs">
            <AlertCircle className="mx-auto h-8 w-8 text-[#8c1d24]" />
            <h2 className="mt-2 font-serif-legal text-lg font-bold text-[#1c1f24]">无法读取本地归档数据</h2>
            <p className="mt-1 text-sm text-[#545963]">{error}</p>
            <p className="mt-3 text-xs text-[#7a7f89]">
              请先运行 <code className="rounded bg-[#f3efe6] px-1.5 py-0.5 font-mono-legal">python scripts/sync_scotus.py</code> 生成{' '}
              <code className="rounded bg-[#f3efe6] px-1.5 py-0.5 font-mono-legal">data/cases.json</code> 与{' '}
              <code className="rounded bg-[#f3efe6] px-1.5 py-0.5 font-mono-legal">data/updates.json</code>。
            </p>
          </div>
        ) : route.view === 'detail' ? (
          <CaseDetail caseItem={selectedCase} onBack={() => navigateToTab(lastListView)} />
        ) : route.view === 'home' ? (
          <div className="space-y-8">
            {/* Compact Academic Overview Stats */}
            <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  navigateToTab('cases')
                }}
                className="group rounded-xl border border-[#e2dcd0] bg-white p-4 text-left shadow-2xs transition hover:border-[#1c3557]"
              >
                <div className="flex items-center justify-between text-xs text-[#656b76]">
                  <span>已归档案件总数</span>
                  <Scale className="h-4 w-4 text-[#1c3557]" />
                </div>
                <div className="mt-2 font-serif-legal text-2xl font-bold text-[#1c1f24]">{cases.length}</div>
                <div className="mt-1 text-xs text-[#656b76]">
                  覆盖 {availableTerms.map((t) => `OT ${t}`).join(' · ')}
                  {dismissedCount > 0 ? ` · 含 ${dismissedCount} 案已驳回/撤案` : ''}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  setSelectedStatus('decided')
                  navigateToTab('cases')
                }}
                className="group rounded-xl border border-[#e2dcd0] bg-white p-4 text-left shadow-2xs transition hover:border-[#8c1d24]"
              >
                <div className="flex items-center justify-between text-xs text-[#656b76]">
                  <span>已宣判 Slip Opinions</span>
                  <FileText className="h-4 w-4 text-[#8c1d24]" />
                </div>
                <div className="mt-2 font-serif-legal text-2xl font-bold text-[#1c1f24]">{decidedCount}</div>
                <div className="mt-1 text-xs text-[#2c5e3b]">
                  已本地缓存 {meta.pdf_cached_count ?? 0} 份官方判决书 PDF
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  setSelectedStatus('pending')
                  navigateToTab('cases')
                }}
                className="group rounded-xl border border-[#e2dcd0] bg-white p-4 text-left shadow-2xs transition hover:border-[#b48a3e]"
              >
                <div className="flex items-center justify-between text-xs text-[#656b76]">
                  <span>本庭期已受理 / 审理中</span>
                  <BookMarked className="h-4 w-4 text-[#b48a3e]" />
                </div>
                <div className="mt-2 font-serif-legal text-2xl font-bold text-[#1c1f24]">{pendingCount}</div>
                <div className="mt-1 text-xs text-[#656b76]">
                  同步自 Granted &amp; Noted{dismissedCount > 0 ? `（另含 ${dismissedCount} 案已撤案）` : ' 清单'}
                </div>
              </button>

              <div className="rounded-xl border border-[#e2dcd0] bg-white p-4 shadow-2xs">
                <div className="flex items-center justify-between text-xs text-[#656b76]">
                  <span>最新动态条目</span>
                  <Clock className="h-4 w-4 text-[#1c3557]" />
                </div>
                <div className="mt-2 font-serif-legal text-2xl font-bold text-[#1c1f24]">{updates.length}</div>
                <div className="mt-1 text-xs text-[#656b76]">含判决书、例行命令与特别命令</div>
              </div>
            </section>

            {/* Main 2-column home layout */}
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <UpdatesTimeline
                  updates={updates}
                  casesById={casesById}
                  onSelectCase={navigateToCase}
                  onQuickPdf={setQuickPdf}
                />
              </div>

              {/* Right scholarly sidebar */}
              <aside className="space-y-6 lg:col-span-4">
                {/* Featured Merits Decisions */}
                <section className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-[#efeae0] pb-3">
                    <h3 className="font-serif-legal text-base font-bold text-[#1c1f24]">重点实审裁决速览</h3>
                    <button
                      type="button"
                      onClick={() => navigateToTab('cases')}
                      className="inline-flex items-center gap-0.5 text-xs font-medium text-[#1c3557] hover:underline"
                    >
                      <span>全部案例</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-[#f2eee6]">
                    {featuredMeritsCases.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => navigateToCase(c.id)}
                        className="group block w-full py-3 text-left first:pt-1 last:pb-0 focus:outline-none"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono-legal text-[#656b76]">
                            OT {c.term} · No. {c.docket_number}
                          </span>
                          {c.decision?.vote_ratio && (
                            <span className="rounded bg-[#8c1d24]/10 px-1.5 py-0.5 font-mono-legal font-bold text-[#8c1d24]">
                              {c.decision.vote_ratio}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-serif-legal text-sm font-bold text-[#1c1f24] group-hover:text-[#8c1d24]">
                          {c.name}
                        </div>
                        {c.summary_zh?.title_zh && (
                          <div className="mt-0.5 text-xs font-medium text-[#464c56]">{c.summary_zh.title_zh}</div>
                        )}
                        <div className="mt-0.5 text-xs text-[#656b76]">
                          {c.author} · {formatDate(c.decided_date)}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Official Granted & Noted Lists PDF archive */}
                {grantedPdfs.length > 0 && (
                  <section className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs">
                    <h3 className="font-serif-legal text-base font-bold text-[#1c1f24]">
                      官方已受理案件清单 (PDF)
                    </h3>
                    <p className="mt-1 text-xs text-[#656b76]">
                      Granted &amp; Noted Cases List 本地缓存，支持直接预览或下载。
                    </p>
                    <ul className="mt-3.5 space-y-2.5">
                      {grantedPdfs.map((g) => {
                        const href = resolveLocalAsset(g.local_path)
                        return (
                          <li
                            key={g.term}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#ebe6dc] bg-[#faf8f4] px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#1c1f24]">
                                October Term {g.term}
                              </div>
                              <div className="text-[11px] text-[#656b76]">
                                {g.as_of ? `截至 ${g.as_of}` : '官方清单'}
                                {g.size_bytes ? ` · ${formatBytes(g.size_bytes)}` : ''}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickPdf({
                                    title: `Granted & Noted List — October Term ${g.term}`,
                                    localPath: g.local_path,
                                    sourceUrl: g.source_url,
                                    filename: `${g.term.slice(-2)}grantednotedlist.pdf`,
                                    sizeBytes: g.size_bytes,
                                  })
                                }
                                className="rounded border border-[#d6cfc0] bg-white px-2 py-1 text-[11px] font-medium text-[#1c3557] hover:border-[#1c3557]"
                              >
                                预览
                              </button>
                              <a
                                href={href}
                                download
                                aria-label={`下载 OT ${g.term} 清单`}
                                className="rounded p-1 text-[#545963] hover:bg-[#e9e3d7] hover:text-[#1c1f24]"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )}

                {/* Quick search hints */}
                <section className="rounded-xl border border-[#e2dcd0] bg-[#f5f1e8] p-5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1c3557]">
                    <Search className="h-3.5 w-3.5" />
                    <span>快捷主题检索</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {['Fourth Amendment', 'First Amendment', 'Fourteenth Amendment', 'Title IX', 'Per Curiam', 'Kagan', 'Barrett', 'Roberts'].map(
                      (kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => handleGlobalSearchChange(kw)}
                          className="rounded-full border border-[#d9d2c5] bg-white px-2.5 py-1 text-xs text-[#3d424b] transition hover:border-[#1c3557] hover:text-[#1c3557]"
                        >
                          {kw}
                        </button>
                      )
                    )}
                  </div>
                </section>
              </aside>
            </div>
          </div>
        ) : (
          /* Case Directory & Full-Text Search View */
          <div className="space-y-5">
            <CaseFilters
              terms={availableTerms}
              authors={availableAuthors}
              issueAreas={availableIssueAreas}
              selectedTerm={selectedTerm}
              onTermChange={setSelectedTerm}
              selectedStatus={selectedStatus}
              onStatusChange={setSelectedStatus}
              selectedAuthor={selectedAuthor}
              onAuthorChange={setSelectedAuthor}
              selectedIssueArea={selectedIssueArea}
              onIssueAreaChange={setSelectedIssueArea}
              sortBy={sortBy}
              onSortChange={setSortBy}
              onlyPdf={onlyPdf}
              onOnlyPdfChange={setOnlyPdf}
              voteFilter={voteFilter}
              onVoteFilterChange={setVoteFilter}
              hasActiveFilters={hasActiveFilters}
              onReset={resetFilters}
              resultCount={filteredCases.length}
              totalCount={cases.length}
              isSearching={Boolean(searchQuery.trim())}
            />

            {filteredCases.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-white px-6 py-14 text-center">
                <p className="font-serif-legal text-base font-semibold text-[#1c1f24]">未找到匹配的案例</p>
                <p className="mt-1 text-xs text-[#656b76]">
                  可尝试缩短关键词、切换开庭期，或点击下方按钮重置全部筛选条件。
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 rounded-lg bg-[#1c3557] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142742]"
                >
                  重置全部条件
                </button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredCases.map((c) => (
                  <CaseCard
                    key={c.id}
                    caseItem={c}
                    onSelectCase={navigateToCase}
                    onQuickPdf={setQuickPdf}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="mt-14 border-t border-[#e2dcd0] bg-[#f4f0e7] py-6 text-center text-xs text-[#656b76]">
        <div className="mx-auto max-w-7xl px-4">
          SCOTUS Archive · 纯静态个人法学资料库 · 数据源自{' '}
          <span className="font-medium text-[#3d424b]">supremecourt.gov</span> 与{' '}
          <span className="font-medium text-[#3d424b]">api.oyez.org</span> 公开档案（本地归档，仅供个人学术研究）
        </div>
      </footer>

      <PdfQuickModal pdfDoc={quickPdf} onClose={() => setQuickPdf(null)} />
    </div>
  )
}
