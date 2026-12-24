import React, { useEffect } from 'react'
import { X } from 'lucide-react'
import PdfViewer from './PdfViewer'

export default function PdfQuickModal({ pdfDoc, onClose }) {
  useEffect(() => {
    if (!pdfDoc) return
    function onKey(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pdfDoc, onClose])

  if (!pdfDoc) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={pdfDoc.title}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#faf8f4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e2dcd0] bg-white px-5 py-3.5">
          <h3 className="truncate pr-4 font-serif-legal text-base font-bold text-[#1c1f24]">
            {pdfDoc.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭 PDF 预览"
            className="rounded-lg p-1.5 text-[#545963] hover:bg-[#f3efe6] hover:text-[#1c1f24]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          <PdfViewer
            caseId={pdfDoc.caseId || null}
            title={pdfDoc.title}
            localPath={pdfDoc.localPath}
            sourceUrl={pdfDoc.sourceUrl}
            filename={pdfDoc.filename}
            sizeBytes={pdfDoc.sizeBytes}
            sections={pdfDoc.sections || []}
            pageCount={pdfDoc.pageCount || null}
            heightClass="h-[74vh] min-h-[460px]"
          />
        </div>
      </div>
    </div>
  )
}
