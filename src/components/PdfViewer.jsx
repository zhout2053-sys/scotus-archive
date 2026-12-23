import React from 'react'
import { FileText, Download, ExternalLink, ShieldCheck } from 'lucide-react'
import { formatBytes, resolveLocalAsset } from '../utils/formatters'

export default function PdfViewer({
  localPath,
  sourceUrl,
  filename,
  sizeBytes,
  title = '官方判决书原文 PDF',
  heightClass = 'h-[72vh] min-h-[520px]',
}) {
  const localHref = resolveLocalAsset(localPath)

  if (!localHref && !sourceUrl) {
    return (
      <div className="rounded-xl border border-dashed border-[#d9d2c5] bg-[#f7f4ed] p-6 text-center text-sm text-[#656b76]">
        本案尚未发布正式 Slip Opinion PDF（可能处于审理中或尚未宣判）。
      </div>
    )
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
            </div>
            <p className="truncate font-mono-legal text-xs text-[#6b7280]">
              {filename || localPath || sourceUrl}
              {sizeBytes ? ` · ${formatBytes(sizeBytes)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {localHref && (
            <>
              <a
                href={localHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6cfc0] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1f24] transition hover:border-[#1c3557] hover:text-[#1c3557]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>新标签页打开</span>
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

      {/* Embedded viewer */}
      {localHref ? (
        <div className="relative bg-[#525659]">
          <iframe
            src={localHref}
            title={title}
            className={`w-full border-0 ${heightClass}`}
          />
          <div className="border-t border-[#e6e1d6] bg-[#faf8f4] px-4 py-2 text-xs text-[#656b76]">
            如移动端浏览器无法内嵌预览 PDF，请点击右上角「新标签页打开」或「下载本地 PDF」直接阅读本地归档文件。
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
