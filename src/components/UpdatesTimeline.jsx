import React, { useMemo, useState } from 'react'
import { FileText, ArrowRight, Download, Calendar, ChevronDown } from 'lucide-react'
import { formatDate, getUpdateTypeMeta, resolveLocalAsset } from '../utils/formatters'
import { hasPartialDecision } from './VoteBreakdown'

const FILTER_TABS = [
  { id: 'all', label: '全部动态' },
  { id: 'opinion', label: '最新宣判' },
  { id: 'orders', label: '命令与调卷令' },
  { id: 'cert_granted', label: '已受理案件' },
]

export default function UpdatesTimeline({ updates, casesById, onSelectCase, onQuickPdf }) {
  const [filter, setFilter] = useState('all')
  const [visibleCount, setVisibleCount] = useState(14)

  const filtered = useMemo(() => {
    return updates.filter((u) => {
      if (filter === 'all') return true
      if (filter === 'opinion') return u.type === 'opinion'
      if (filter === 'orders') return u.type === 'order_list' || u.type === 'misc_order' || u.type === 'rules_order'
      if (filter === 'cert_granted') return u.type === 'cert_granted'
      return true
    })
  }, [updates, filter])

  const shown = filtered.slice(0, visibleCount)

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-legal text-xl font-bold text-[#1c1f24]">最新动态时间线</h2>
          <p className="mt-0.5 text-xs text-[#656b76]">
            按时间倒序同步最高法院最新判决书 (Slip Opinions)、例行/特别命令与调卷令受理动态
          </p>
        </div>

        {/* Category filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id)
                setVisibleCount(14)
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                filter === tab.id
                  ? 'border-[#1c3557] bg-[#1c3557] text-white'
                  : 'border-[#ded8cc] bg-white text-[#545963] hover:border-[#1c3557]/40 hover:text-[#1c1f24]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Timeline list */}
      <div className="relative mt-5 space-y-3.5 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-[#e2dcd0]">
        {shown.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-white p-8 text-center text-sm text-[#656b76]">
            该分类下暂无同步动态。
          </div>
        ) : (
          shown.map((item) => {
            const meta = getUpdateTypeMeta(item.type)
            const localPdf = resolveLocalAsset(item.pdf_local_path)
            const linkedCase = item.case_id ? casesById?.get(item.case_id) : null
            const zhSummary = linkedCase?.summary_zh || null
            const voteRatio = linkedCase?.decision?.vote_ratio
            const isPartial = hasPartialDecision(linkedCase?.decision)
            const zhCoreExcerpt =
              zhSummary?.issue_zh ||
              zhSummary?.majority_points_zh?.[0] ||
              zhSummary?.facts_zh ||
              ''

            return (
              <div key={item.id} className="relative pl-9">
                {/* Timeline dot */}
                <span
                  className={`absolute top-5 left-[11px] h-2.5 w-2.5 rounded-full ring-4 ring-[#faf8f4] ${meta.dotClass}`}
                />

                <article className="rounded-xl border border-[#e3ddd2] bg-white p-4 shadow-2xs transition hover:border-[#c9c0b0] sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.pillClass}`}>
                        {meta.label}
                      </span>
                      {item.term && (
                        <span className="font-mono-legal text-xs text-[#7a7f89]">OT {item.term}</span>
                      )}
                      {item.docket_number && (
                        <span className="rounded bg-[#f7f4ed] px-1.5 py-0.5 font-mono-legal text-[11px] text-[#3d424b]">
                          No. {item.docket_number}
                        </span>
                      )}
                      {voteRatio && (
                        <span className="rounded-full bg-[#8c1d24]/10 px-2 py-0.5 font-mono-legal text-[11px] font-bold text-[#8c1d24]">
                          {voteRatio}
                          {isPartial ? ' · 含部分异议' : ''}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono-legal text-xs text-[#656b76]">
                      <Calendar className="h-3.5 w-3.5 text-[#8c919b]" />
                      {formatDate(item.date)}
                    </span>
                  </div>

                  {/* Title (English + Chinese translated title for case items) */}
                  {item.case_id ? (
                    <button
                      type="button"
                      onClick={() => onSelectCase(item.case_id)}
                      className="mt-2 block text-left focus:outline-none"
                    >
                      <h3 className="font-serif-legal text-base font-bold text-[#1c1f24] hover:text-[#8c1d24] sm:text-lg">
                        {item.title}
                      </h3>
                      {zhSummary?.title_zh && (
                        <p className="mt-0.5 text-sm font-medium text-[#3d424b]">{zhSummary.title_zh}</p>
                      )}
                    </button>
                  ) : (
                    <h3 className="mt-2 font-serif-legal text-base font-bold text-[#1c1f24] sm:text-lg">
                      {item.title}
                    </h3>
                  )}

                  {item.subtitle && (
                    <p className="mt-0.5 text-xs font-medium text-[#656b76]">{item.subtitle}</p>
                  )}

                  {zhCoreExcerpt ? (
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#363c46]">
                      {zhCoreExcerpt}
                    </p>
                  ) : (
                    item.summary && (
                      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[#464c56]">
                        {item.summary}
                      </p>
                    )
                  )}

                  {/* Order list extracted highlights */}
                  {item.highlights && item.highlights.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {item.highlights.map((hl, i) => (
                        <span
                          key={i}
                          className="rounded border border-[#e6e1d6] bg-[#faf8f4] px-2 py-0.5 font-mono-legal text-[11px] text-[#4a505a]"
                        >
                          {hl}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Action bar */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#f2eee6] pt-3">
                    {item.case_id && (
                      <button
                        type="button"
                        onClick={() => onSelectCase(item.case_id)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#1c3557] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-[#142742]"
                      >
                        <span>案件详情</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {localPdf && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onQuickPdf({
                              title: item.title,
                              localPath: item.pdf_local_path,
                              sourceUrl: item.pdf_source_url,
                              filename: item.pdf_local_path.split('/').pop(),
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d6cfc0] bg-[#faf8f4] px-2.5 py-1 text-xs font-medium text-[#1c1f24] transition hover:border-[#1c3557] hover:text-[#1c3557]"
                        >
                          <FileText className="h-3.5 w-3.5 text-[#8c1d24]" />
                          <span>预览本地 PDF</span>
                        </button>
                        <a
                          href={localPdf}
                          download
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#545963] hover:bg-[#f3efe6] hover:text-[#1c1f24]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>下载</span>
                        </a>
                      </>
                    )}
                  </div>
                </article>
              </div>
            )
          })
        )}
      </div>

      {filtered.length > visibleCount && (
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + 15)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9d2c5] bg-white px-4 py-2 text-xs font-semibold text-[#1c3557] shadow-2xs transition hover:border-[#1c3557]"
          >
            <ChevronDown className="h-4 w-4" />
            <span>展开更多动态（剩余 {filtered.length - visibleCount} 条）</span>
          </button>
        </div>
      )}
    </section>
  )
}
