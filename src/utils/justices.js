export const JUSTICES_META = {
  'John G. Roberts, Jr.': {
    code: 'R',
    short: 'Roberts',
    zh: '罗伯茨',
    titleZh: '首席大法官',
    initials: 'JR',
    seniority: 1,
  },
  'Clarence Thomas': {
    code: 'T',
    short: 'Thomas',
    zh: '托马斯',
    titleZh: '大法官',
    initials: 'CT',
    seniority: 2,
  },
  'Samuel A. Alito, Jr.': {
    code: 'A',
    short: 'Alito',
    zh: '阿利托',
    titleZh: '大法官',
    initials: 'SA',
    seniority: 3,
  },
  'Sonia Sotomayor': {
    code: 'SS',
    short: 'Sotomayor',
    zh: '索托马约尔',
    titleZh: '大法官',
    initials: 'SS',
    seniority: 4,
  },
  'Elena Kagan': {
    code: 'EK',
    short: 'Kagan',
    zh: '卡根',
    titleZh: '大法官',
    initials: 'EK',
    seniority: 5,
  },
  'Neil Gorsuch': {
    code: 'NG',
    short: 'Gorsuch',
    zh: '戈萨奇',
    titleZh: '大法官',
    initials: 'NG',
    seniority: 6,
  },
  'Neil M. Gorsuch': {
    code: 'NG',
    short: 'Gorsuch',
    zh: '戈萨奇',
    titleZh: '大法官',
    initials: 'NG',
    seniority: 6,
  },
  'Brett M. Kavanaugh': {
    code: 'BK',
    short: 'Kavanaugh',
    zh: '卡瓦诺',
    titleZh: '大法官',
    initials: 'BK',
    seniority: 7,
  },
  'Amy Coney Barrett': {
    code: 'AB',
    short: 'Barrett',
    zh: '巴雷特',
    titleZh: '大法官',
    initials: 'AB',
    seniority: 8,
  },
  'Ketanji Brown Jackson': {
    code: 'KJ',
    short: 'Jackson',
    zh: '杰克逊',
    titleZh: '大法官',
    initials: 'KJ',
    seniority: 9,
  },
  'Per Curiam': {
    code: 'PC',
    short: 'Per Curiam',
    zh: '法庭全体意见 (Per Curiam)',
    titleZh: '无署名判决',
    initials: 'PC',
    seniority: 20,
  },
  Decree: {
    code: 'D',
    short: 'Decree',
    zh: '初审裁定令 (Decree)',
    titleZh: '初审管辖',
    initials: 'DC',
    seniority: 21,
  },
}

export function getJusticeMeta(name) {
  if (!name) return null
  if (JUSTICES_META[name]) return JUSTICES_META[name]
  const lower = name.toLowerCase()
  for (const [fullName, meta] of Object.entries(JUSTICES_META)) {
    if (lower.includes(meta.short.toLowerCase()) || fullName.toLowerCase() === lower) {
      return meta
    }
  }
  const parts = name.split(/\s+/).filter(Boolean)
  const initials = parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : name.slice(0, 2).toUpperCase()
  return {
    code: initials,
    short: parts[parts.length - 1] || name,
    zh: name,
    titleZh: '大法官',
    initials,
    seniority: 50,
  }
}

export function formatAuthorLabel(author) {
  if (!author) return '待宣判'
  const meta = getJusticeMeta(author)
  if (!meta || meta.zh === author) return author
  if (author === 'Per Curiam') return 'Per Curiam · 全体无署名意见'
  if (author === 'Decree') return 'Decree · 初审裁定令'
  return `${meta.short} · ${meta.zh}`
}

export function getOpinionRoleLabel(opinionType) {
  switch (opinionType) {
    case 'majority':
      return { zh: '主笔多数意见', en: 'Majority Author', tone: 'majority-author' }
    case 'concurrence':
      return { zh: '协同意见', en: 'Concurrence', tone: 'concurrence' }
    case 'concurrence/dissent':
    case 'concurring in part and dissenting in part':
      return { zh: '部分协同/部分异议', en: 'Concur/Dissent', tone: 'mixed' }
    case 'dissent':
      return { zh: '撰写异议意见', en: 'Dissent Author', tone: 'dissent-author' }
    case 'regular concurrence':
      return { zh: '协同意见', en: 'Concurrence', tone: 'concurrence' }
    case 'special concurrence':
      return { zh: '特别协同意见', en: 'Special Concurrence', tone: 'concurrence' }
    default:
      return null
  }
}
