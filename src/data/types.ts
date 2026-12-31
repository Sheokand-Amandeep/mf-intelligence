export type SourceScheme = {
  code: string
  name: string
  amc: string
  plan: string
  option: string
  category: string
  asset_class: string
  latest_period?: string
  eligible_ranges?: RangeKey[]
}

export type Holding = {
  isin: string | null
  name: string
  holding_pct: number
  quantity?: number | null
  market_value_crore?: number | null
}

export type HoldingsPayload = {
  amfi_code: string
  scheme_name: string
  as_of: string
  period?: string
  total_aum_crore?: number | null
  holdings: Holding[]
}

export type FundData = {
  scheme: SourceScheme
  periods: string[]
  previous: HoldingsPayload
  latest: HoldingsPayload
  aumCrore?: number
  previousAumCrore?: number
  aumPeriod?: string
}

export type ImfiMeta = {
  repo?: string
  tag?: string
  published_at?: string
  synced_at?: string
  scheme_count?: number
  amc_count?: number
  earliest_period?: string
  latest_period?: string
  period_count?: number
}

export type SavedGroup = {
  name: string
  codes: string[]
}

export type RangeKey = '1M' | '3M' | '6M' | '1Y'

export const RANGE_PERIOD_INDEX: Record<RangeKey, number> = {
  '1M': 1,
  '3M': 3,
  '6M': 6,
  '1Y': 12,
}

export type LoadFundsResult = {
  data: FundData[]
  insufficientNames: string[]
  targetLatestPeriod?: string
  targetPreviousPeriod?: string
}
