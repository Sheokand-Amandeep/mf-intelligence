import type {
  FundData,
  HoldingsPayload,
  ImfiMeta,
  LoadFundsResult,
  SourceScheme,
} from './types'

const IMFI_API = (import.meta.env.VITE_IMFI_API || '/api/imfi').replace(/\/+$/, '')
const MAX_STALE_MONTHS = 2

type SchemesResponse = {
  schemes: SourceScheme[]
}

type PeriodPayload = {
  amfi_code: string
  periods: Array<{ as_of: string }>
}

function periodToMonths(period: string): number {
  const [yearStr, monthStr] = period.split('-')
  return Number(yearStr) * 12 + (Number(monthStr) - 1)
}

function monthsToPeriod(totalMonths: number): string {
  const year = Math.floor(totalMonths / 12)
  const month = (totalMonths % 12) + 1
  return `${year}-${String(month).padStart(2, '0')}`
}

function shiftPeriodMonths(period: string, deltaMonths: number): string {
  return monthsToPeriod(periodToMonths(period) + deltaMonths)
}

/**
 * Finds the closest disclosure period released on or before `targetPeriod`,
 * provided it is not older than `MAX_STALE_MONTHS` before `targetPeriod`.
 */
function findClosestPeriodOnOrBefore(
  sortedDescPeriods: string[],
  targetPeriod: string,
  maxStaleMonths: number = MAX_STALE_MONTHS,
): string | null {
  const targetMonths = periodToMonths(targetPeriod)
  for (const period of sortedDescPeriods) {
    const pMonths = periodToMonths(period)
    if (pMonths <= targetMonths) {
      return targetMonths - pMonths <= maxStaleMonths ? period : null
    }
  }
  return null
}

async function imfi<T>(path: string): Promise<T> {
  const response = await fetch(`${IMFI_API}${path}`)
  if (!response.ok) {
    throw new Error(`IMFI backend request failed (${response.status}). Make sure server.py is running.`)
  }
  return response.json() as Promise<T>
}

export async function fetchImfiMeta(): Promise<ImfiMeta> {
  return imfi<ImfiMeta>('/meta')
}

export async function fetchSchemeCatalog(): Promise<SourceScheme[]> {
  const payload = await imfi<SchemesResponse>('/schemes')
  return payload.schemes
}

export async function fetchFundsForPeriod(
  schemes: SourceScheme[],
  periodIndex: number,
  anchorLatestPeriod?: string,
): Promise<LoadFundsResult> {
  // 1. Fetch available periods for every selected scheme first so all funds
  //    are aligned to the exact same target calendar window.
  const schemePeriods = await Promise.all(
    schemes.map(async (scheme) => {
      const periodPayload = await imfi<PeriodPayload>(`/periods/${scheme.code}`)
      const periods = periodPayload.periods.map((period) => period.as_of).sort().reverse()
      return { scheme, periods }
    }),
  )

  const latestFromSelection = schemePeriods
    .map((item) => item.periods[0])
    .filter((period): period is string => Boolean(period))
    .sort()
    .reverse()[0]

  const targetLatestPeriod = anchorLatestPeriod || latestFromSelection
  if (!targetLatestPeriod) {
    return {
      data: [],
      insufficientNames: schemes.map((scheme) => scheme.name),
    }
  }

  const targetPreviousPeriod = shiftPeriodMonths(targetLatestPeriod, -periodIndex)

  const data: FundData[] = []
  const insufficientNames: string[] = []

  // 2. For each fund, pick the closest disclosure released on or before
  //    targetLatestPeriod and targetPreviousPeriod (rejecting stale/discontinued funds).
  for (const { scheme, periods } of schemePeriods) {
    const latestPeriod = findClosestPeriodOnOrBefore(periods, targetLatestPeriod)
    const previousPeriod = findClosestPeriodOnOrBefore(periods, targetPreviousPeriod)

    if (!latestPeriod || !previousPeriod || latestPeriod === previousPeriod) {
      insufficientNames.push(scheme.name)
      continue
    }

    const [latest, previous] = await Promise.all([
      imfi<HoldingsPayload>(`/holdings/${scheme.code}?as_of=${encodeURIComponent(latestPeriod)}`),
      imfi<HoldingsPayload>(`/holdings/${scheme.code}?as_of=${encodeURIComponent(previousPeriod)}`),
    ])

    data.push({
      scheme,
      periods,
      previous,
      latest,
      aumCrore: typeof latest.total_aum_crore === 'number' ? latest.total_aum_crore : undefined,
      previousAumCrore: typeof previous.total_aum_crore === 'number' ? previous.total_aum_crore : undefined,
      aumPeriod: latest.as_of,
    })
  }

  return {
    data,
    insufficientNames,
    targetLatestPeriod,
    targetPreviousPeriod,
  }
}
