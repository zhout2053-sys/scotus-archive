import React, { useEffect, useState } from 'react'
import { X, Scale, BookMarked, Loader2, ArrowRight, Sparkles, FileText } from 'lucide-react'
import { loadCitationsIndex } from '../utils/pdfIndexClient'

/**
 * Cross-case Citation Reverse-Lookup Modal (Lightweight Shepard's / KeyCite).
 *
 * lookupTarget = {
 *   mode: 'precedent' | 'authority',
 *   key: string,      // e.g. '169 U.S. 649' or 'const:Citizenship' or 'usc:8:1401'
 *   label?: string,   // optional display title
 *   sublabel?: string // optional citation subtitle
 * }
 */
export default function CitationLookupModal({ lookupTarget, currentCaseId, onClose, onOpenCasePage }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [record, setRecord] = useState(null)

  useEffect(() => {
    if (!lookupTarget) return
    function onKey(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lookupTarget, onClose])

  useEffect(() => {
    if (!lookupTarget) {
      setRecord(null)
      return
    }
    let cancelled = false
    async function run() {
      try {
        setLoading(true)
        setError(null)
        const idx = await loadCitationsIndex()
        if (cancelled) return
        const bucket = lookupTarget.mode === 'authority' ? idx.authorities : idx.precedents
        const found = bucket?.[lookupTarget.key] || null
        setRecord(found)
      } catch (err) {
        if (!cancelled) setError(err.message || '加载先例反查索引失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [lookupTarget])

  if (!lookupTarget) return null

  const title =
    record?.name ||
    record?.label ||
    lookupTarget.label ||
    lookupTarget.key
  const citeTag = lookupTarget.mode === 'precedent' ? record?.cite || lookupTarget.key : lookupTarget.sublabel || ''
  const citingCases = record?.cases || []

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`先例与法条反查：${title}`}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#ded8cc] bg-[#faf8f4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e2dcd0] bg-white px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1c3557]/10 px-2.5 py-0.5 font-semibold text-[#1c3557]">
                {lookupTarget.mode === 'authority' ? (
                  <>
                    <BookMarked className="h-3 w-3" />
                    法条 / 宪法条款反查
                  </>
                ) : (
                  <>
                    <Scale className="h-3 w-3" />
                    先例援引反查 (Cross-Case Citations)
                  </>
                )}
              </span>
              {citeTag && (
                <span className="rounded bg-[#f3efe6] px-2 py-0.5 font-mono-legal font-semibold text-[#8c1d24]">
                  {citeTag}
                </span>
              )}
            </div>
            <h3 className="mt-1.5 font-serif-legal text-lg font-bold text-[#1c1f24]">{title}</h3>
            {record && (
              <p className="mt-0.5 text-xs text-[#656b76]">
                本资料库共有 <strong className="text-[#1c1f24]">{record.total_cases}</strong> 件判决书援引过该条目（累计提及{' '}
                <strong className="text-[#8c1d24]">{record.total_mentions}</strong> 次）
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭先例反查弹窗"
            className="shrink-0 rounded-lg p-1.5 text-[#545963] hover:bg-[#f3efe6] hover:text-[#1c1f24]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#545963]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1c3557]" />
              <span>正在加载跨案引用索引…</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[#8c1d24]/30 bg-white p-4 text-xs text-[#8c1d24]">{error}</div>
          )}

          {!loading && !error && record?.internal_id && record.internal_id !== currentCaseId && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b48a3e]/40 bg-[#fdf8ed] px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-[#6c4b14]">
                <Sparkles className="h-4 w-4 shrink-0 text-[#b48a3e]" />
                <span>
                  <strong>本资料库已收录该先例全文与中文精要</strong>（含本地官方判决书 PDF）
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenCasePage(record.internal_id, null)
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1c3557] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#142742]"
              >
                <span>查看原案详情</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!loading && !error && citingCases.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-white p-8 text-center text-sm text-[#656b76]">
              本资料库中暂未检索到其他判决书援引该条目。
            </div>
          )}

          {!loading && !error && citingCases.length > 0 && (
            <div className="space-y-3">
              {citingCases.map((item) => {
                const isCurrent = item.id === currentCaseId
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border bg-white p-4 transition ${
                      isCurrent ? 'border-[#1c3557]/40 bg-[#f7f9fc]' : 'border-[#e2dcd0] hover:border-[#1c3557]/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-[#f3efe6] px-1.5 py-0.5 font-mono-legal font-semibold text-[#3d424b]">
                            {item.l ? `经典先例 · OT ${item.t}` : `OT ${item.t}`}
                          </span>
                          <span className="font-mono-legal text-[#656b76]">No. {item.d}</span>
                          {isCurrent && (
                            <span className="rounded-full bg-[#1c3557]/10 px-2 py-0.5 font-medium text-[#1c3557]">
                              当前浏览案件
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose()
                            onOpenCasePage(item.id, item.p[0] || null)
                          }}
                          className="mt-1 text-left font-serif-legal text-sm font-bold text-[#1c1f24] hover:text-[#8c1d24]"
                        >
                          {item.z ? `${item.z} · ` : ''}
                          <span>{item.n}</span>
                        </button>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#8c1d24]/10 px-2.5 py-0.5 font-mono-legal text-xs font-semibold text-[#8c1d24]">
                        援引 {item.c} 次
                      </span>
                    </div>

                    {/* Direct PDF Page Jump Pills */}
                    {item.p && item.p.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#f0ece3] pt-2.5 text-xs">
                        <span className="inline-flex items-center gap-1 text-[#656b76]">
                          <FileText className="h-3 w-3" />
                          直达援引页：
                        </span>
                        {item.p.map((pg) => (
                          <button
                            key={pg}
                            type="button"
                            onClick={() => {
                              onClose()
                              onOpenCasePage(item.id, pg)
                            }}
                            className="rounded border border-[#d6cfc0] bg-[#faf8f4] px-2 py-0.5 font-mono-legal text-[11px] font-medium text-[#1c3557] transition hover:border-[#1c3557] hover:bg-[#1c3557] hover:text-white"
                          >
                            P.{pg}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
