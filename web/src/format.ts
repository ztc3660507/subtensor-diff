import { RAO_PER_TOKEN, UNIT_MAX } from '../../src/core/model.ts'
import type { ScoreMetric } from '../../src/core/model.ts'

const numbers = new Intl.NumberFormat('en-US')
const times = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
export const whole = (n: number) => numbers.format(n)
export const utc = (iso: string) => times.format(new Date(iso)) + ' UTC'
export const compactKey = (hash: string) => hash.slice(0, 8) + '…' + hash.slice(-6)
export const tone = (n: number | string | null) => Number(n) > 0 ? 'positive' : Number(n) < 0 ? 'negative' : 'muted'

export function signed(value: number, digits = 2) {
  if (value === 0) return (0).toFixed(digits)
  const sign = value > 0 ? '+' : '−'
  const magnitude = Math.abs(value)
  const unit = 10 ** -digits
  return sign + (magnitude < unit ? '<' + unit.toFixed(digits) : magnitude.toFixed(digits))
}

export function tokenValue(rao: string | number, maxDigits = 4) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDigits }).format(Number(rao) / RAO_PER_TOKEN)
}

export function tokenDelta(rao: string | number, maxDigits = 4) {
  const value = Number(rao) / RAO_PER_TOKEN
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  const abs = Math.abs(value)
  return sign + (abs && abs < 10 ** -maxDigits ? '<' + (10 ** -maxDigits).toFixed(maxDigits) : tokenValue(Math.abs(Number(rao)), maxDigits))
}

export function metricValue(metric: ScoreMetric, value: number | string | null): string {
  if (value === null) return '—'
  if (metric === 'rank') return '#' + value
  if (metric === 'emission') return tokenValue(value)
  return (Number(value) / UNIT_MAX * 100).toFixed(2) + '%'
}

export function metricDelta(metric: ScoreMetric, delta: number | string | null): string {
  if (delta === null) return '—'
  if (metric === 'rank') return signed(Number(delta), 0)
  if (metric === 'emission') return tokenDelta(delta)
  return signed(Number(delta) / UNIT_MAX * 100) + ' pp'
}
