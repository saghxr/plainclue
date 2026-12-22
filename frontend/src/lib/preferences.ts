/**
 * Preferences stored on this device. The API has no settings endpoint, so these
 * don't follow the account to other browsers.
 */
import { useSyncExternalStore } from 'react'
import type { ExportFormat } from '@/api/types'

export type Preferences = {
  defaultLeadCount: number
  defaultFormat: ExportFormat
  pageSize: number
  notifyOnComplete: boolean
}

export const DEFAULT_PREFERENCES: Preferences = {
  defaultLeadCount: 30, // the backend's own default (LeadQuery.count)
  defaultFormat: 'xlsx',
  pageSize: 25,
  notifyOnComplete: false,
}

export const PAGE_SIZES = [10, 25, 50, 100]

const STORAGE_KEY = 'plainclue.preferences'
const listeners = new Set<() => void>()
let cached: { raw: string | null; value: Preferences } | null = null

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function sanitize(input: Partial<Preferences>): Preferences {
  const count = Number(input.defaultLeadCount)
  return {
    defaultLeadCount:
      Number.isInteger(count) && count >= 1 && count <= 200
        ? count
        : DEFAULT_PREFERENCES.defaultLeadCount,
    defaultFormat: input.defaultFormat === 'csv' ? 'csv' : 'xlsx',
    pageSize: PAGE_SIZES.includes(Number(input.pageSize))
      ? Number(input.pageSize)
      : DEFAULT_PREFERENCES.pageSize,
    notifyOnComplete: input.notifyOnComplete === true,
  }
}

export function getPreferences(): Preferences {
  const raw = readRaw()
  if (cached && cached.raw === raw) return cached.value
  let parsed: Partial<Preferences> = {}
  try {
    parsed = raw ? (JSON.parse(raw) as Partial<Preferences>) : {}
  } catch {
    parsed = {}
  }
  cached = { raw, value: sanitize(parsed) }
  return cached.value
}

export function setPreferences(patch: Partial<Preferences>): void {
  const next = sanitize({ ...getPreferences(), ...patch })
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    cached = { raw: readRaw(), value: next }
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function usePreferences(): [Preferences, typeof setPreferences] {
  return [useSyncExternalStore(subscribe, getPreferences), setPreferences]
}
