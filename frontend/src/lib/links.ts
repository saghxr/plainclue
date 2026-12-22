/**
 * Lead data is scraped from third-party listings and websites, so treat it as
 * hostile: only build links from values with a safe, expected shape.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function mailtoHref(email: string | null | undefined): string | null {
  if (!email || !/^[^\s@?&#<>"'%]+@[^\s@?&#<>"'%]+\.[A-Za-z]{2,}$/.test(email)) return null
  return `mailto:${email}`
}

export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = phone.replace(/[^\d+]/g, '')
  return digits.replace(/\D/g, '').length >= 5 ? `tel:${digits}` : null
}
