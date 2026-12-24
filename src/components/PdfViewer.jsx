import React, { useEffect, useState } from 'react'
import { FileText, Download, ExternalLink, ShieldCheck, Bookmark } from 'lucide-react'
import { formatBytes, resolveLocalAsset } from '../utils/formatters'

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

export default function PdfViewer({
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

  useEffect(() => {
    setActivePage(initialPage || null)
    setFrameKey((k) => k + 1)
  }, [localHref, initialPage])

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
            点击上方目录锚点可直达对应大法官意见起始页；如移动端浏览器无法内嵌预览 PDF，请点击右上角「新标签页打开」或「下载本地 PDF」阅读。
          </div>
        </div>
      ) : (
        <div className="p-6 text-center text-sm text-[#656b76]">
          该文档尚未缓存到本地目录，可通过上方官方源链接查看，或运行增量同步脚本下载到本地。
        </div>
      )}
    </div>
  )
}
