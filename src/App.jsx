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
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Landmark,
} from 'lucide-react'
import Header from './components/Header'
import UpdatesTimeline from './components/UpdatesTimeline'
import CaseFilters from './components/CaseFilters'
import CaseCard from './components/CaseCard'
import CaseDetail from './components/CaseDetail'
import PdfQuickModal from './components/PdfQuickModal'
import PdfFullTextSearch from './components/PdfFullTextSearch'
import CitationLookupModal from './components/CitationLookupModal'
import { formatBytes, formatDate, resolveLocalAsset } from './utils/formatters'

const PAGE_SIZE = 24
const DOCKET_QUERY_RE = /^(?:no\.?\s*)?(?:\d{2}[a-z]?\d*-\d+|\d{2}a\d+)$/i

function parseHashRoute() {
  const hash = window.location.hash || ''
  const caseMatch = hash.match(/^#\/case\/([^?]+)(?:\?(.*))?$/)
  if (caseMatch) {
    const params = new URLSearchParams(caseMatch[2] || '')
    const pgRaw = parseInt(params.get('page') || '', 10)
    return {
      view: 'detail',
      caseId: decodeURIComponent(caseMatch[1]),
      pdfPage: Number.isFinite(pgRaw) && pgRaw > 0 ? pgRaw : null,
    }
  }
  if (hash === '#/cases') {
    return { view: 'cases', caseId: null, pdfPage: null }
  }
  return { view: 'home', caseId: null, pdfPage: null }
}

function normalizeJusticeName(name) {
  return (name || '').toLowerCase().replace(/[^a-z]/g, '')
}

function justiceLastKey(name) {
  if (!name) return ''
  const trimmed = name.trim()
  if (trimmed === 'Per Curiam' || trimmed === 'Decree') return trimmed.toLowerCase()
  const parts = trimmed.replace(/,?\s*(?:Jr\.?|Sr\.?|III|II)$/i, '').split(/\s+/)
  return (parts[parts.length - 1] || '').toLowerCase().replace(/[^a-z]/g, '')
}

function caseMatchesJustice(caseItem, selectedJustice, role) {
  if (selectedJustice === 'all') return true
  const targetLast = justiceLastKey(selectedJustice)
  const isAuthor = justiceLastKey(caseItem.author) === targetLast

  if (selectedJustice === 'Per Curiam' || selectedJustice === 'Decree') {
    return isAuthor
  }
  if (role === 'majority') {
    return isAuthor
  }

  const votes = caseItem.decision?.votes || []
  const matchingVote = votes.find((v) => {
    const vLast = (v.last_name || '').toLowerCase().replace(/[^a-z]/g, '') || justiceLastKey(v.name)
    return vLast && vLast === targetLast
  })
  const opType = (matchingVote?.opinion_type || '').toLowerCase()
  const wroteMajority = isAuthor || opType === 'majority'
  const wroteConcurrence = opType.includes('concur')
  const wroteDissent = opType.includes('dissent')

  if (role === 'concurrence') return wroteConcurrence
  if (role === 'dissent') return wroteDissent
  // 'all_written': authored majority, concurring, partial, or dissenting opinion
  return wroteMajority || wroteConcurrence || wroteDissent
}

export default function App() {
  const [casesData, setCasesData] = useState({ meta: {}, cases: [] })
  const [updatesData, setUpdatesData] = useState({ meta: {}, updates: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [route, setRoute] = useState(() => parseHashRoute())
  const [lastListView, setLastListView] = useState('cases')

  // Case Directory mode: 'metadata' | 'pdf_fulltext'
  const [directoryMode, setDirectoryMode] = useState('metadata')

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTerm, setSelectedTerm] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [selectedAuthor, setSelectedAuthor] = useState('all')
  const [justiceRole, setJusticeRole] = useState('all_written')
  const [selectedIssueArea, setSelectedIssueArea] = useState('all')
  const [sortBy, setSortBy] = useState('date_desc')
  const [onlyPdf, setOnlyPdf] = useState(false)
  const [voteFilter, setVoteFilter] = useState('all') // 'all' | 'unanimous' | 'split'
  const [currentPage, setCurrentPage] = useState(1)

  // Quick PDF preview modal & cross-case citation lookup modal state
  const [quickPdf, setQuickPdf] = useState(null)
  const [citationLookup, setCitationLookup] = useState(null)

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

  // Reset pagination whenever filters/search/sort change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, selectedTerm, selectedStatus, selectedAuthor, justiceRole, selectedIssueArea, onlyPdf, voteFilter, sortBy])

  const cases = casesData.cases || []
  const updates = updatesData.updates || []
  const meta = casesData.meta || {}

  const navigateToTab = (tab) => {
    window.location.hash = tab === 'cases' ? '#/cases' : '#/'
    setRoute({ view: tab, caseId: null, pdfPage: null })
  }

  const navigateToCase = (caseId, pdfPage = null) => {
    if (route.view === 'home' || route.view === 'cases') {
      setLastListView(route.view)
    }
    const pageSuffix = pdfPage ? `?page=${pdfPage}` : ''
    window.location.hash = `#/case/${encodeURIComponent(caseId)}${pageSuffix}`
    setRoute({ view: 'detail', caseId, pdfPage })
  }

  const handleGlobalSearchChange = (value) => {
    setSearchQuery(value)
    if (value.trim()) {
      setDirectoryMode('metadata')
      if (route.view !== 'cases') {
        window.location.hash = '#/cases'
        setRoute({ view: 'cases', caseId: null, pdfPage: null })
      }
      setSortBy('relevance')
    } else if (sortBy === 'relevance') {
      setSortBy('date_desc')
    }
  }

  // Tight Fuse.js index used strictly as low-priority typo fallback on short identifying fields ONLY
  const tightFuse = useMemo(() => {
    return new Fuse(cases, {
      includeScore: true,
      threshold: 0.16,
      distance: 80,
      minMatchCharLength: 3,
      keys: [
        { name: 'name', weight: 3.0 },
        { name: 'summary_zh.title_zh', weight: 2.8 },
        { name: 'docket_number', weight: 2.5 },
        { name: 'author', weight: 2.0 },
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
    return [...new Set(cases.filter((c) => !c.is_landmark).map((c) => c.term).filter(Boolean))].sort((a, b) =>
      b.localeCompare(a)
    )
  }, [cases])

  const landmarkCases = useMemo(() => {
    return cases
      .filter((c) => c.is_landmark)
      .sort((a, b) => (b.decided_date || b.term || '').localeCompare(a.decided_date || a.term || ''))
  }, [cases])

  const rollingCases = useMemo(() => cases.filter((c) => !c.is_landmark), [cases])

  // Collect all Justices appearing as majority author OR separate opinion author (deduplicated by last name)
  const availableAuthors = useMemo(() => {
    const byKey = new Map()
    const addName = (name) => {
      if (!name) return
      const key = justiceLastKey(name)
      if (!key) return
      const existing = byKey.get(key)
      // Prefer canonical full name without middle initial clutter if shorter, or first seen from author field
      if (!existing || (name.length > existing.length && !name.includes('.'))) {
        byKey.set(key, name)
      }
    }
    for (const c of cases) {
      if (c.author) addName(c.author)
    }
    for (const c of cases) {
      for (const v of c.decision?.votes || []) {
        if (v.name && v.opinion_type && v.opinion_type !== 'none') {
          addName(v.name)
        }
      }
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b))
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

  // Tiered Precision Search:
  // Exact Docket (1000) > Case Name Exact Substring (800) > Chinese Title/Summary/Author/Holding Substring (600)
  // > English Facts/Question/Conclusion Substring (400) > Tight Fuse Fuzzy Fallback (<200)
  const filteredCases = useMemo(() => {
    const rawQ = searchQuery.trim()
    let scoredList = []

    if (!rawQ) {
      scoredList = cases.map((c) => ({ item: c, rank: 0 }))
    } else {
      const qLower = rawQ.toLowerCase()
      const cleanDocketQ = qLower.replace(/^no\.?\s*/i, '').trim()
      const isPureDocket = DOCKET_QUERY_RE.test(rawQ)

      const scoreMap = new Map()
      const addScore = (c, score) => {
        const prev = scoreMap.get(c.id)
        if (!prev || score > prev.rank) {
          scoreMap.set(c.id, { item: c, rank: score })
        }
      }

      for (const c of cases) {
        const dockets = [c.docket_number, ...(c.additional_docket_numbers || [])]
          .filter(Boolean)
          .map((d) => d.toLowerCase())

        // Tier 1: Exact docket or citation match
        if (dockets.some((d) => d === cleanDocketQ) || (c.citation || '').toLowerCase() === qLower) {
          addScore(c, 1000)
          continue
        }
        if (dockets.some((d) => d.startsWith(cleanDocketQ) || d.includes(cleanDocketQ))) {
          addScore(c, 920)
          continue
        }
        if (isPureDocket) {
          // Pure docket queries must never match random text fragments
          continue
        }

        // Tier 2: Case Name exact substring
        const nameLow = (c.name || '').toLowerCase()
        if (nameLow.includes(qLower)) {
          const wordBoundaryBoost = new RegExp(`\\b${qLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(c.name || '')
            ? 40
            : 0
          addScore(c, 800 + wordBoundaryBoost)
          continue
        }

        // Tier 3: Chinese title / summary / author / holding / citation / issue_areas exact substring
        const zh = c.summary_zh || {}
        const sepText = (zh.separate_opinions_zh || [])
          .map((s) => (typeof s === 'string' ? s : `${s.justice || ''} ${s.summary || ''}`))
          .join(' ')
        const tier3Text = [
          zh.title_zh,
          c.author,
          c.citation,
          c.holding_summary,
          zh.issue_zh,
          zh.facts_zh,
          (zh.majority_points_zh || []).join(' '),
          sepText,
          zh.significance_zh,
          (c.issue_areas || []).join(' '),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()

        if (tier3Text.includes(qLower)) {
          const titleZhBoost = (zh.title_zh || '').toLowerCase().includes(qLower) ? 90 : 0
          addScore(c, 600 + titleZhBoost)
          continue
        }

        // Tier 4: English Question / Facts / Conclusion / Lower Court exact substring
        const tier4Text = [c.question, c.facts, c.conclusion, c.description, c.lower_court]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (tier4Text.includes(qLower)) {
          addScore(c, 400)
        }
      }

      // Tier 5: Tight fuzzy typo fallback ONLY for non-docket queries >= 4 chars
      if (!isPureDocket && rawQ.length >= 4) {
        for (const res of tightFuse.search(rawQ)) {
          if (!scoreMap.has(res.item.id)) {
            const fuzzyScore = Math.round((1 - (res.score ?? 0.5)) * 200)
            addScore(res.item, fuzzyScore)
          }
        }
      }

      scoredList = [...scoreMap.values()]
    }

    // Apply facet filters
    let list = scoredList.filter(({ item: c }) => {
      if (selectedTerm !== 'all' && c.term !== selectedTerm) return false
      if (selectedStatus !== 'all' && c.status !== selectedStatus) return false
      if (!caseMatchesJustice(c, selectedAuthor, justiceRole)) return false
      if (selectedIssueArea !== 'all' && !(c.issue_areas || []).includes(selectedIssueArea)) return false
      if (onlyPdf && !(c.pdf?.downloaded && c.pdf?.local_path)) return false
      if (voteFilter === 'unanimous') {
        const d = c.decision
        if (!d || d.minority_vote !== 0 || (d.majority_vote ?? 0) < 8) return false
      } else if (voteFilter === 'split') {
        const ratio = c.decision?.vote_ratio
        if (ratio !== '6-3' && ratio !== '5-4' && ratio !== '5-3' && ratio !== '4-4') return false
      }
      return true
    })

    const effectiveSort = rawQ && sortBy === 'relevance' ? 'relevance' : sortBy
    if (effectiveSort === 'relevance') {
      list.sort((a, b) => {
        if (b.rank !== a.rank) return b.rank - a.rank
        const da = a.item.decided_date || a.item.argued_date || a.item.granted_date || ''
        const db = b.item.decided_date || b.item.argued_date || b.item.granted_date || ''
        return db.localeCompare(da)
      })
    } else if (effectiveSort === 'date_desc') {
      list.sort((a, b) => {
        const da = a.item.decided_date || a.item.argued_date || a.item.granted_date || ''
        const db = b.item.decided_date || b.item.argued_date || b.item.granted_date || ''
        return db.localeCompare(da) || (b.item.term || '').localeCompare(a.item.term || '')
      })
    } else if (effectiveSort === 'date_asc') {
      list.sort((a, b) => {
        const da = a.item.decided_date || a.item.argued_date || a.item.granted_date || ''
        const db = b.item.decided_date || b.item.argued_date || b.item.granted_date || ''
        return da.localeCompare(db)
      })
    } else if (effectiveSort === 'docket') {
      list.sort((a, b) =>
        (a.item.docket_number || '').localeCompare(b.item.docket_number || '', undefined, { numeric: true })
      )
    }

    return list.map((x) => x.item)
  }, [
    cases,
    tightFuse,
    searchQuery,
    selectedTerm,
    selectedStatus,
    selectedAuthor,
    justiceRole,
    selectedIssueArea,
    onlyPdf,
    voteFilter,
    sortBy,
  ])

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedCases = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredCases.slice(start, start + PAGE_SIZE)
  }, [filteredCases, safePage])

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
    setJusticeRole('all_written')
    setSelectedIssueArea('all')
    setOnlyPdf(false)
    setVoteFilter('all')
    setSortBy('date_desc')
    setCurrentPage(1)
  }

  const rollingDecidedCount = rollingCases.filter((c) => c.status === 'decided').length
  const decidedCount = meta.decided_count ?? cases.filter((c) => c.status === 'decided').length
  const pendingCount = meta.pending_count ?? cases.filter((c) => c.status === 'pending').length
  const dismissedCount = meta.dismissed_count ?? cases.filter((c) => c.status === 'dismissed').length

  const featuredMeritsCases = useMemo(() => {
    return rollingCases
      .filter((c) => c.status === 'decided' && (c.decision?.vote_ratio || c.facts))
      .slice(0, 5)
  }, [rollingCases])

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
          <CaseDetail
            caseItem={selectedCase}
            initialPdfPage={route.pdfPage}
            onBack={() => navigateToTab(lastListView)}
            onLookupCitation={setCitationLookup}
          />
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
                  近三季 {rollingCases.length} 案{landmarkCases.length > 0 ? ` + 经典先例 ${landmarkCases.length} 案` : ''}
                  {dismissedCount > 0 ? `（含 ${dismissedCount} 案撤案）` : ''}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  setDirectoryMode('metadata')
                  setSelectedStatus('decided')
                  navigateToTab('cases')
                }}
                className="group rounded-xl border border-[#e2dcd0] bg-white p-4 text-left shadow-2xs transition hover:border-[#8c1d24]"
              >
                <div className="flex items-center justify-between text-xs text-[#656b76]">
                  <span>已宣判判决书（含经典先例）</span>
                  <FileText className="h-4 w-4 text-[#8c1d24]" />
                </div>
                <div className="mt-2 font-serif-legal text-2xl font-bold text-[#1c1f24]">{decidedCount}</div>
                <div className="mt-1 text-xs text-[#2c5e3b]">
                  近三季 {rollingDecidedCount} + 先例 {landmarkCases.length} · 均已本地缓存 PDF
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
                  onSelectCase={(id) => navigateToCase(id)}
                  onQuickPdf={setQuickPdf}
                />
              </div>

              {/* Right scholarly sidebar */}
              <aside className="space-y-6 lg:col-span-4">
                {/* Landmark Precedents Shelf Shortcut */}
                {landmarkCases.length > 0 && (
                  <section className="rounded-xl border border-[#e4d3a7] bg-gradient-to-br from-[#fffdf7] to-[#faf4e4] p-5 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-[#eadcb8] pb-3">
                      <div className="flex items-center gap-1.5">
                        <Landmark className="h-4 w-4 text-[#b48a3e]" />
                        <h3 className="font-serif-legal text-base font-bold text-[#1c1f24]">
                          经典先例库 ({landmarkCases.length})
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDirectoryMode('landmarks')
                          navigateToTab('cases')
                        }}
                        className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#8c1d24] hover:underline"
                      >
                        <span>进入先例区</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#5c4a24]">
                      收录与当下开庭期高频对照的宪法与行政法基石先例，均含本地官方 PDF 与先例反向引证。
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {landmarkCases.map((lm) => (
                        <button
                          key={lm.id}
                          type="button"
                          onClick={() => navigateToCase(lm.id)}
                          className="rounded-md border border-[#dfcfab] bg-white px-2 py-1 text-left text-[11.5px] font-medium text-[#1c1f24] transition hover:border-[#8c1d24] hover:text-[#8c1d24]"
                        >
                          {lm.summary_zh?.title_zh || lm.name}
                          <span className="ml-1 font-mono-legal text-[10px] text-[#7d5a16]">({lm.citation})</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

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
            {/* Mode switcher: Case Metadata Search vs Landmark Precedents vs Lazy PDF Full-Text Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#e2dcd0] bg-[#f3efe6] p-1">
                <button
                  type="button"
                  onClick={() => setDirectoryMode('metadata')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    directoryMode === 'metadata'
                      ? 'bg-white text-[#1c3557] shadow-2xs'
                      : 'text-[#5a606b] hover:text-[#1c1f24]'
                  }`}
                >
                  <BookOpen className="h-4 w-4" />
                  <span>案例检索库 ({cases.length} 案)</span>
                </button>
                {landmarkCases.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDirectoryMode('landmarks')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                      directoryMode === 'landmarks'
                        ? 'bg-white text-[#7d5a16] shadow-2xs'
                        : 'text-[#5a606b] hover:text-[#1c1f24]'
                    }`}
                  >
                    <Landmark className="h-4 w-4" />
                    <span>经典先例库 ({landmarkCases.length} 案)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDirectoryMode('pdf_fulltext')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    directoryMode === 'pdf_fulltext'
                      ? 'bg-white text-[#8c1d24] shadow-2xs'
                      : 'text-[#5a606b] hover:text-[#1c1f24]'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  <span>判决书全文检索 ({meta.pdf_indexed_count ?? meta.pdf_cached_count ?? 152} 份 PDF)</span>
                </button>
              </div>
            </div>

            {directoryMode === 'pdf_fulltext' ? (
              <PdfFullTextSearch onOpenCasePage={(id, pg) => navigateToCase(id, pg)} />
            ) : directoryMode === 'landmarks' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#e4d3a7] bg-gradient-to-br from-[#fffdf7] to-[#faf4e4] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Landmark className="h-5 w-5 text-[#b48a3e]" />
                      <h2 className="font-serif-legal text-lg font-bold text-[#1c1f24]">
                        历史经典先例库 (Landmark Cases · {landmarkCases.length} 案)
                      </h2>
                    </div>
                    <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono-legal text-[11px] text-[#705014] ring-1 ring-[#e4d3a7]">
                      python scripts/import_landmark.py
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#5c4a24]">
                    收录美国宪法与行政法核心里程碑判例（均已本地缓存官方 U.S. Reports / Slip Opinion PDF、中文精要与协同/异议交锋，并全面接入跨案先例反查与 PDF 全文检索）。
                    如需收录更多历史先例，只需在 <code className="rounded bg-white px-1 py-0.5 font-mono-legal">data/landmark_list.json</code> 中新增案号或卷期，或直接运行{' '}
                    <code className="rounded bg-white px-1 py-0.5 font-mono-legal">python scripts/import_landmark.py --citation &quot;347 U.S. 483&quot;</code> 即可自动归档。
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {landmarkCases.map((c) => (
                    <CaseCard
                      key={c.id}
                      caseItem={c}
                      onSelectCase={(id) => navigateToCase(id)}
                      onQuickPdf={setQuickPdf}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <>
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
                  justiceRole={justiceRole}
                  onJusticeRoleChange={setJusticeRole}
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
                  <>
                    <div className="grid gap-4 md:grid-cols-2">
                      {paginatedCases.map((c) => (
                        <CaseCard
                          key={c.id}
                          caseItem={c}
                          onSelectCase={(id) => navigateToCase(id)}
                          onQuickPdf={setQuickPdf}
                        />
                      ))}
                    </div>

                    {/* Pagination bar */}
                    {totalPages > 1 && (
                      <nav
                        aria-label="案例分页导航"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2dcd0] bg-white px-4 py-3 text-xs text-[#545963] shadow-2xs"
                      >
                        <span className="font-mono-legal">
                          第 {safePage} / {totalPages} 页 · 每页 {PAGE_SIZE} 案（共 {filteredCases.length} 案）
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => {
                              setCurrentPage((p) => Math.max(1, p - 1))
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d9d2c5] bg-[#faf8f4] px-2.5 py-1 font-medium text-[#1c1f24] transition hover:border-[#1c3557] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>上一页</span>
                          </button>

                          {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pg) => (
                            <button
                              key={pg}
                              type="button"
                              onClick={() => {
                                setCurrentPage(pg)
                                window.scrollTo({ top: 0, behavior: 'smooth' })
                              }}
                              className={`min-w-[30px] rounded-md border px-2 py-1 font-mono-legal font-semibold transition ${
                                pg === safePage
                                  ? 'border-[#1c3557] bg-[#1c3557] text-white'
                                  : 'border-[#ded8cc] bg-white text-[#464c56] hover:border-[#1c3557]'
                              }`}
                            >
                              {pg}
                            </button>
                          ))}

                          <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => {
                              setCurrentPage((p) => Math.min(totalPages, p + 1))
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d9d2c5] bg-[#faf8f4] px-2.5 py-1 font-medium text-[#1c1f24] transition hover:border-[#1c3557] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <span>下一页</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </nav>
                    )}
                  </>
                )}
              </>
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
      <CitationLookupModal
        lookupTarget={citationLookup}
        currentCaseId={selectedCase?.id || null}
        onClose={() => setCitationLookup(null)}
        onOpenCasePage={(id, pg) => navigateToCase(id, pg)}
      />
    </div>
  )
}
