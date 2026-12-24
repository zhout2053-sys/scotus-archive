import React, { useState } from 'react'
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
} from 'lucide-react'
import VoteBreakdown, { hasPartialDecision } from './VoteBreakdown'
import PdfViewer from './PdfViewer'
import { formatDate, getStatusMeta, splitParagraphs } from '../utils/formatters'
import { formatAuthorLabel } from '../utils/justices'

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

export default function CaseDetail({ caseItem, onBack }) {
  const [langMode, setLangMode] = useState('bilingual') // 'bilingual' | 'zh' | 'en'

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
          <a
            href="#pdf-reader"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8c1d24] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#70161c]"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>直达本地判决书 PDF</span>
          </a>
        )}
      </div>

      {/* Editorial Case Header */}
      <header className="rounded-2xl border border-[#ded8cc] bg-white p-6 shadow-2xs sm:p-8">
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

        {/* Structured metadata grid */}
        <dl className="mt-6 grid gap-3 border-t border-[#efeae0] pt-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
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

      {/* Embedded Local PDF Reader */}
      <section id="pdf-reader" className="scroll-mt-24 space-y-2.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[#8c1d24]" />
          <h2 className="font-serif-legal text-lg font-bold text-[#1c1f24]">官方判决书全文归档 (本地 PDF)</h2>
        </div>
        <PdfViewer
          title={`${caseItem.name} · Official Opinion PDF`}
          localPath={caseItem.pdf?.local_path}
          sourceUrl={caseItem.pdf?.source_url}
          filename={caseItem.pdf?.filename}
          sizeBytes={caseItem.pdf?.size_bytes}
        />
      </section>

      {/* External Reference Links */}
      <footer className="rounded-xl border border-[#e6e1d6] bg-white px-5 py-4 text-xs text-[#656b76]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-medium text-[#3d424b]">原始公开信息来源（备查）：</span>
          <div className="flex flex-wrap items-center gap-3">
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
            {caseItem.sources?.oyez_url && (
              <a
                href={caseItem.sources.oyez_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#1c3557] hover:underline"
              >
                <span>Oyez 档案</span>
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
