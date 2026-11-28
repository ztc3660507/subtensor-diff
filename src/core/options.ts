import type { Network } from './model.ts'

export function integer(value: unknown, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new RangeError(label + ' must be a nonnegative whole number.')
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number > max) throw new RangeError(label + ' is out of range.')
  return number
}

export function decimal(value: unknown, label: string): number {
  if (typeof value !== 'string' || !/^\d*\.?\d+$/.test(value)) throw new RangeError(label + ' must be a number.')
  const number = Number(value)
  if (!Number.isFinite(number)) throw new RangeError(label + ' is out of range.')
  return number
}

export function networkName(value: unknown): Network {
  if (value === undefined || value === 'finney') return 'finney'
  if (value === 'testnet') return 'testnet'
  throw new RangeError('Network must be finney or testnet.')
}
