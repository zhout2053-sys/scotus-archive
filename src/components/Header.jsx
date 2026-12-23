import React, { useEffect, useRef } from 'react'
import { Search, X, Scale, BookOpen, Clock, ShieldCheck } from 'lucide-react'
import { formatDateTime } from '../utils/formatters'

export default function Header({
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  lastSyncedAt,
  totalCases,
  pdfCount,
}) {
  const inputRef = useRef(null)

  useEffect(() => {
    function handleKeyDown(e) {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <header className="sticky top-0 z-30 border-b border-[#e2dcd0] bg-[#faf8f4]/95 backdrop-blur-md">
      {/* Top judicial accent bar */}
      <div className="h-1 w-full bg-gradient-to-r from-[#1c3557] via-[#8c1d24] to-[#b48a3e]" />

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 py-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          {/* Brand masthead */}
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => onTabChange('home')}
              className="group flex items-center gap-3 text-left focus:outline-none"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1c3557]/20 bg-[#1c3557] text-[#f4ecd8] shadow-xs transition-transform group-hover:scale-[1.02]">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-serif-legal text-lg font-bold tracking-tight text-[#1c1f24] sm:text-xl">
                    SCOTUS Archive
                  </span>
                  <span className="hidden rounded border border-[#8c1d24]/25 bg-[#8c1d24]/8 px-1.5 py-0.5 text-[11px] font-medium text-[#8c1d24] sm:inline-block">
                    个人判例资料库
                  </span>
                </div>
                <p className="text-xs text-[#656b76]">
                  美国联邦最高法院判例与命令静态归档 · {totalCases} 案 / {pdfCount} 份本地 PDF
                </p>
              </div>
            </button>

            {/* Mobile offline badge */}
            <div className="flex items-center gap-1 rounded-full border border-[#2c5e3b]/25 bg-[#2c5e3b]/8 px-2.5 py-1 text-[11px] font-medium text-[#2c5e3b] lg:hidden">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>本地直连</span>
            </div>
          </div>

          {/* Global search bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              onSearchSubmit?.()
            }}
            className="relative flex-1 lg:max-w-xl"
          >
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7a7f89]" />
            <input
              ref={inputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="检索案名、案号 (如 25-112)、大法官、宪法条款或关键词..."
              aria-label="全局检索案件"
              className="w-full rounded-lg border border-[#d9d2c5] bg-white py-2.5 pr-16 pl-10 text-sm text-[#1c1f24] placeholder-[#8c919b] shadow-2xs transition focus:border-[#1c3557] focus:ring-2 focus:ring-[#1c3557]/15 focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="清空搜索"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#7a7f89] hover:bg-[#f2eee6] hover:text-[#1c1f24]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-[#ded8cc] bg-[#f7f4ed] px-1.5 py-0.5 font-mono-legal text-[11px] text-[#7a7f89] sm:inline-block">
                /
              </kbd>
            )}
          </form>

          {/* Navigation + sync badge */}
          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <nav className="flex items-center gap-1 rounded-lg border border-[#e2dcd0] bg-[#f3efe6] p-1" aria-label="主导航">
              <button
                type="button"
                onClick={() => onTabChange('home')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  activeTab === 'home'
                    ? 'bg-white text-[#1c3557] shadow-2xs'
                    : 'text-[#5a606b] hover:text-[#1c1f24]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>最新动态</span>
              </button>
              <button
                type="button"
                onClick={() => onTabChange('cases')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  activeTab === 'cases'
                    ? 'bg-white text-[#1c3557] shadow-2xs'
                    : 'text-[#5a606b] hover:text-[#1c1f24]'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>案例检索库</span>
              </button>
            </nav>

            <div className="hidden flex-col items-end text-right xl:flex">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2c5e3b]">
                <ShieldCheck className="h-3.5 w-3.5" />
                静态离线 · 无需代理
              </span>
              <span className="font-mono-legal text-[11px] text-[#7a7f89]">
                同步: {formatDateTime(lastSyncedAt)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </header>
  )
}
