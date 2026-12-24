import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  FileText,
  Gavel,
  Landmark,
  Sparkles,
  BookOpen,
  Scale,
  Tag,
  Copy,
  Check,
  Mic,
  MessageSquareQuote,
  FolderOpen,
  Link2,
  CheckCircle2,
  Circle,
  BookMarked,
} from 'lucide-react'
import VoteBreakdown, { hasPartialDecision } from './VoteBreakdown'
import PdfViewer from './PdfViewer'
import { formatDate, getStatusMeta, splitParagraphs } from '../utils/formatters'
import { formatAuthorLabel } from '../utils/justices'
import { formatBluebookCitation, formatChineseLegalCitation } from '../utils/citations'

function ReadingSection({ titleZh, titleEn, text, accent = 'navy' }) {
  const paragraphs = splitParagraphs(text)
  if (paragraphs.length === 0) return null

  return (
    <section className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs sm:p-6">
      <div className="mb-3.5 flex items-baseline gap-2.5 border-b border-[#efeae0] pb-2.5">
        <span
          className={`h-4 w-1 rounded-full ${
            accent === 'crimson' ? 'bg-[#8c1d24]' : accent === 'gold' ? 'bg-[#b48a3e]' : 'bg-[#1c3557]'
          }`}
        />
        <h3 className="font-serif-legal text-lg font-bold text-[#1c1f24]">{titleZh}</h3>
        <span className="text-xs font-medium tracking-wide text-[#7a7f89] uppercase">{titleEn}</span>
      </div>
      <div className="space-y-3.5 text-[15px] leading-[1.82] text-[#2a2f38]">
        {paragraphs.map((p, idx) => (
          <p key={idx}>{p}</p>
        ))}
      </div>
    </section>
  )
}

function getSeparateBadgeClass(typeStr) {
  const t = (typeStr || '').toLowerCase()
  if (t.includes('部分') || (t.includes('协同') && t.includes('异议'))) {
    return 'bg-amber-100 text-amber-900 border-amber-300'
  }
  if (t.includes('异议') || t.includes('dissent')) {
    return 'bg-[#8c1d24]/10 text-[#8c1d24] border-[#8c1d24]/25'
  }
  return 'bg-[#2b6b7a]/12 text-[#1f525e] border-[#2b6b7a]/25'
}

function normalizeSelfCitation(raw) {
  const m = (raw || '').match(/\b(\d{1,3})\s+U\.\s*S\.\s+(\d{1,4})\b/)
  return m ? `${parseInt(m[1], 10)} U.S. ${parseInt(m[2], 10)}` : null
}

function ProceduralProgressBar({ caseItem }) {
  const isDecided = caseItem.status === 'decided'
  const isDismissed = caseItem.status === 'dismissed'
  const hasArgued = Boolean(caseItem.argued_date || caseItem.oral_arguments?.transcript_url)
  const hasGranted = Boolean(caseItem.granted_date || isDecided || hasArgued)

  const steps = [
    {
      label: '调卷受理',
      en: 'Cert. Granted',
      date: caseItem.granted_date ? formatDate(caseItem.granted_date) : isDecided ? '已完成' : '待确认',
      done: hasGranted,
      active: !hasArgued && !isDecided && !isDismissed && hasGranted,
    },
    {
      label: '诉状与法庭之友',
      en: 'Merits & Amicus',
      date: hasArgued || isDecided ? '已完成交换' : '诉状审阅阶段',
      done: hasArgued || isDecided,
      active: !hasArgued && !isDecided && !isDismissed,
    },
    {
      label: '口头辩论',
      en: 'Oral Argument',
      date: caseItem.argued_date ? formatDate(caseItem.argued_date) : isDecided ? '已审结' : '待排期',
      done: hasArgued || isDecided,
      active: hasArgued && !isDecided && !isDismissed,
    },
    {
      label: isDismissed ? '已驳回 / 撤案' : '宣判发布',
      en: isDismissed ? 'Dismissed' : 'Opinion Issued',
      date: caseItem.decided_date ? formatDate(caseItem.decided_date) : isDismissed ? '已终结' : '待宣判',
      done: isDecided || isDismissed,
      active: false,
    },
  ]

  const docketUrl = caseItem.sources?.scotus_docket_url

  return (
    <div className="mt-4 rounded-xl border border-[#e6e1d6] bg-[#faf8f4] px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <span className="text-xs font-semibold text-[#1c3557]">
          审理程序节点进度 (Procedural Posture)
        </span>
        {docketUrl && (
          <a
            href={docketUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1c3557]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#1c3557] transition hover:bg-[#1c3557] hover:text-white"
            title="直达美国联邦最高法院官网公开卷宗页（含双方 Merits 诉状、总检察长意见及全部 Amicus 法庭之友意见书）"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#8c1d24]" />
            <span>最高法院官方公开卷宗 (Docket &amp; Amicus Briefs)</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <ol className="grid gap-2 sm:grid-cols-4">
        {steps.map((st, idx) => (
          <li
            key={idx}
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
              st.done
                ? 'border-[#2c5e3b]/25 bg-white text-[#1c1f24]'
                : st.active
                  ? 'border-[#b48a3e]/50 bg-[#fdf8ed] text-[#6c4b14]'
                  : 'border-[#e6e1d6] bg-white/60 text-[#7a7f89]'
            }`}
          >
            {st.done ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2c5e3b]" />
            ) : (
              <Circle
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${st.active ? 'text-[#b48a3e]' : 'text-[#c4bdb0]'}`}
              />
            )}
            <div className="min-w-0">
              <div className="font-semibold leading-tight">{st.label}</div>
              <div className="mt-0.5 font-mono-legal text-[10.5px] opacity-80">{st.date}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default function CaseDetail({ caseItem, initialPdfPage = null, onBack, onLookupCitation }) {
  const [langMode, setLangMode] = useState('bilingual') // 'bilingual' | 'zh' | 'en'
  const [copiedType, setCopiedType] = useState(null) // 'bluebook' | 'zh' | null

  useEffect(() => {
    if (initialPdfPage && caseItem?.pdf?.downloaded) {
      const timer = setTimeout(() => {
        document.getElementById('pdf-reader')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
      return () => clearTimeout(timer)
    }
  }, [caseItem?.id, initialPdfPage])

  if (!caseItem) {
    return (
      <div className="mx-auto max-w-4xl py-16 text-center">
        <p className="text-sm text-[#656b76]">未找到该案件记录。</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1c3557] px-4 py-2 text-sm font-medium text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          返回资料库
        </button>
      </div>
    )
  }

  const statusMeta = getStatusMeta(caseItem.status)
  const hasZh = Boolean(caseItem.summary_zh)
  const hasPdf = Boolean(caseItem.pdf?.downloaded && caseItem.pdf?.local_path)
  const showEnSections = !hasZh || langMode !== 'zh'
  const isPartial = hasPartialDecision(caseItem.decision)
  const separateOpinions = caseItem.summary_zh?.separate_opinions_zh || []

  const bluebookCit = formatBluebookCitation(caseItem)
  const zhCit = formatChineseLegalCitation(caseItem)

  const handleCopyCitation = async (type, text) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedType(type)
      setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000)
    } catch {
      // Fallback ignored cleanly
    }
  }

  const scrollToPdf = () => {
    document.getElementById('pdf-reader')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const oralArgs = caseItem.oral_arguments || null
  const hasOralArgs = Boolean(
    oralArgs && (oralArgs.transcript_url || oralArgs.audio_url || (oralArgs.oyez_audio && oralArgs.oyez_audio.length > 0))
  )
  const selfUsCite = normalizeSelfCitation(caseItem.citation)
  const citedPrecedents = caseItem.citations?.precedents || []
  const citedAuthorities = caseItem.citations?.authorities || []
  const hasCitationsPanel = citedPrecedents.length > 0 || citedAuthorities.length > 0

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Top breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#ded8cc] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1c3557] shadow-2xs transition hover:border-[#1c3557]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回案例列表</span>
        </button>

        {hasPdf && (
          <button
            type="button"
            onClick={scrollToPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8c1d24] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#70161c]"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>直达本地判决书 PDF</span>
          </button>
        )}
      </div>

      {/* Editorial Case Header */}
      <header className="rounded-2xl border border-[#ded8cc] bg-white p-6 shadow-2xs sm:p-8">
        {caseItem.is_landmark && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4d3a7] bg-[#fdf8eb] px-3.5 py-2 text-xs text-[#6d4e15]">
            <span className="font-semibold">
              ★ 历史经典先例库 (Landmark Precedent)
              {caseItem.landmark_note ? ` · ${caseItem.landmark_note}` : ''}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-[#1c3557] px-2.5 py-0.5 font-mono-legal font-semibold text-[#f7f1e3]">
            October Term {caseItem.term}
          </span>
          <span className="rounded border border-[#ded8cc] bg-[#faf8f4] px-2.5 py-0.5 font-mono-legal font-medium text-[#2c313a]">
            Docket No. {caseItem.docket_number}
          </span>
          {caseItem.citation && (
            <span className="rounded border border-[#b48a3e]/30 bg-[#b48a3e]/10 px-2.5 py-0.5 font-mono-legal font-semibold text-[#7d5a16]">
              {caseItem.citation}
            </span>
          )}
          <span className={`rounded-full border px-2.5 py-0.5 font-medium ${statusMeta.badgeClass}`}>
            {statusMeta.label} · {statusMeta.en}
          </span>
          {caseItem.decision?.vote_ratio && (
            <span className="rounded-full bg-[#8c1d24]/10 px-2.5 py-0.5 font-mono-legal font-bold text-[#8c1d24]">
              Vote {caseItem.decision.vote_ratio}
              {isPartial ? ' · 含部分异议' : ''}
            </span>
          )}
          {(caseItem.issue_areas || []).map((area) => (
            <span
              key={area}
              className="rounded-full border border-[#1c3557]/20 bg-[#1c3557]/5 px-2.5 py-0.5 text-[11px] font-medium text-[#1c3557]"
            >
              {area}
            </span>
          ))}
        </div>

        <h1 className="mt-4 font-serif-legal text-2xl leading-tight font-bold text-[#14171c] sm:text-3xl">
          {caseItem.name}
        </h1>

        {caseItem.summary_zh?.title_zh && (
          <p className="mt-2 text-lg font-medium text-[#464c56]">{caseItem.summary_zh.title_zh}</p>
        )}

        {/* One-Click Formal Citation Copy Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[#ebe6dc] bg-[#faf8f4] px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-[#545963]">规范引注一键复制：</span>
          <button
            type="button"
            onClick={() => handleCopyCitation('bluebook', bluebookCit)}
            title={bluebookCit}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#d9d2c5] bg-white px-2.5 py-1 font-medium text-[#1c3557] transition hover:border-[#1c3557]"
          >
            {copiedType === 'bluebook' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#2c5e3b]" />
                <span className="text-[#2c5e3b]">已复制 Bluebook 引注</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Bluebook 英文引注</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleCopyCitation('zh', zhCit)}
            title={zhCit}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#d9d2c5] bg-white px-2.5 py-1 font-medium text-[#8c1d24] transition hover:border-[#8c1d24]"
          >
            {copiedType === 'zh' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#2c5e3b]" />
                <span className="text-[#2c5e3b]">已复制中文法学引注</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>《法学引注手册》中文引注</span>
              </>
            )}
          </button>

          {selfUsCite && onLookupCitation && (
            <button
              type="button"
              onClick={() =>
                onLookupCitation({
                  mode: 'precedent',
                  key: selfUsCite,
                  label: caseItem.name,
                  sublabel: selfUsCite,
                })
              }
              className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-[#b48a3e]/40 bg-[#fdf8ed] px-2.5 py-1 font-semibold text-[#705014] transition hover:border-[#b48a3e] hover:bg-[#f7eccf]"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>反向引证：本库援引本案的判例</span>
            </button>
          )}
        </div>

        {/* Structured metadata grid */}
        <dl className="mt-5 grid gap-3 border-t border-[#efeae0] pt-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-[#faf8f4] p-3">
            <dt className="flex items-center gap-1.5 text-xs text-[#656b76]">
              <Gavel className="h-3.5 w-3.5 text-[#8c1d24]" />
              <span>主笔大法官 / Opinion Author</span>
            </dt>
            <dd className="mt-1 font-semibold text-[#1c1f24]">{formatAuthorLabel(caseItem.author)}</dd>
          </div>

          <div className="rounded-lg bg-[#faf8f4] p-3">
            <dt className="flex items-center gap-1.5 text-xs text-[#656b76]">
              <Calendar className="h-3.5 w-3.5 text-[#1c3557]" />
              <span>受理 / 辩论 / 宣判节点</span>
            </dt>
            <dd className="mt-1 space-y-0.5 font-mono-legal text-xs text-[#1c1f24]">
              <div>受理 Granted: {formatDate(caseItem.granted_date)}</div>
              <div>辩论 Argued: {formatDate(caseItem.argued_date)}</div>
              <div>宣判 Decided: {formatDate(caseItem.decided_date)}</div>
            </dd>
          </div>

          <div className="rounded-lg bg-[#faf8f4] p-3">
            <dt className="flex items-center gap-1.5 text-xs text-[#656b76]">
              <Landmark className="h-3.5 w-3.5 text-[#7d5a16]" />
              <span>原审法院 / Lower Court</span>
            </dt>
            <dd className="mt-1 text-xs leading-relaxed font-medium text-[#1c1f24]">
              {caseItem.lower_court || '未标注 / 紧急申请程序'}
            </dd>
          </div>

          <div className="rounded-lg bg-[#faf8f4] p-3">
            <dt className="flex items-center gap-1.5 text-xs text-[#656b76]">
              <Tag className="h-3.5 w-3.5 text-[#2c5e3b]" />
              <span>程序属性 / Case Classification</span>
            </dt>
            <dd className="mt-1 text-xs leading-relaxed font-medium text-[#1c1f24]">
              {caseItem.case_code_labels ? (
                <>
                  <span className="font-mono-legal text-[#8c1d24]">{caseItem.case_code}</span> ·{' '}
                  {caseItem.case_code_labels.jurisdiction} / {caseItem.case_code_labels.nature}
                </>
              ) : caseItem.release_number ? (
                `Slip Opinion R-${caseItem.release_number}`
              ) : (
                'Supreme Court Merits / Orders'
              )}
            </dd>
          </div>
        </dl>

        {/* Procedural Progress Stepper + Official SCOTUS Public Docket (Merits & Amicus Briefs) */}
        {!caseItem.is_landmark && <ProceduralProgressBar caseItem={caseItem} />}

        {/* Oral Argument Transcript & Audio direct access (especially valuable for Pending cases) */}
        {hasOralArgs && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1c3557]/20 bg-[#1c3557]/[0.04] px-4 py-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#1c3557]">
              <Mic className="h-4 w-4 text-[#8c1d24]" />
              <span>
                口头辩论实录 (Oral Argument
                {caseItem.argued_date ? ` · ${formatDate(caseItem.argued_date)}` : ''})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {oralArgs.transcript_url && (
                <a
                  href={oralArgs.transcript_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#1c3557]/30 bg-white px-2.5 py-1 font-medium text-[#1c3557] transition hover:bg-[#1c3557] hover:text-white"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>官方庭审文字实录 (Transcript PDF)</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {oralArgs.audio_url && (
                <a
                  href={oralArgs.audio_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#d6cfc0] bg-white px-2.5 py-1 font-medium text-[#1c1f24] transition hover:border-[#1c3557] hover:text-[#1c3557]"
                >
                  <Mic className="h-3.5 w-3.5 text-[#8c1d24]" />
                  <span>官网庭审录音 (SCOTUS Audio)</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {oralArgs.oyez_audio?.length > 0 && (
                <a
                  href={oralArgs.oyez_audio[0].oyez_url || caseItem.sources?.oyez_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#d6cfc0] bg-white px-2.5 py-1 font-medium text-[#1c1f24] transition hover:border-[#1c3557] hover:text-[#1c3557]"
                >
                  <span>Oyez 同步字幕录音</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Official 1-sentence Holding Summary callout */}
        {caseItem.holding_summary && (
          <div className="mt-5 rounded-xl border-l-4 border-[#8c1d24] bg-[#faf7f0] px-4 py-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#8c1d24] uppercase">
              <Scale className="h-3.5 w-3.5" />
              <span>最高法院官网判决要旨 · Official Holding Summary</span>
            </div>
            <p className="mt-1.5 font-serif-legal text-[15px] leading-relaxed text-[#1f242c]">
              {caseItem.holding_summary}
            </p>
          </div>
        )}
      </header>

      {/* Bilingual Chinese AI Summary Panel */}
      {hasZh ? (
        <section className="rounded-2xl border border-[#d6c7a1] bg-gradient-to-br from-[#fffdf7] to-[#faf5e6] p-6 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e9dec2] pb-3.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#8c1d24]" />
              <h2 className="font-serif-legal text-lg font-bold text-[#1c1f24]">中文法学精要与中英对照</h2>
              {caseItem.summary_zh.model && (
                <span className="rounded bg-white/80 px-2 py-0.5 font-mono-legal text-[11px] text-[#6b7280] ring-1 ring-[#e2d8bd]">
                  {caseItem.summary_zh.model}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[#dfd3b5] bg-white/90 p-0.5 text-xs">
              {[
                { id: 'bilingual', label: '中英对照' },
                { id: 'zh', label: '仅看中文' },
                { id: 'en', label: '仅看英文' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLangMode(m.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    langMode === m.id ? 'bg-[#1c3557] text-white' : 'text-[#545963] hover:text-[#1c1f24]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {langMode !== 'en' && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {caseItem.summary_zh.facts_zh && (
                <div className="rounded-xl bg-white/85 p-4 ring-1 ring-[#ebe3ce]">
                  <h3 className="text-xs font-bold tracking-wide text-[#1c3557] uppercase">中文案情概览</h3>
                  <p className="mt-2 text-sm leading-[1.8] text-[#262b33]">{caseItem.summary_zh.facts_zh}</p>
                </div>
              )}
              {caseItem.summary_zh.issue_zh && (
                <div className="rounded-xl bg-white/85 p-4 ring-1 ring-[#ebe3ce]">
                  <h3 className="text-xs font-bold tracking-wide text-[#8c1d24] uppercase">核心宪法 / 法律争议</h3>
                  <p className="mt-2 text-sm leading-[1.8] text-[#262b33]">{caseItem.summary_zh.issue_zh}</p>
                </div>
              )}
              {caseItem.summary_zh.majority_points_zh?.length > 0 && (
                <div className="rounded-xl bg-white/85 p-4 ring-1 ring-[#ebe3ce] md:col-span-2">
                  <h3 className="text-xs font-bold tracking-wide text-[#1c3557] uppercase">
                    {caseItem.status === 'decided' ? '多数意见核心要点' : '主要审理看点'}
                  </h3>
                  <ul className="mt-2 space-y-2 text-sm leading-relaxed text-[#262b33]">
                    {caseItem.summary_zh.majority_points_zh.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#8c1d24]" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Separate Concurring / Partial / Dissenting Opinions Clash */}
              {separateOpinions.length > 0 && (
                <div className="rounded-xl bg-white/90 p-4 ring-1 ring-[#e2d4b7] md:col-span-2">
                  <div className="flex items-center gap-1.5">
                    <MessageSquareQuote className="h-4 w-4 text-[#8c1d24]" />
                    <h3 className="text-xs font-bold tracking-wide text-[#8c1d24] uppercase">
                      协同与异议意见交锋 ({separateOpinions.length})
                    </h3>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {separateOpinions.map((op, i) => {
                      const isObj = typeof op === 'object' && op !== null
                      const justice = isObj ? op.justice : '单独意见'
                      const opType = isObj ? op.type : '协同/异议'
                      const summaryText = isObj ? op.summary : String(op)
                      return (
                        <div
                          key={i}
                          className="rounded-lg border border-[#ede6d6] bg-[#fdfbf5] px-3.5 py-2.5 text-sm leading-relaxed text-[#262b33]"
                        >
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#1c1f24]">{justice}</span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${getSeparateBadgeClass(
                                opType
                              )}`}
                            >
                              {opType}
                            </span>
                          </div>
                          <p className="text-[13.5px] leading-[1.75] text-[#333842]">{summaryText}</p>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {caseItem.summary_zh.significance_zh && (
                <div className="rounded-xl bg-white/85 p-4 ring-1 ring-[#ebe3ce] md:col-span-2">
                  <h3 className="text-xs font-bold tracking-wide text-[#7d5a16] uppercase">法学意义简评</h3>
                  <p className="mt-1.5 text-sm leading-[1.8] text-[#262b33]">{caseItem.summary_zh.significance_zh}</p>
                </div>
              )}
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#dad3c4] bg-[#f7f4ed] px-4 py-3 text-xs text-[#656b76]">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#b48a3e]" />
            <span>
              当前未生成中文 AI 摘要。如需自动生成中英对照摘要，只需配置环境变量{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono-legal text-[#1c3557]">LLM_API_KEY</code> 与{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono-legal text-[#1c3557]">LLM_BASE_URL</code> 后运行{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono-legal text-[#1c3557]">python scripts/summarize_zh.py</code>。
            </span>
          </span>
        </div>
      )}

      {/* Vote Distribution */}
      {caseItem.decision && <VoteBreakdown decision={caseItem.decision} />}

      {/* Official Syllabus Alignment Note when extracted from PDF */}
      {caseItem.decision?.alignment_note && (
        <div className="rounded-xl border border-[#e6e1d6] bg-[#faf8f4] px-4 py-3 text-xs leading-relaxed text-[#545963]">
          <span className="font-semibold text-[#1c3557]">官方判决书 Syllabus 阵营原文：</span>
          {caseItem.decision.alignment_note}
        </div>
      )}

      {/* Long-form English Reading Sections */}
      {showEnSections && (
        <div className="space-y-5">
          <ReadingSection titleZh="争议焦点原文" titleEn="Question Presented" text={caseItem.question} accent="crimson" />
          <ReadingSection titleZh="案情原文" titleEn="Facts of the Case" text={caseItem.facts} accent="navy" />
          <ReadingSection titleZh="裁判结论原文" titleEn="Conclusion" text={caseItem.conclusion} accent="gold" />
          {!caseItem.facts && !caseItem.question && !caseItem.conclusion && caseItem.description && (
            <ReadingSection titleZh="案件概要原文" titleEn="Case Summary" text={caseItem.description} accent="navy" />
          )}
        </div>
      )}

      {/* Precedent & Statutory Authorities Cross-Reference Panel (Lightweight Shepard's / KeyCite) */}
      {hasCitationsPanel && (
        <section className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#efeae0] pb-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#8c1d24]" />
              <h2 className="font-serif-legal text-base font-bold text-[#1c1f24]">
                先例援引与法条索引（点击反查本库跨案引用）
              </h2>
            </div>
            <span className="text-xs text-[#7a7f89]">
              自动提取自本案判决书全文 PDF · 标注 ★ 表示本资料库已收录原案
            </span>
          </div>

          {citedPrecedents.length > 0 && (
            <div className="mt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#1c3557] uppercase">
                <Scale className="h-3.5 w-3.5" />
                <span>高频援引先例 (U.S. Reports Precedents)</span>
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {citedPrecedents.map((p) => (
                  <button
                    key={p.cite}
                    type="button"
                    onClick={() =>
                      onLookupCitation?.({
                        mode: 'precedent',
                        key: p.cite,
                        label: p.name || p.cite,
                        sublabel: p.cite,
                      })
                    }
                    title={`点击反查本库所有援引 ${p.name ? `${p.name} (${p.cite})` : p.cite} 的案件与页码`}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                      p.internal_id
                        ? 'border-[#b48a3e]/50 bg-[#fdf8ed] text-[#5e410d] hover:border-[#8c1d24] hover:bg-[#faf0d7]'
                        : 'border-[#ded8cc] bg-[#faf8f4] text-[#2c313a] hover:border-[#1c3557] hover:bg-white'
                    }`}
                  >
                    {p.internal_id && <span className="font-bold text-[#b48a3e]">★</span>}
                    <span className="font-mono-legal font-semibold text-[#8c1d24]">{p.cite}</span>
                    {p.name && <span className="max-w-[230px] truncate font-medium">{p.name}</span>}
                    <span className="rounded bg-black/5 px-1.5 py-0.2 font-mono-legal text-[10.5px] text-[#545963]">
                      ×{p.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {citedAuthorities.length > 0 && (
            <div className="mt-4 border-t border-[#f2eee6] pt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#8c1d24] uppercase">
                <BookMarked className="h-3.5 w-3.5" />
                <span>高频援引宪法条款与联邦法典 (Constitution &amp; U.S.C.)</span>
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {citedAuthorities.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={() =>
                      onLookupCitation?.({
                        mode: 'authority',
                        key: a.key,
                        label: a.label,
                      })
                    }
                    title={`点击反查本库所有援引 ${a.label} 的判决书`}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      a.kind === 'constitution'
                        ? 'border-[#1c3557]/25 bg-[#1c3557]/[0.05] text-[#1c3557] hover:border-[#1c3557] hover:bg-[#1c3557] hover:text-white'
                        : 'border-[#2c5e3b]/25 bg-[#2c5e3b]/[0.05] text-[#244f32] hover:border-[#2c5e3b] hover:bg-[#2c5e3b] hover:text-white'
                    }`}
                  >
                    <span>{a.label}</span>
                    <span className="font-mono-legal text-[10.5px] opacity-80">×{a.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Embedded Local PDF Reader */}
      <section id="pdf-reader" className="scroll-mt-24 space-y-2.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[#8c1d24]" />
          <h2 className="font-serif-legal text-lg font-bold text-[#1c1f24]">官方判决书全文归档 (本地 PDF)</h2>
        </div>
        <PdfViewer
          caseId={caseItem.id}
          title={`${caseItem.name} · Official Opinion PDF`}
          localPath={caseItem.pdf?.local_path}
          sourceUrl={caseItem.pdf?.source_url}
          filename={caseItem.pdf?.filename}
          sizeBytes={caseItem.pdf?.size_bytes}
          sections={caseItem.pdf?.sections || []}
          pageCount={caseItem.pdf?.page_count || null}
          initialPage={initialPdfPage}
        />
      </section>

      {/* External Reference Links */}
      <footer className="rounded-xl border border-[#e6e1d6] bg-white px-5 py-4 text-xs text-[#656b76]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-medium text-[#3d424b]">原始公开信息来源（备查）：</span>
          <div className="flex flex-wrap items-center gap-3">
            {caseItem.sources?.scotus_docket_url && (
              <a
                href={caseItem.sources.scotus_docket_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#8c1d24] hover:underline"
              >
                <span>SCOTUS 官方公开卷宗 (Docket)</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {caseItem.sources?.scotus_slip_url && (
              <a
                href={caseItem.sources.scotus_slip_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>supremecourt.gov</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {(caseItem.sources?.oyez_url || caseItem.sources?.oyez_web_url) && (
              <a
                href={caseItem.sources.oyez_url || caseItem.sources.oyez_web_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>Oyez 档案</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {oralArgs?.transcript_url && (
              <a
                href={oralArgs.transcript_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>庭审实录 PDF</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {caseItem.sources?.justia_url && (
              <a
                href={caseItem.sources.justia_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>Justia</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {caseItem.sources?.courtlistener_url && (
              <a
                href={caseItem.sources.courtlistener_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>CourtListener</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}
