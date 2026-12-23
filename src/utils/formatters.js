export function formatDate(dateStr) {
  if (!dateStr) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr
  }
  try {
    const d = new Date(dateStr)
    if (Number.isNaN(d.getTime())) return dateStr
    return d.toISOString().slice(0, 10)
  } catch {
    return dateStr
  }
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '—'
  try {
    const d = new Date(isoStr)
    if (Number.isNaN(d.getTime())) return isoStr
    return d.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return isoStr
  }
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

export function resolveLocalAsset(relativePath) {
  if (!relativePath) return null
  if (/^https?:\/\//i.test(relativePath)) return relativePath
  return `./${relativePath.replace(/^\/+/, '')}`
}

export function getStatusMeta(status) {
  switch (status) {
    case 'decided':
      return {
        label: '已宣判',
        en: 'Decided',
        badgeClass: 'bg-[#1c3557]/10 text-[#1c3557] border-[#1c3557]/20',
      }
    case 'pending':
      return {
        label: '审理中',
        en: 'Pending',
        badgeClass: 'bg-[#b48a3e]/15 text-[#7d5a16] border-[#b48a3e]/30',
      }
    case 'dismissed':
      return {
        label: '已驳回/撤案',
        en: 'Dismissed',
        badgeClass: 'bg-[#545963]/10 text-[#545963] border-[#545963]/20',
      }
    default:
      return {
        label: status || '未知',
        en: status || 'Unknown',
        badgeClass: 'bg-stone-100 text-stone-600 border-stone-200',
      }
  }
}

export function getUpdateTypeMeta(type) {
  switch (type) {
    case 'opinion':
      return {
        label: '最新判决书',
        short: 'Slip Opinion',
        pillClass: 'bg-[#8c1d24]/10 text-[#8c1d24] border-[#8c1d24]/25',
        dotClass: 'bg-[#8c1d24]',
      }
    case 'order_list':
      return {
        label: '例行命令清单',
        short: 'Order List',
        pillClass: 'bg-[#1c3557]/10 text-[#1c3557] border-[#1c3557]/25',
        dotClass: 'bg-[#1c3557]',
      }
    case 'misc_order':
      return {
        label: '特别/临时命令',
        short: 'Misc. Order',
        pillClass: 'bg-[#5b4d38]/12 text-[#5b4d38] border-[#5b4d38]/25',
        dotClass: 'bg-[#7d6847]',
      }
    case 'cert_granted':
      return {
        label: '新近受理调卷令',
        short: 'Cert. Granted',
        pillClass: 'bg-[#2c5e3b]/12 text-[#2c5e3b] border-[#2c5e3b]/25',
        dotClass: 'bg-[#2c5e3b]',
      }
    case 'rules_order':
      return {
        label: '诉讼规则命令',
        short: 'Rules Order',
        pillClass: 'bg-slate-100 text-slate-700 border-slate-300',
        dotClass: 'bg-slate-500',
      }
    default:
      return {
        label: '动态更新',
        short: 'Update',
        pillClass: 'bg-stone-100 text-stone-700 border-stone-200',
        dotClass: 'bg-stone-400',
      }
  }
}

export function splitParagraphs(text) {
  if (!text) return []
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
}
