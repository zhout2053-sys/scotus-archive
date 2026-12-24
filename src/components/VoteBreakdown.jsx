import React from 'react'
import { getJusticeMeta, getOpinionRoleLabel } from '../utils/justices'

function JusticeChip({ voteItem, side }) {
  const meta = getJusticeMeta(voteItem.name)
  const role = getOpinionRoleLabel(voteItem.opinion_type)
  const isAuthor = role?.tone === 'majority-author' || role?.tone === 'dissent-author'

  const avatarBg =
    side === 'majority'
      ? isAuthor
        ? 'bg-[#1c3557] text-[#f5ebd4] ring-2 ring-[#b48a3e]/50'
        : 'bg-[#1c3557]/12 text-[#1c3557]'
      : isAuthor
        ? 'bg-[#8c1d24] text-white ring-2 ring-[#8c1d24]/30'
        : 'bg-[#8c1d24]/12 text-[#8c1d24]'

  return (
    <div
      className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition ${
        side === 'majority'
          ? isAuthor
            ? 'border-[#1c3557]/35 bg-[#1c3557]/[0.04]'
            : 'border-[#e6e1d6] bg-white'
          : isAuthor
            ? 'border-[#8c1d24]/35 bg-[#8c1d24]/[0.04]'
            : 'border-[#e6e1d6] bg-white'
      }`}
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono-legal text-xs font-bold ${avatarBg}`}
      >
        {meta?.initials || '?'}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-semibold text-[#1c1f24]">{meta?.zh || voteItem.last_name}</span>
          <span className="text-xs text-[#6b7280]">{voteItem.name}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {role && (
            <span
              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${
                role.tone === 'majority-author'
                  ? 'bg-[#1c3557] text-[#f8f3e6]'
                  : role.tone === 'dissent-author'
                    ? 'bg-[#8c1d24] text-white'
                    : role.tone === 'concurrence'
                      ? 'bg-[#2b6b7a]/15 text-[#1f525e]'
                      : 'bg-amber-100 text-amber-900'
              }`}
            >
              {role.zh}
            </span>
          )}
          {!role && (
            <span className="text-[11px] text-[#7a7f89]">
              {side === 'majority' ? '加入多数意见' : '加入异议意见'}
            </span>
          )}
          {voteItem.joining && voteItem.joining.length > 0 && (
            <span className="text-[11px] text-[#6b7280]">
              · 附议 {voteItem.joining.join(', ')}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export function hasPartialDecision(decision) {
  if (!decision) return false
  if (decision.has_partial_opinion) return true
  const votes = decision.votes || []
  const byVote = votes.some((v) => {
    const t = (v.opinion_type || '').toLowerCase()
    return t === 'concurrence/dissent' || (t.includes('concur') && t.includes('dissent'))
  })
  if (byVote) return true
  const note = (decision.alignment_note || '').toLowerCase()
  return note.includes('dissenting in part')
}

export default function VoteBreakdown({ decision }) {
  if (!decision) return null

  const votes = decision.votes || []
  const majorityVotes = votes.filter((v) => v.vote === 'majority')
  const minorityVotes = votes.filter((v) => v.vote === 'minority')
  const otherVotes = votes.filter((v) => v.vote !== 'majority' && v.vote !== 'minority')

  const majCount = decision.majority_vote ?? majorityVotes.length
  const minCount = decision.minority_vote ?? minorityVotes.length
  const total = Math.max(1, majCount + minCount)
  const majPct = Math.round((majCount / total) * 100)
  const isUnanimous = minCount === 0 && majCount > 0
  const isPartial = hasPartialDecision(decision)

  return (
    <section className="rounded-xl border border-[#e2dcd0] bg-white p-5 shadow-2xs sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-serif-legal text-lg font-bold text-[#1c1f24]">
            大法官投票比与阵营分布
          </h3>
          <p className="mt-0.5 text-xs text-[#656b76]">
            Vote Distribution &amp; Judicial Coalitions
            {decision.decision_type ? ` · ${decision.decision_type}` : ''}
            {decision.winning_party ? ` · 胜诉方：${decision.winning_party}` : ''}
          </p>
        </div>

        {decision.vote_ratio && (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 font-mono-legal text-sm font-bold ${
                isUnanimous
                  ? 'bg-[#2c5e3b]/12 text-[#2c5e3b]'
                  : 'bg-[#1c3557]/10 text-[#1c3557]'
              }`}
            >
              {decision.vote_ratio}
              {isUnanimous ? ' 全票一致' : isPartial ? ' · 含部分异议' : ''}
            </span>
          </div>
        )}
      </div>

      {isPartial && (
        <div className="mt-3 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-xs leading-relaxed text-amber-950">
          <span className="font-semibold">票数口径说明：</span>
          上方票数按最终判决结果阵营统计；本案包含大法官「部分协同 / 部分异议」立场，因此多数意见书联署人数可能与判决结果票数存在口径差异，具体分部立场请结合下方大法官徽章与官方 Syllabus 原文查看。
        </div>
      )}

      {/* Visual proportional bar */}
      <div className="mt-4">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#efeae0]">
          <div
            style={{ width: `${majPct}%` }}
            className={`transition-all ${isUnanimous ? 'bg-[#2c5e3b]' : 'bg-[#1c3557]'}`}
            title={`Majority: ${majCount}`}
          />
          {minCount > 0 && (
            <div
              style={{ width: `${100 - majPct}%` }}
              className="bg-[#8c1d24] transition-all"
              title={`Dissent: ${minCount}`}
            />
          )}
        </div>
        <div className="mt-1.5 flex justify-between text-xs font-medium">
          <span className={isUnanimous ? 'text-[#2c5e3b]' : 'text-[#1c3557]'}>
            多数派 Majority ({majCount})
          </span>
          {minCount > 0 && <span className="text-[#8c1d24]">异议派 Dissent ({minCount})</span>}
        </div>
      </div>

      {/* Justice coalition grids */}
      {votes.length > 0 && (
        <div className={`mt-5 grid gap-5 ${minorityVotes.length > 0 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
          <div>
            <h4 className="mb-2.5 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#1c3557] uppercase">
              <span className="h-2 w-2 rounded-full bg-[#1c3557]" />
              多数派阵营 · Majority ({majorityVotes.length})
            </h4>
            <div className="grid gap-2 sm:grid-cols-1">
              {majorityVotes.map((v) => (
                <JusticeChip key={v.name} voteItem={v} side="majority" />
              ))}
            </div>
          </div>

          {minorityVotes.length > 0 && (
            <div>
              <h4 className="mb-2.5 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#8c1d24] uppercase">
                <span className="h-2 w-2 rounded-full bg-[#8c1d24]" />
                异议派阵营 · Dissent ({minorityVotes.length})
              </h4>
              <div className="grid gap-2 sm:grid-cols-1">
                {minorityVotes.map((v) => (
                  <JusticeChip key={v.name} voteItem={v} side="minority" />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {otherVotes.length > 0 && (
        <div className="mt-4 border-t border-[#efeae0] pt-3 text-xs text-[#656b76]">
          其他/回避：{otherVotes.map((v) => v.name).join('、')}
        </div>
      )}
    </section>
  )
}
