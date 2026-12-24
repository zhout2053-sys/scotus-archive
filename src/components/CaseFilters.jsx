import React from 'react'
import { SlidersHorizontal, RotateCcw, FileText, Scale, CheckCircle2, Gavel } from 'lucide-react'
import { formatAuthorLabel } from '../utils/justices'

export default function CaseFilters({
  terms,
  authors,
  issueAreas,
  selectedTerm,
  onTermChange,
  selectedStatus,
  onStatusChange,
  selectedAuthor,
  onAuthorChange,
  justiceRole,
  onJusticeRoleChange,
  selectedIssueArea,
  onIssueAreaChange,
  sortBy,
  onSortChange,
  onlyPdf,
  onOnlyPdfChange,
  voteFilter,
  onVoteFilterChange,
  hasActiveFilters,
  onReset,
  resultCount,
  totalCount,
  isSearching,
}) {
  return (
    <div className="rounded-xl border border-[#e2dcd0] bg-white p-4 shadow-2xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efeae0] pb-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#1c1f24]">
          <SlidersHorizontal className="h-4 w-4 text-[#1c3557]" />
          <span>多维检索与筛选</span>
          <span className="rounded-full bg-[#f3efe6] px-2.5 py-0.5 font-mono-legal text-xs font-medium text-[#545963]">
            显示 {resultCount} / {totalCount} 案
          </span>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8c1d24] hover:underline"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>清空筛选条件</span>
          </button>
        )}
      </div>

      {/* Facet selectors */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[#545963]">开庭期 (Term)</span>
          <select
            value={selectedTerm}
            onChange={(e) => onTermChange(e.target.value)}
            aria-label="按开庭期筛选"
            className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            <option value="all">全部开庭期</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                October Term {t} ({t} 开庭期)
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[#545963]">案件状态 (Status)</span>
          <select
            value={selectedStatus}
            onChange={(e) => onStatusChange(e.target.value)}
            aria-label="按案件状态筛选"
            className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            <option value="all">全部状态</option>
            <option value="decided">已宣判 (Decided)</option>
            <option value="pending">审理中 / 已受理 (Pending)</option>
            <option value="dismissed">已驳回 / 撤案 (Dismissed)</option>
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[#545963]">大法官 (含多数/协同/异议)</span>
          <select
            value={selectedAuthor}
            onChange={(e) => onAuthorChange(e.target.value)}
            aria-label="按大法官筛选"
            className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            <option value="all">全部大法官</option>
            {authors.map((a) => (
              <option key={a} value={a}>
                {formatAuthorLabel(a)}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[#545963]">法律议题 / 宪法条款</span>
          <select
            value={selectedIssueArea}
            onChange={(e) => onIssueAreaChange(e.target.value)}
            aria-label="按法律议题筛选"
            className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            <option value="all">全部法律议题</option>
            {issueAreas.map(({ label, count }) => (
              <option key={label} value={label}>
                {label} ({count})
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[#545963]">排序方式 (Sort)</span>
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            aria-label="排序方式"
            className="w-full rounded-lg border border-[#d9d2c5] bg-[#faf8f4] px-3 py-2 text-sm text-[#1c1f24] focus:border-[#1c3557] focus:bg-white focus:outline-none"
          >
            {isSearching && <option value="relevance">检索相关度优先</option>}
            <option value="date_desc">最新动态日期优先</option>
            <option value="date_asc">最早日期优先</option>
            <option value="docket">按案号 (Docket) 排序</option>
          </select>
        </label>
      </div>

      {/* Justice opinion role sub-bar (visible when a specific Justice is selected) */}
      {selectedAuthor !== 'all' && selectedAuthor !== 'Per Curiam' && selectedAuthor !== 'Decree' && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e6e1d6] bg-[#faf8f4] px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-[#545963]">
            <Gavel className="h-3.5 w-3.5 text-[#8c1d24]" />
            <span>该大法官撰写范围：</span>
          </span>
          {[
            { id: 'all_written', label: '全部参与撰写（多数+协同+异议）' },
            { id: 'majority', label: '仅主笔多数意见' },
            { id: 'concurrence', label: '撰写协同意见' },
            { id: 'dissent', label: '撰写异议意见' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onJusticeRoleChange(opt.id)}
              className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
                justiceRole === opt.id
                  ? 'border-[#1c3557] bg-[#1c3557] text-white'
                  : 'border-[#d9d2c5] bg-white text-[#464c56] hover:border-[#1c3557]/50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Research quick toggle pills */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onVoteFilterChange(voteFilter === 'unanimous' ? 'all' : 'unanimous')}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            voteFilter === 'unanimous'
              ? 'border-[#2c5e3b] bg-[#2c5e3b] text-white'
              : 'border-[#ded8cc] bg-[#faf8f4] text-[#464c56] hover:border-[#2c5e3b]/50'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>9-0 全票</span>
        </button>

        <button
          type="button"
          onClick={() => onVoteFilterChange(voteFilter === 'split' ? 'all' : 'split')}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            voteFilter === 'split'
              ? 'border-[#8c1d24] bg-[#8c1d24] text-white'
              : 'border-[#ded8cc] bg-[#faf8f4] text-[#464c56] hover:border-[#8c1d24]/50'
          }`}
        >
          <Scale className="h-3.5 w-3.5" />
          <span>6-3 / 5-4 分歧大案</span>
        </button>

        <button
          type="button"
          onClick={() => onOnlyPdfChange(!onlyPdf)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            onlyPdf
              ? 'border-[#1c3557] bg-[#1c3557] text-white'
              : 'border-[#ded8cc] bg-[#faf8f4] text-[#464c56] hover:border-[#1c3557]/50'
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>仅看已缓存本地 PDF</span>
        </button>
      </div>
    </div>
  )
}
