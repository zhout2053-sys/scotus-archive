import React from 'react'
import { FileText, ArrowRight, Sparkles, Calendar, Landmark, Gavel } from 'lucide-react'
import { formatDate, getStatusMeta } from '../utils/formatters'
import { formatAuthorLabel } from '../utils/justices'
import { hasPartialDecision } from './VoteBreakdown'

export default function CaseCard({ caseItem, onSelectCase, onQuickPdf }) {
  const statusMeta = getStatusMeta(caseItem.status)
  const voteRatio = caseItem.decision?.vote_ratio
  const isPartial = hasPartialDecision(caseItem.decision)
  const hasPdf = Boolean(caseItem.pdf?.downloaded && caseItem.pdf?.local_path)
  const hasZh = Boolean(caseItem.summary_zh)

  const excerpt =
    caseItem.summary_zh?.issue_zh ||
    caseItem.holding_summary ||
    caseItem.question ||
    caseItem.description ||
    caseItem.facts ||
    ''

  const primaryDateLabel =
    caseItem.status === 'decided'
      ? `宣判 ${formatDate(caseItem.decided_date)}`
      : caseItem.argued_date
        ? `口头辩论 ${formatDate(caseItem.argued_date)}`
        : `受理 ${formatDate(caseItem.granted_date)}`

  return (
    <article className="group flex flex-col justify-between rounded-xl border border-[#e3ddd2] bg-white p-5 shadow-2xs transition hover:border-[#bfb6a5] hover:shadow-sm">
      <div>
        {/* Top meta row */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {caseItem.is_landmark ? (
            <span className="rounded bg-[#b48a3e] px-2 py-0.5 font-mono-legal font-semibold text-white">
              ★ 经典先例 · OT {caseItem.term}
            </span>
          ) : (
            <span className="rounded bg-[#1c3557] px-2 py-0.5 font-mono-legal font-semibold text-[#f7f1e3]">
              OT {caseItem.term}
            </span>
          )}
          <span className="rounded border border-[#ded8cc] bg-[#f7f4ed] px-2 py-0.5 font-mono-legal text-[#3d424b]">
            No. {caseItem.docket_number}
          </span>
          {caseItem.citation && (
            <span className="font-mono-legal text-[#7d5a16]">{caseItem.citation}</span>
          )}
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}>
            {statusMeta.label}
          </span>
          {voteRatio && (
            <span className="rounded-full bg-[#8c1d24]/10 px-2 py-0.5 font-mono-legal text-[11px] font-bold text-[#8c1d24]">
              {voteRatio}
              {isPartial ? ' · 含部分异议' : ''}
            </span>
          )}
          {caseItem.issue_area && (
            <span className="rounded-full border border-[#1c3557]/15 bg-[#1c3557]/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#1c3557]">
              {caseItem.issue_area}
            </span>
          )}
          {hasZh && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80">
              <Sparkles className="h-3 w-3" />
              中文摘要
            </span>
          )}
        </div>

        {/* Title */}
        <button
          type="button"
          onClick={() => onSelectCase(caseItem.id)}
          className="mt-3 block text-left focus:outline-none"
        >
          <h3 className="font-serif-legal text-lg leading-snug font-bold text-[#1c1f24] transition group-hover:text-[#8c1d24] sm:text-[19px]">
            {caseItem.name}
          </h3>
          {caseItem.summary_zh?.title_zh && (
            <p className="mt-0.5 text-sm font-medium text-[#545963]">{caseItem.summary_zh.title_zh}</p>
          )}
        </button>

        {/* Excerpt */}
        {caseItem.is_landmark && caseItem.landmark_note && (
          <p className="mt-2 rounded-md border border-[#e8d9b5] bg-[#fdf9ee] px-2.5 py-1.5 text-xs font-medium text-[#705014]">
            {caseItem.landmark_note}
          </p>
        )}
        {excerpt && (
          <p className="mt-2.5 line-clamp-3 text-sm leading-relaxed text-[#464c56]">{excerpt}</p>
        )}
      </div>

      {/* Footer metadata & actions (single-row flex-nowrap, truncated court name) */}
      <div className="mt-4 flex flex-nowrap items-center justify-between gap-3 border-t border-[#efeae0] pt-3.5 text-xs text-[#656b76]">
        <div className="flex min-w-0 flex-1 items-center gap-x-3 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1">
            <Gavel className="h-3.5 w-3.5 shrink-0 text-[#8c1d24]" />
            <span className="max-w-[125px] truncate">{formatAuthorLabel(caseItem.author)}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono-legal">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#7a7f89]" />
            <span>{primaryDateLabel}</span>
          </span>
          {caseItem.lower_court && (
            <span
              title={caseItem.lower_court}
              className="hidden min-w-0 flex-1 items-center gap-1 sm:inline-flex"
            >
              <Landmark className="h-3.5 w-3.5 shrink-0 text-[#7a7f89]" />
              <span className="min-w-0 truncate">{caseItem.lower_court}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasPdf && (
            <button
              type="button"
              onClick={() =>
                onQuickPdf({
                  caseId: caseItem.id,
                  title: `${caseItem.name} (No. ${caseItem.docket_number})`,
                  localPath: caseItem.pdf.local_path,
                  sourceUrl: caseItem.pdf.source_url,
                  filename: caseItem.pdf.filename,
                  sizeBytes: caseItem.pdf.size_bytes,
                  sections: caseItem.pdf.sections || [],
                  pageCount: caseItem.pdf.page_count || null,
                })
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#d9d2c5] bg-[#faf8f4] px-2.5 py-1 text-xs font-medium text-[#1c3557] transition hover:border-[#1c3557] hover:bg-white"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>本地 PDF</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectCase(caseItem.id)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1c3557]/8 px-2.5 py-1 text-xs font-semibold text-[#1c3557] transition hover:bg-[#1c3557] hover:text-white"
          >
            <span>阅读详情</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  )
}
