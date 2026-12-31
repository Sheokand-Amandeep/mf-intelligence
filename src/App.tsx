import { useEffect, useMemo, useRef, useState } from 'react'
import { LongPressHelp } from './components/LongPressHelp'
import { fetchFundsForPeriod, fetchImfiMeta, fetchSchemeCatalog } from './data/imfiAdapter'
import type { HelpTopicId } from './data/glossary'
import {
  RANGE_PERIOD_INDEX,
  type FundData,
  type Holding,
  type ImfiMeta,
  type RangeKey,
  type SavedGroup,
  type SourceScheme,
} from './data/types'
import './App.css'

type StockSortKey =
  | 'latestRank'
  | 'rankChange'
  | 'name'
  | 'breadth'
  | 'quantityChange'
  | 'estimatedMoneyChangeCrore'
  | 'latestGroupAumPct'
  | 'groupAumPctChange'

type SortDirection = 'asc' | 'desc'

type SignalFilter =
  | 'all'
  | 'breakouts'
  | 'new'
  | 'exits'
  | 'broad-buy'
  | 'broad-sell'

type FundStockBreakdown = {
  schemeCode: string
  schemeName: string
  amc: string
  previousAsOf: string
  latestAsOf: string
  previousQuantity: number | null
  latestQuantity: number | null
  quantityChange: number | null
  previousValueCrore: number | null
  latestValueCrore: number | null
  valueChangeCrore: number | null
  previousWeightPct: number
  latestWeightPct: number
  weightChangePct: number
  status: 'new' | 'exit' | 'bought' | 'sold' | 'unchanged'
}

type StockRow = {
  key: string
  name: string
  isin: string | null
  quantityChange: number
  knownQuantityChange: boolean
  netBuyFunds: number
  netSellFunds: number
  latestFundCount: number
  previousFundCount: number
  estimatedMoneyChangeCrore: number
  latestStockValueCrore: number
  previousStockValueCrore: number
  hasAumCoverage: boolean
  latestGroupAumPct: number | null
  previousGroupAumPct: number | null
  groupAumPctChange: number | null
  latestRank: number | null
  previousRank: number | null
  rankChange: number | null
  isNew: boolean
  isExit: boolean
  isBreakout: boolean
  isBroadBuy: boolean
  isBroadSell: boolean
  fundBreakdown: FundStockBreakdown[]
}

const SORT_OPTIONS: Array<{ value: StockSortKey; label: string }> = [
  { value: 'rankChange', label: 'Rank jump' },
  { value: 'latestRank', label: 'Current rank' },
  { value: 'name', label: 'Stock name' },
  { value: 'breadth', label: 'Fund breadth' },
  { value: 'quantityChange', label: 'Quantity change' },
  { value: 'estimatedMoneyChangeCrore', label: 'Value change' },
  { value: 'latestGroupAumPct', label: 'Current weight' },
  { value: 'groupAumPctChange', label: 'Weight change' },
]

function holdingKey(holding: Holding) {
  return holding.isin || `name:${holding.name}`
}

function formatQuantity(value: number) {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(value))
}

function formatCompactCrore(value: number) {
  const abs = Math.abs(value)
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })}k Cr`
  }
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`
}

function normalizedOption(option: string) {
  const value = option.toLowerCase()
  if (value.startsWith('idcw')) return 'IDCW'
  if (value.startsWith('growth')) return 'Growth'
  return option
}

function shiftPeriodMonths(period: string, deltaMonths: number): string {
  const [yearStr, monthStr] = period.split('-')
  const total = Number(yearStr) * 12 + (Number(monthStr) - 1) + deltaMonths
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  return `${year}-${String(month).padStart(2, '0')}`
}

function isSchemeEligibleForRange(
  scheme: SourceScheme,
  targetRange: RangeKey,
  cutoff: string | null,
): boolean {
  if (scheme.eligible_ranges) {
    return scheme.eligible_ranges.includes(targetRange)
  }
  if (!cutoff) return true
  return Boolean(scheme.latest_period && scheme.latest_period >= cutoff)
}

function App() {
  const [catalog, setCatalog] = useState<SourceScheme[]>([])
  const [meta, setMeta] = useState<ImfiMeta | null>(null)
  const [query, setQuery] = useState('')
  const [amcFilter, setAmcFilter] = useState('')
  const [planFilter, setPlanFilter] = useState('')
  const [optionFilter, setOptionFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [assetFilter, setAssetFilter] = useState('')
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')
  const [activeGroupName, setActiveGroupName] = useState<string | null>(null)
  const [savedGroups, setSavedGroups] = useState<SavedGroup[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('mf-groups') || '[]') as SavedGroup[]
    } catch {
      return []
    }
  })
  const [range, setRange] = useState<RangeKey>('1M')
  const [fundData, setFundData] = useState<FundData[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(true)
  const [loadingFunds, setLoadingFunds] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showStockFilter, setShowStockFilter] = useState(false)
  const [stockQuery, setStockQuery] = useState('')
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('all')
  const [sortKey, setSortKey] = useState<StockSortKey | null>(null)
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [selectedStockKey, setSelectedStockKey] = useState<string | null>(null)
  const stockFilterInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetchImfiMeta().then(setMeta).catch(() => {})
    fetchSchemeCatalog()
      .then((schemes) => setCatalog(schemes))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load schemes'))
      .finally(() => setLoadingCatalog(false))
  }, [])

  const anchorPeriod = useMemo(() => {
    if (meta?.latest_period) return meta.latest_period
    return catalog
      .map((item) => item.latest_period)
      .filter((period): period is string => Boolean(period))
      .sort()
      .reverse()[0]
  }, [meta?.latest_period, catalog])

  const periodCutoff = useMemo(() => {
    if (!anchorPeriod) return null
    return shiftPeriodMonths(anchorPeriod, -RANGE_PERIOD_INDEX[range])
  }, [anchorPeriod, range])

  const eligibleCatalog = useMemo(() => {
    return catalog.filter((scheme) => isSchemeEligibleForRange(scheme, range, periodCutoff))
  }, [catalog, range, periodCutoff])

  const amcs = useMemo(() => [...new Set(eligibleCatalog.map((item) => item.amc))].sort(), [eligibleCatalog])
  const plans = useMemo(() => [...new Set(eligibleCatalog.map((item) => item.plan).filter(Boolean))].sort(), [eligibleCatalog])
  const options = useMemo(
    () => [...new Set(eligibleCatalog.map((item) => normalizedOption(item.option)).filter(Boolean))].sort(),
    [eligibleCatalog],
  )
  const categories = useMemo(() => [...new Set(eligibleCatalog.map((item) => item.category))].sort(), [eligibleCatalog])
  const assets = useMemo(() => [...new Set(eligibleCatalog.map((item) => item.asset_class))].sort(), [eligibleCatalog])

  const allMatches = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return eligibleCatalog.filter(
      (scheme) =>
        (!amcFilter || scheme.amc === amcFilter) &&
        (!planFilter || scheme.plan === planFilter) &&
        (!optionFilter || normalizedOption(scheme.option) === optionFilter) &&
        (!categoryFilter || scheme.category === categoryFilter) &&
        (!assetFilter || scheme.asset_class === assetFilter) &&
        (!normalized || `${scheme.name} ${scheme.amc} ${scheme.code}`.toLowerCase().includes(normalized)),
    )
  }, [eligibleCatalog, query, amcFilter, planFilter, optionFilter, categoryFilter, assetFilter])

  const matches = useMemo(() => allMatches.slice(0, 60), [allMatches])

  function handleRangeChange(nextRange: RangeKey) {
    setRange(nextRange)
    const nextCutoff = anchorPeriod ? shiftPeriodMonths(anchorPeriod, -RANGE_PERIOD_INDEX[nextRange]) : null
    const allowedCodes = new Set(
      catalog
        .filter((scheme) => isSchemeEligibleForRange(scheme, nextRange, nextCutoff))
        .map((scheme) => scheme.code),
    )
    setSelectedCodes((current) => {
      const kept = current.filter((code) => allowedCodes.has(code))
      const removed = current.length - kept.length
      if (removed > 0) {
        setNotice(`${removed} selected fund(s) were removed because they lack comparable disclosures for ${nextRange}.`)
      }
      return kept
    })
  }

  function toggleScheme(code: string) {
    setSelectedCodes((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code],
    )
  }

  function selectAllMatches() {
    setSelectedCodes((current) => {
      const matchedCodes = allMatches.map((scheme) => scheme.code)
      return [...new Set([...current, ...matchedCodes])]
    })
  }

  function clearSelection() {
    setSelectedCodes([])
  }

  function handleSort(column: StockSortKey) {
    if (sortKey === column) {
      setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(column)
      setSortDirection('desc')
    }
  }

  function toggleStockFilter() {
    setShowStockFilter((open) => {
      const next = !open
      if (next) {
        requestAnimationFrame(() => stockFilterInputRef.current?.focus())
      }
      return next
    })
  }

  function sortIndicator(column: StockSortKey) {
    if (sortKey !== column) return '↕'
    return sortDirection === 'desc' ? '↓' : '↑'
  }

  function ariaSort(column: StockSortKey): 'ascending' | 'descending' | 'none' {
    if (sortKey !== column) return 'none'
    return sortDirection === 'asc' ? 'ascending' : 'descending'
  }

  function saveGroup() {
    const name = groupName.trim()
    if (!name || selectedCodes.length === 0) {
      setNotice('Enter a group name and select at least one mutual fund.')
      return
    }
    const exists = savedGroups.some((group) => group.name === name)
    const groups = exists
      ? savedGroups.map((group) => (group.name === name ? { name, codes: selectedCodes } : group))
      : [...savedGroups, { name, codes: selectedCodes }]
    setSavedGroups(groups)
    setActiveGroupName(name)
    localStorage.setItem('mf-groups', JSON.stringify(groups))
    setNotice(`Group "${name}" ${exists ? 'updated' : 'saved'} on this device.`)
  }

  function loadGroup(group: SavedGroup) {
    setGroupName(group.name)
    setActiveGroupName(group.name)
    const eligibleCodes = new Set(eligibleCatalog.map((scheme) => scheme.code))
    const kept = group.codes.filter((code) => eligibleCodes.has(code))
    const skipped = group.codes.length - kept.length
    setSelectedCodes(kept)
    setNotice(
      skipped > 0
        ? `Loaded group "${group.name}" (${skipped} fund(s) omitted because they lack comparable disclosures for ${range}).`
        : `Loaded group "${group.name}".`,
    )
  }

  function deleteGroup(name: string) {
    const groups = savedGroups.filter((group) => group.name !== name)
    setSavedGroups(groups)
    if (activeGroupName === name) {
      setActiveGroupName(null)
    }
    localStorage.setItem('mf-groups', JSON.stringify(groups))
    setNotice(`Deleted group "${name}".`)
  }

  async function loadSelectedFunds() {
    if (selectedCodes.length === 0) return
    setLoadingFunds(true)
    setError('')
    setNotice('')
    try {
      const periodIndex = RANGE_PERIOD_INDEX[range]
      const selectedSchemes = selectedCodes
        .map((code) => catalog.find((item) => item.code === code))
        .filter((scheme): scheme is SourceScheme => Boolean(scheme))

      const { data, insufficientNames, targetLatestPeriod, targetPreviousPeriod } =
        await fetchFundsForPeriod(selectedSchemes, periodIndex, meta?.latest_period)
      setFundData(data)
      setSignalFilter('all')
      setSortKey(null)
      setSortDirection('desc')
      setSelectedStockKey(null)
      if (insufficientNames.length) {
        const windowLabel = targetPreviousPeriod && targetLatestPeriod
          ? `${targetPreviousPeriod} → ${targetLatestPeriod}`
          : range
        setNotice(
          `${insufficientNames.length} fund(s) were skipped because they do not have disclosures within 2 months of ${windowLabel} (e.g. legacy or renamed schemes).`,
        )
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load fund holdings')
    } finally {
      setLoadingFunds(false)
    }
  }

  const periodAlignment = useMemo(() => {
    const pairs = [...new Set(fundData.map((fund) => `${fund.previous.as_of} → ${fund.latest.as_of}`))]
    return {
      isAligned: pairs.length <= 1,
      pairs,
    }
  }, [fundData])

  const stockRows = useMemo<StockRow[]>(() => {
    const rows = new Map<string, {
      name: string
      isin: string | null
      quantityChange: number
      knownQuantityChange: boolean
      latestQuantity: number
      previousQuantity: number
      netBuyFunds: number
      netSellFunds: number
      latestFundCount: number
      previousFundCount: number
      estimatedMoneyChangeCrore: number
      latestStockValueCrore: number
      previousStockValueCrore: number
      hasAumCoverage: boolean
      fundBreakdown: FundStockBreakdown[]
    }>()

    for (const fund of fundData) {
      const previous = new Map(fund.previous.holdings.map((holding) => [holdingKey(holding), holding]))
      const latest = new Map(fund.latest.holdings.map((holding) => [holdingKey(holding), holding]))

      for (const key of new Set([...previous.keys(), ...latest.keys()])) {
        const oldHolding = previous.get(key)
        const newHolding = latest.get(key)
        const oldQuantity = oldHolding?.quantity
        const newQuantity = newHolding?.quantity
        const row = rows.get(key) || {
          name: newHolding?.name || oldHolding?.name || key,
          isin: newHolding?.isin || oldHolding?.isin || null,
          quantityChange: 0,
          knownQuantityChange: true,
          latestQuantity: 0,
          previousQuantity: 0,
          netBuyFunds: 0,
          netSellFunds: 0,
          latestFundCount: 0,
          previousFundCount: 0,
          estimatedMoneyChangeCrore: 0,
          latestStockValueCrore: 0,
          previousStockValueCrore: 0,
          hasAumCoverage: false,
          fundBreakdown: [],
        }

        if (typeof oldQuantity === 'number') row.previousQuantity += oldQuantity
        if (typeof newQuantity === 'number') row.latestQuantity += newQuantity

        if (typeof oldQuantity === 'number' && typeof newQuantity === 'number') {
          const delta = newQuantity - oldQuantity
          row.quantityChange += delta
          if (delta > 0) row.netBuyFunds += 1
          if (delta < 0) row.netSellFunds += 1
        } else if (typeof oldQuantity === 'number' && !newHolding) {
          row.quantityChange -= oldQuantity
          row.netSellFunds += 1
        } else if (typeof newQuantity === 'number' && !oldHolding) {
          row.quantityChange += newQuantity
          row.netBuyFunds += 1
        } else {
          row.knownQuantityChange = false
        }

        const latestValue = typeof newHolding?.market_value_crore === 'number'
          ? newHolding.market_value_crore
          : typeof fund.aumCrore === 'number'
            ? (fund.aumCrore * (newHolding?.holding_pct ?? 0)) / 100
            : null
        const previousValue = typeof oldHolding?.market_value_crore === 'number'
          ? oldHolding.market_value_crore
          : typeof (fund.previousAumCrore ?? fund.aumCrore) === 'number'
            ? ((fund.previousAumCrore ?? fund.aumCrore)! * (oldHolding?.holding_pct ?? 0)) / 100
            : null

        if (latestValue !== null || previousValue !== null) {
          const lv = latestValue ?? 0
          const pv = previousValue ?? 0
          row.estimatedMoneyChangeCrore += lv - pv
          row.latestStockValueCrore += lv
          row.previousStockValueCrore += pv
          row.hasAumCoverage = true
        }

        const prevQty = typeof oldQuantity === 'number' ? oldQuantity : null
        const latestQty = typeof newQuantity === 'number' ? newQuantity : null
        const qtyDelta = prevQty !== null && latestQty !== null
          ? latestQty - prevQty
          : prevQty !== null && !newHolding
            ? -prevQty
            : latestQty !== null && !oldHolding
              ? latestQty
              : null
        const valDelta = latestValue !== null || previousValue !== null
          ? (latestValue ?? 0) - (previousValue ?? 0)
          : null
        const prevWeightPct = oldHolding?.holding_pct ?? 0
        const latestWeightPct = newHolding?.holding_pct ?? 0
        const status: FundStockBreakdown['status'] = !oldHolding && newHolding
          ? 'new'
          : oldHolding && !newHolding
            ? 'exit'
            : qtyDelta !== null && qtyDelta > 0
              ? 'bought'
              : qtyDelta !== null && qtyDelta < 0
                ? 'sold'
                : 'unchanged'

        row.fundBreakdown.push({
          schemeCode: fund.scheme.code,
          schemeName: fund.scheme.name,
          amc: fund.scheme.amc,
          previousAsOf: fund.previous.as_of,
          latestAsOf: fund.latest.as_of,
          previousQuantity: prevQty,
          latestQuantity: latestQty,
          quantityChange: qtyDelta,
          previousValueCrore: previousValue,
          latestValueCrore: latestValue,
          valueChangeCrore: valDelta,
          previousWeightPct: prevWeightPct,
          latestWeightPct,
          weightChangePct: latestWeightPct - prevWeightPct,
          status,
        })

        if (oldHolding) row.previousFundCount += 1
        if (newHolding) row.latestFundCount += 1
        rows.set(key, row)
      }
    }

    const latestAumDenominator = fundData.reduce(
      (sum, fund) => sum + (typeof fund.aumCrore === 'number' ? fund.aumCrore : 0),
      0,
    )
    const previousAumDenominator = fundData.reduce(
      (sum, fund) => sum + (typeof (fund.previousAumCrore ?? fund.aumCrore) === 'number' ? (fund.previousAumCrore ?? fund.aumCrore)! : 0),
      0,
    )

    const entries = [...rows.entries()]
    const useValueRanking = latestAumDenominator > 0 || previousAumDenominator > 0

    const latestRanked = entries
      .filter(([, r]) => r.latestFundCount > 0)
      .sort(([, a], [, b]) => {
        const aScore = useValueRanking ? a.latestStockValueCrore : a.latestQuantity
        const bScore = useValueRanking ? b.latestStockValueCrore : b.latestQuantity
        return bScore - aScore
      })
    const latestRankMap = new Map<string, number>()
    latestRanked.forEach(([key], idx) => latestRankMap.set(key, idx + 1))

    const previousRanked = entries
      .filter(([, r]) => r.previousFundCount > 0)
      .sort(([, a], [, b]) => {
        const aScore = useValueRanking ? a.previousStockValueCrore : a.previousQuantity
        const bScore = useValueRanking ? b.previousStockValueCrore : b.previousQuantity
        return bScore - aScore
      })
    const previousRankMap = new Map<string, number>()
    previousRanked.forEach(([key], idx) => previousRankMap.set(key, idx + 1))

    return entries
      .map(([key, row]): StockRow => {
        const latestGroupAumPct = row.hasAumCoverage && latestAumDenominator > 0
          ? (row.latestStockValueCrore / latestAumDenominator) * 100
          : null
        const previousGroupAumPct = row.hasAumCoverage && previousAumDenominator > 0
          ? (row.previousStockValueCrore / previousAumDenominator) * 100
          : null
        const latestRank = latestRankMap.get(key) ?? null
        const previousRank = previousRankMap.get(key) ?? null
        const rankChange = latestRank !== null && previousRank !== null
          ? previousRank - latestRank
          : null
        const isNew = row.previousFundCount === 0 && row.latestFundCount > 0
        const isExit = row.previousFundCount > 0 && row.latestFundCount === 0
        const isBreakout =
          latestRank !== null &&
          latestRank <= 50 &&
          (isNew || (previousRank !== null && previousRank > 100) || (rankChange !== null && rankChange >= 25))
        const isBroadBuy = row.netBuyFunds > row.netSellFunds && row.netBuyFunds >= 2
        const isBroadSell = row.netSellFunds > row.netBuyFunds && row.netSellFunds >= 2

        return {
          key,
          name: row.name,
          isin: row.isin,
          quantityChange: row.quantityChange,
          knownQuantityChange: row.knownQuantityChange,
          netBuyFunds: row.netBuyFunds,
          netSellFunds: row.netSellFunds,
          latestFundCount: row.latestFundCount,
          previousFundCount: row.previousFundCount,
          estimatedMoneyChangeCrore: row.estimatedMoneyChangeCrore,
          latestStockValueCrore: row.latestStockValueCrore,
          previousStockValueCrore: row.previousStockValueCrore,
          hasAumCoverage: row.hasAumCoverage,
          latestGroupAumPct,
          previousGroupAumPct,
          groupAumPctChange: latestGroupAumPct !== null && previousGroupAumPct !== null
            ? latestGroupAumPct - previousGroupAumPct
            : null,
          latestRank,
          previousRank,
          rankChange,
          isNew,
          isExit,
          isBreakout,
          isBroadBuy,
          isBroadSell,
          fundBreakdown: [...row.fundBreakdown].sort(
            (a, b) => Math.abs(b.valueChangeCrore ?? b.quantityChange ?? 0) - Math.abs(a.valueChangeCrore ?? a.quantityChange ?? 0),
          ),
        }
      })
      .sort(
        (a, b) =>
          Math.abs(b.groupAumPctChange ?? b.quantityChange) -
          Math.abs(a.groupAumPctChange ?? a.quantityChange),
      )
  }, [fundData])

  const summary = useMemo(() => {
    let newCount = 0
    let exitCount = 0
    let breakoutCount = 0
    let broadBuyCount = 0
    let broadSellCount = 0
    let heldNowCount = 0
    let biggestJump: StockRow | null = null

    for (const row of stockRows) {
      if (row.latestFundCount > 0) heldNowCount += 1
      if (row.isNew) newCount += 1
      if (row.isExit) exitCount += 1
      if (row.isBreakout) breakoutCount += 1
      if (row.isBroadBuy) broadBuyCount += 1
      if (row.isBroadSell) broadSellCount += 1
      if (row.rankChange !== null && row.rankChange > 0) {
        if (!biggestJump || row.rankChange > (biggestJump.rankChange ?? 0)) {
          biggestJump = row
        }
      }
    }

    return {
      total: stockRows.length,
      heldNowCount,
      newCount,
      exitCount,
      breakoutCount,
      broadBuyCount,
      broadSellCount,
      biggestJump,
    }
  }, [stockRows])

  const filteredAndSortedStockRows = useMemo(() => {
    const normalized = stockQuery.trim().toLowerCase()
    const filtered = stockRows.filter((row) => {
      if (signalFilter === 'breakouts' && !row.isBreakout) return false
      if (signalFilter === 'new' && !row.isNew) return false
      if (signalFilter === 'exits' && !row.isExit) return false
      if (signalFilter === 'broad-buy' && !row.isBroadBuy) return false
      if (signalFilter === 'broad-sell' && !row.isBroadSell) return false
      if (normalized && !`${row.name} ${row.isin || row.key}`.toLowerCase().includes(normalized)) {
        return false
      }
      return true
    })

    if (!sortKey) return filtered

    const dir = sortDirection === 'desc' ? -1 : 1
    return [...filtered].sort((a, b) => {
      if (sortKey === 'name') {
        return a.name.localeCompare(b.name) * dir
      }

      const aVal = sortKey === 'latestRank'
        ? a.latestRank
        : sortKey === 'rankChange'
          ? a.rankChange
          : sortKey === 'breadth'
            ? a.netBuyFunds - a.netSellFunds
            : sortKey === 'quantityChange'
              ? (a.knownQuantityChange ? a.quantityChange : null)
              : sortKey === 'estimatedMoneyChangeCrore'
                ? (a.hasAumCoverage ? a.estimatedMoneyChangeCrore : null)
                : sortKey === 'latestGroupAumPct'
                  ? a.latestGroupAumPct
                  : a.groupAumPctChange

      const bVal = sortKey === 'latestRank'
        ? b.latestRank
        : sortKey === 'rankChange'
          ? b.rankChange
          : sortKey === 'breadth'
            ? b.netBuyFunds - b.netSellFunds
            : sortKey === 'quantityChange'
              ? (b.knownQuantityChange ? b.quantityChange : null)
              : sortKey === 'estimatedMoneyChangeCrore'
                ? (b.hasAumCoverage ? b.estimatedMoneyChangeCrore : null)
                : sortKey === 'latestGroupAumPct'
                  ? b.latestGroupAumPct
                  : b.groupAumPctChange

      if (aVal === null && bVal === null) return 0
      if (aVal === null) return 1
      if (bVal === null) return -1
      return (aVal - bVal) * dir
    })
  }, [stockRows, stockQuery, signalFilter, sortKey, sortDirection])

  const selectedStockRow = useMemo(
    () => (selectedStockKey ? stockRows.find((row) => row.key === selectedStockKey) ?? null : null),
    [selectedStockKey, stockRows],
  )

  useEffect(() => {
    if (!selectedStockRow) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setSelectedStockKey(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedStockRow])

  function renderMoveBadge(row: StockRow) {
    if (row.isNew) {
      return <span className="move-badge new">NEW</span>
    }
    if (row.isExit) {
      return <span className="move-badge exit">EXIT</span>
    }
    if (row.rankChange !== null && row.rankChange > 0) {
      return <span className="move-badge up">▲ +{row.rankChange}</span>
    }
    if (row.rankChange !== null && row.rankChange < 0) {
      return <span className="move-badge down">▼ {row.rankChange}</span>
    }
    return <span className="move-badge flat">—</span>
  }

  function renderBreadth(row: StockRow) {
    const totalActive = row.netBuyFunds + row.netSellFunds
    const buyPct = totalActive > 0 ? (row.netBuyFunds / totalActive) * 100 : 0
    return (
      <div className="breadth-cell">
        <div className="breadth-counts">
          <span className="buy-text">{row.netBuyFunds} buy</span>
          <span className="sep">·</span>
          <span className="sell-text">{row.netSellFunds} sell</span>
        </div>
        {totalActive > 0 && (
          <div className="breadth-bar" aria-hidden="true">
            <span className="breadth-buy" style={{ width: `${buyPct}%` }} />
            <span className="breadth-sell" style={{ width: `${100 - buyPct}%` }} />
          </div>
        )}
        <small>Held by {row.latestFundCount} fund(s)</small>
      </div>
    )
  }

  const signalTabs: Array<{ id: SignalFilter; label: string; count: number; help: HelpTopicId; title?: string }> = [
    { id: 'all', label: 'All', count: summary.total, help: 'signal-all' },
    {
      id: 'breakouts',
      label: 'Breakouts',
      count: summary.breakoutCount,
      help: 'signal-breakouts',
      title: 'New in Top 50, entered Top 50 from outside Top 100, or jumped 25+ spots into Top 50',
    },
    { id: 'new', label: 'New entries', count: summary.newCount, help: 'signal-new' },
    { id: 'exits', label: 'Exits', count: summary.exitCount, help: 'signal-exits' },
    { id: 'broad-buy', label: 'Broad buying', count: summary.broadBuyCount, help: 'signal-broad-buy', title: '2+ funds buying and more buyers than sellers' },
    { id: 'broad-sell', label: 'Broad selling', count: summary.broadSellCount, help: 'signal-broad-sell', title: '2+ funds selling and more sellers than buyers' },
  ]

  return (
    <main>
      <header className="app-header">
        <div>
          <p className="eyebrow">MF Intelligence</p>
          <h1>Spot unusual stock moves across a fund group</h1>
          <p className="subtitle">Compare consolidated holdings, rank jumps, and fund-by-fund activity.</p>
          <p className="help-tip">Tip: press and hold any UI label or button for a quick explanation.</p>
        </div>
        <span className="source">
          {meta?.tag ? `IMFI · ${meta.tag}${meta.latest_period ? ` · ${meta.latest_period}` : ''}` : 'IMFI · Verified SQLite'}
        </span>
      </header>

      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="notice">{notice}</div>}

      <section className="panel">
        <div className="section-title" data-help="comparison-period">
          <span className="step-pill">1</span>
          <h2>Choose comparison period</h2>
        </div>
        <div className="range-row">
          <div className="range-picker">
            {(['1M', '3M', '6M', '1Y'] as RangeKey[]).map((option) => (
              <button
                type="button"
                key={option}
                data-help="comparison-period"
                className={range === option ? 'range active' : 'range'}
                onClick={() => handleRangeChange(option)}
              >
                {option}
              </button>
            ))}
          </div>
          {periodCutoff && anchorPeriod && (
            <span className="period-window-badge">
              Window: {periodCutoff} → {anchorPeriod} · {eligibleCatalog.length} fund(s) eligible
            </span>
          )}
        </div>
        <p className="hint period-hint">
          Only active schemes with at least one disclosure in the last 15 months are loaded. Selecting a period below filters the fund list to schemes with a disclosure in that window.
        </p>
      </section>

      <section className="panel">
        <div className="section-title" data-help="fund-group">
          <span className="step-pill">2</span>
          <h2>Build a fund group</h2>
        </div>
        <p className="hint">Filter the eligible schemes for {range}, select funds, and optionally save the selection as a named group on this device.</p>

        <div className="filters">
          <input data-help="search-fund" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search fund, AMC or code" disabled={loadingCatalog} />
          <select data-help="amc" value={amcFilter} onChange={(event) => setAmcFilter(event.target.value)}>
            <option value="">All AMCs</option>
            {amcs.map((amc) => <option key={amc}>{amc}</option>)}
          </select>
          <select data-help="plan" value={planFilter} onChange={(event) => setPlanFilter(event.target.value)}>
            <option value="">All plans</option>
            {plans.map((plan) => <option key={plan}>{plan}</option>)}
          </select>
          <select data-help="option" value={optionFilter} onChange={(event) => setOptionFilter(event.target.value)}>
            <option value="">All options</option>
            {options.map((option) => <option key={option}>{option}</option>)}
          </select>
          <select data-help="category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((category) => <option key={category}>{category}</option>)}
          </select>
          <select data-help="asset-class" value={assetFilter} onChange={(event) => setAssetFilter(event.target.value)}>
            <option value="">All asset classes</option>
            {assets.map((asset) => <option key={asset}>{asset}</option>)}
          </select>
        </div>

        <div className="scheme-list">
          {matches.map((scheme) => (
            <button
              type="button"
              key={scheme.code}
              className={selectedCodes.includes(scheme.code) ? 'scheme selected' : 'scheme'}
              onClick={() => toggleScheme(scheme.code)}
            >
              <strong>{scheme.name}</strong>
              <span>{scheme.amc} · {scheme.code}{scheme.latest_period ? ` · latest ${scheme.latest_period}` : ''}</span>
            </button>
          ))}
          {matches.length === 0 && !loadingCatalog && <p className="empty-hint">No funds match these filters for {range}.</p>}
          {loadingCatalog && <p className="empty-hint">Loading scheme catalog...</p>}
        </div>

        <div className="selection-actions">
          <button type="button" data-help="select-all" onClick={selectAllMatches} disabled={allMatches.length === 0}>
            Select all {allMatches.length} matched
          </button>
          <button type="button" className="ghost" data-help="clear-selection" onClick={clearSelection} disabled={selectedCodes.length === 0}>
            Clear selection
          </button>
          {allMatches.length > matches.length && (
            <span>Showing first {matches.length} of {allMatches.length} matches</span>
          )}
        </div>

        <div className="group-actions">
          <input value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="Group name, e.g. my_top_ten" />
          <button type="button" data-help="save-group" onClick={saveGroup} disabled={selectedCodes.length === 0 || !groupName.trim()}>
            {savedGroups.some((group) => group.name === groupName.trim()) ? 'Update group' : 'Save group'}
          </button>
          <span className="selected-count"><strong>{selectedCodes.length}</strong> fund(s) selected</span>
        </div>

        {savedGroups.length > 0 && (
          <div className="saved-groups">
            <b data-help="saved-groups">Saved groups:</b>
            <div className="saved-group-list">
              {savedGroups.map((group) => {
                const isActive = activeGroupName === group.name
                return (
                  <div key={group.name} className={isActive ? 'saved-group-chip active' : 'saved-group-chip'}>
                    <button
                      type="button"
                      className="saved-group-load"
                      onClick={() => loadGroup(group)}
                      title={`Load ${group.name} (${group.codes.length} funds)`}
                    >
                      <span className="saved-group-name">{group.name}</span>
                      <span className="pill-count">{group.codes.length}</span>
                    </button>
                    <button
                      type="button"
                      className="saved-group-delete"
                      onClick={() => deleteGroup(group.name)}
                      aria-label={`Delete group ${group.name}`}
                      title={`Delete ${group.name}`}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <div className="analyze-bar">
          <button
            type="button"
            className="primary"
            data-help="analyze-funds"
            onClick={loadSelectedFunds}
            disabled={selectedCodes.length === 0 || loadingFunds}
          >
            {loadingFunds ? 'Loading holdings...' : `Analyze ${selectedCodes.length} fund(s)`}
          </button>
        </div>
      </section>

      {fundData.length > 0 && (
        <section className="panel results-panel">
          <div className="panel-header">
            <div>
              <div className="section-title">
                <span className="step-pill">3</span>
                <h2>Consolidated stock change</h2>
              </div>
              <p className="hint">
                {fundData.length} fund(s) compared
                {periodAlignment.isAligned
                  ? ` from ${fundData[0].previous.as_of} to ${fundData[0].latest.as_of}`
                  : ' across multiple reporting dates'}.
                {' '}Click any stock name to inspect the breakdown by mutual fund.
              </p>
            </div>
            <button
              type="button"
              data-help="filter-button"
              className={showStockFilter || stockQuery ? 'filter-toggle active' : 'filter-toggle'}
              aria-expanded={showStockFilter}
              onClick={toggleStockFilter}
            >
              {stockQuery.trim() ? 'Filter (active)' : 'Filter'}
            </button>
          </div>

          {!periodAlignment.isAligned && (
            <div className="notice compact">
              <strong>Mixed reporting dates:</strong> {periodAlignment.pairs.join(' · ')}. Rankings compare each fund&rsquo;s own period pair.
            </div>
          )}

          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label" data-help="kpi-total">Stocks analyzed</span>
              <strong className="kpi-value">{summary.total}</strong>
              <span className="kpi-sub">{summary.heldNowCount} currently held</span>
            </div>
            <div className="kpi-card accent-green">
              <span className="kpi-label" data-help="kpi-new">New entries</span>
              <strong className="kpi-value">{summary.newCount}</strong>
              <span className="kpi-sub">Added from zero</span>
            </div>
            <div className="kpi-card accent-red">
              <span className="kpi-label" data-help="kpi-exits">Exits</span>
              <strong className="kpi-value">{summary.exitCount}</strong>
              <span className="kpi-sub">Fully exited</span>
            </div>
            <div className="kpi-card accent-blue">
              <span className="kpi-label" data-help="kpi-biggest-jump">Biggest rank jump</span>
              {summary.biggestJump ? (
                <>
                  <strong className="kpi-value kpi-stock">{summary.biggestJump.name}</strong>
                  <span className="kpi-sub">
                    #{summary.biggestJump.previousRank} → #{summary.biggestJump.latestRank} (▲ +{summary.biggestJump.rankChange})
                  </span>
                </>
              ) : (
                <>
                  <strong className="kpi-value">—</strong>
                  <span className="kpi-sub">No upward rank shift</span>
                </>
              )}
            </div>
          </div>

          <div className="signal-bar" role="tablist" aria-label="Signal filters">
            {signalTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-help={tab.help}
                aria-selected={signalFilter === tab.id}
                title={tab.title}
                className={signalFilter === tab.id ? 'signal-pill active' : 'signal-pill'}
                onClick={() => setSignalFilter(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="pill-count">{tab.count}</span>
              </button>
            ))}
          </div>

          {(showStockFilter || stockQuery) && (
            <div className="stock-filter-bar">
              <input
                ref={stockFilterInputRef}
                type="search"
                value={stockQuery}
                onChange={(event) => setStockQuery(event.target.value)}
                placeholder="Search stock name or ISIN"
                aria-label="Search analysed stocks"
              />
              {stockQuery && (
                <button type="button" onClick={() => setStockQuery('')}>Clear</button>
              )}
              <span>Showing {filteredAndSortedStockRows.length} of {stockRows.length} stock(s)</span>
            </div>
          )}

          <div className="mobile-sort-bar">
            <label htmlFor="mobile-sort" data-help="sort-mobile">Sort by</label>
            <select
              id="mobile-sort"
              value={sortKey ?? ''}
              onChange={(event) => {
                const value = event.target.value as StockSortKey | ''
                if (!value) {
                  setSortKey(null)
                } else {
                  setSortKey(value)
                  setSortDirection('desc')
                }
              }}
            >
              <option value="">Default impact</option>
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            {sortKey && (
              <button
                type="button"
                className="mobile-sort-dir"
                aria-label={sortDirection === 'desc' ? 'Switch to ascending order' : 'Switch to descending order'}
                onClick={() => setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))}
              >
                {sortDirection === 'desc' ? '↓ Desc' : '↑ Asc'}
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th aria-sort={ariaSort('latestRank')}>
                    <button type="button" data-help="col-rank" className={sortKey === 'latestRank' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('latestRank')}>
                      <span>Rank</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('latestRank')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('rankChange')}>
                    <button type="button" data-help="col-move" className={sortKey === 'rankChange' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('rankChange')}>
                      <span>Move</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('rankChange')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('name')}>
                    <button type="button" data-help="col-stock" className={sortKey === 'name' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('name')}>
                      <span>Stock</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('name')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('breadth')}>
                    <button type="button" data-help="col-breadth" className={sortKey === 'breadth' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('breadth')}>
                      <span>Fund breadth</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('breadth')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('quantityChange')}>
                    <button type="button" data-help="col-quantity-change" className={sortKey === 'quantityChange' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('quantityChange')}>
                      <span>Quantity change</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('quantityChange')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('estimatedMoneyChangeCrore')}>
                    <button type="button" data-help="col-value-change" className={sortKey === 'estimatedMoneyChangeCrore' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('estimatedMoneyChangeCrore')}>
                      <span>Value change <small>Reported ₹ Cr</small></span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('estimatedMoneyChangeCrore')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('latestGroupAumPct')}>
                    <button type="button" data-help="col-current-weight" className={sortKey === 'latestGroupAumPct' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('latestGroupAumPct')}>
                      <span>Current weight</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('latestGroupAumPct')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('groupAumPctChange')}>
                    <button type="button" data-help="col-weight-change" className={sortKey === 'groupAumPctChange' ? 'sort-header active' : 'sort-header'} onClick={() => handleSort('groupAumPctChange')}>
                      <span>Weight change</span>
                      <span className="sort-icon" aria-hidden="true">{sortIndicator('groupAumPctChange')}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredAndSortedStockRows.map((row) => (
                  <tr key={row.key} className={row.isBreakout ? 'row-breakout' : ''}>
                    <td data-label="Rank" className="num rank-cell">
                      <strong>{row.latestRank !== null ? `#${row.latestRank}` : '—'}</strong>
                      <small>{row.previousRank !== null ? `was #${row.previousRank}` : 'not held'}</small>
                    </td>
                    <td data-label="Move" className="move-cell">
                      {renderMoveBadge(row)}
                    </td>
                    <td data-label="Stock" className="stock-cell">
                      <div className="stock-title">
                        <button
                          type="button"
                          className="stock-link"
                          onClick={() => setSelectedStockKey(row.key)}
                        >
                          {row.name}
                        </button>
                        {row.isBreakout && <span className="breakout-dot" title="Breakout mover">Breakout</span>}
                      </div>
                      <small>{row.isin || row.key}</small>
                    </td>
                    <td data-label="Fund breadth">
                      {renderBreadth(row)}
                    </td>
                    <td
                      data-label="Quantity change"
                      className={`num ${row.quantityChange > 0 ? 'positive' : row.quantityChange < 0 ? 'negative' : ''}`}
                    >
                      {row.knownQuantityChange
                        ? `${row.quantityChange > 0 ? '+' : ''}${formatQuantity(row.quantityChange)} units`
                        : 'Unavailable'}
                    </td>
                    <td
                      data-label="Value change"
                      className={`num ${row.estimatedMoneyChangeCrore > 0 ? 'positive' : row.estimatedMoneyChangeCrore < 0 ? 'negative' : ''}`}
                    >
                      {row.hasAumCoverage ? formatCompactCrore(row.estimatedMoneyChangeCrore) : 'Unavailable'}
                    </td>
                    <td data-label="Current weight" className="num">
                      {row.latestGroupAumPct === null ? 'Unavailable' : `${row.latestGroupAumPct.toFixed(3)}%`}
                    </td>
                    <td
                      data-label="Weight change"
                      className={`num ${row.groupAumPctChange !== null && row.groupAumPctChange > 0 ? 'positive' : row.groupAumPctChange !== null && row.groupAumPctChange < 0 ? 'negative' : ''}`}
                    >
                      {row.groupAumPctChange === null
                        ? 'Unavailable'
                        : `${row.groupAumPctChange >= 0 ? '+' : ''}${row.groupAumPctChange.toFixed(3)} pp`}
                    </td>
                  </tr>
                ))}
                {filteredAndSortedStockRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="empty-state">
                      No stocks match the current filter.{' '}
                      <button
                        type="button"
                        className="inline-reset"
                        onClick={() => {
                          setStockQuery('')
                          setSignalFilter('all')
                        }}
                      >
                        Reset filters
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {fundData.some((fund) => fund.aumPeriod) && (
            <p className="source-note">
              AUM estimate period(s):{' '}
              {fundData
                .filter((fund) => fund.aumPeriod)
                .map((fund) => `${fund.scheme.name} — ${fund.aumPeriod}`)
                .join('; ')}
            </p>
          )}
          <p className="methodology">
            <strong>Notes:</strong> Data is sourced from official SEBI monthly AMC portfolio disclosures via <code>captn3m0/india-mutual-funds-info</code>.
            Market values and weights use each period&rsquo;s exact reported <code>market_value_lakh</code> (converted to ₹ Cr) and total portfolio value.
            Rank is calculated across the selected fund group by reported stock value (falling back to quantity when value is unavailable).
          </p>
        </section>
      )}
      {selectedStockRow && (
        <div
          className="help-backdrop"
          role="presentation"
          onClick={() => setSelectedStockKey(null)}
        >
          <div
            className="detail-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="detail-header">
              <div>
                <p className="help-eyebrow">Fund-by-fund breakdown</p>
                <h3 id="stock-detail-title">{selectedStockRow.name}</h3>
                <p className="detail-sub">
                  {selectedStockRow.isin || selectedStockRow.key}
                  {selectedStockRow.latestRank !== null ? ` · Rank #${selectedStockRow.latestRank}` : ''}
                  {selectedStockRow.previousRank !== null ? ` (was #${selectedStockRow.previousRank})` : ''}
                </p>
              </div>
              <div className="detail-header-right">
                {renderMoveBadge(selectedStockRow)}
              </div>
            </div>

            <div className="detail-summary">
              <div>
                <span>Quantity change</span>
                <strong className={selectedStockRow.quantityChange > 0 ? 'positive' : selectedStockRow.quantityChange < 0 ? 'negative' : ''}>
                  {selectedStockRow.knownQuantityChange
                    ? `${selectedStockRow.quantityChange > 0 ? '+' : ''}${formatQuantity(selectedStockRow.quantityChange)} units`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                <span>Value change</span>
                <strong className={selectedStockRow.estimatedMoneyChangeCrore > 0 ? 'positive' : selectedStockRow.estimatedMoneyChangeCrore < 0 ? 'negative' : ''}>
                  {selectedStockRow.hasAumCoverage ? formatCompactCrore(selectedStockRow.estimatedMoneyChangeCrore) : 'Unavailable'}
                </strong>
              </div>
              <div>
                <span>Current weight</span>
                <strong>
                  {selectedStockRow.latestGroupAumPct === null ? 'Unavailable' : `${selectedStockRow.latestGroupAumPct.toFixed(3)}%`}
                </strong>
              </div>
              <div>
                <span>Funds</span>
                <strong>{selectedStockRow.netBuyFunds} buy · {selectedStockRow.netSellFunds} sell</strong>
              </div>
            </div>

            <div className="detail-table-wrap">
              <table className="detail-table">
                <thead>
                  <tr>
                    <th>Mutual Fund</th>
                    <th>Status</th>
                    <th>Qty change</th>
                    <th>Value change</th>
                    <th>Fund weight</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedStockRow.fundBreakdown.map((item) => (
                    <tr key={item.schemeCode}>
                      <td data-label="Mutual Fund" className="detail-fund-cell">
                        <strong>{item.schemeName}</strong>
                        <small>{item.amc} · {item.previousAsOf} → {item.latestAsOf}</small>
                      </td>
                      <td data-label="Status">
                        <span className={`status-pill ${item.status}`}>{item.status.toUpperCase()}</span>
                      </td>
                      <td
                        data-label="Qty change"
                        className={`num ${item.quantityChange !== null && item.quantityChange > 0 ? 'positive' : item.quantityChange !== null && item.quantityChange < 0 ? 'negative' : ''}`}
                      >
                        {item.quantityChange !== null
                          ? `${item.quantityChange > 0 ? '+' : ''}${formatQuantity(item.quantityChange)} units`
                          : 'Unavailable'}
                        <small>
                          {item.previousQuantity !== null ? formatQuantity(item.previousQuantity) : '0'}
                          {' → '}
                          {item.latestQuantity !== null ? formatQuantity(item.latestQuantity) : '0'}
                        </small>
                      </td>
                      <td
                        data-label="Value change"
                        className={`num ${item.valueChangeCrore !== null && item.valueChangeCrore > 0 ? 'positive' : item.valueChangeCrore !== null && item.valueChangeCrore < 0 ? 'negative' : ''}`}
                      >
                        {item.valueChangeCrore !== null ? formatCompactCrore(item.valueChangeCrore) : 'Unavailable'}
                      </td>
                      <td data-label="Fund weight" className="num">
                        {item.previousWeightPct.toFixed(2)}% → {item.latestWeightPct.toFixed(2)}%
                        <small className={item.weightChangePct > 0 ? 'positive-text' : item.weightChangePct < 0 ? 'negative-text' : ''}>
                          {item.weightChangePct >= 0 ? '+' : ''}{item.weightChangePct.toFixed(2)} pp
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="help-actions">
              <button
                type="button"
                className="primary help-ok"
                autoFocus
                onClick={() => setSelectedStockKey(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <LongPressHelp />
    </main>
  )
}

export default App
