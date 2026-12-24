const BLUEBOOK_MONTHS = [
  'Jan.',
  'Feb.',
  'Mar.',
  'Apr.',
  'May',
  'June',
  'July',
  'Aug.',
  'Sept.',
  'Oct.',
  'Nov.',
  'Dec.',
]

function formatBluebookDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null
  const [y, m, d] = isoDate.split('-').map((n) => parseInt(n, 10))
  const mon = BLUEBOOK_MONTHS[m - 1]
  if (!mon) return isoDate
  return `${mon} ${d}, ${y}`
}

function getYear(caseItem) {
  const date = caseItem.decided_date || caseItem.argued_date || caseItem.granted_date || ''
  if (/^\d{4}/.test(date)) return date.slice(0, 4)
  return caseItem.term || ''
}

function hasPaginatedUSCitation(citation) {
  if (!citation) return false
  return /^\d+\s+U\.\s*S\.\s+\d+/.test(citation.trim())
}

/**
 * Bluebook 21st Edition citation format.
 */
export function formatBluebookCitation(caseItem) {
  if (!caseItem) return ''
  const name = (caseItem.name || '').trim()
  const cit = (caseItem.citation || '').trim()
  const docket = (caseItem.docket_number || '').trim()
  const year = getYear(caseItem)

  if (caseItem.status === 'decided') {
    if (hasPaginatedUSCitation(cit)) {
      return `${name}, ${cit} (${year}).`
    }
    const bbDate = formatBluebookDate(caseItem.decided_date)
    if (docket && bbDate) {
      return `${name}, No. ${docket}, slip op. at 1 (U.S. ${bbDate}).`
    }
    if (cit) {
      return `${name}, ${cit} (${year}).`
    }
    return `${name}, No. ${docket} (U.S. ${year}).`
  }

  const grantDate = formatBluebookDate(caseItem.granted_date)
  if (grantDate) {
    return `${name}, No. ${docket} (U.S. cert. granted ${grantDate}).`
  }
  return `${name}, No. ${docket} (U.S. Oct. Term ${caseItem.term || year}).`
}

/**
 * Chinese legal citation format following 《法学引注手册（第二版）》.
 */
export function formatChineseLegalCitation(caseItem) {
  if (!caseItem) return ''
  const nameEn = (caseItem.name || '').trim()
  const nameZh = (caseItem.summary_zh?.title_zh || '').trim()
  const cit = (caseItem.citation || '').trim()
  const docket = (caseItem.docket_number || '').trim()
  const year = getYear(caseItem)

  const refPart = hasPaginatedUSCitation(cit)
    ? `${nameEn}, ${cit} (${year})`
    : caseItem.status === 'decided'
      ? `${nameEn}, No. ${docket}, slip op. (${year})`
      : `${nameEn}, No. ${docket} (OT ${caseItem.term || year}, pending)`

  if (nameZh) {
    return `参见美国联邦最高法院：${nameZh}（${refPart}）。`
  }
  return `参见美国联邦最高法院 ${refPart}。`
}
