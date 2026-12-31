export type HelpEntry = {
  title: string
  definition: string
  calculation?: string
  example?: string
  note?: string
}

export const HELP_GLOSSARY = {
  'fund-group': {
    title: 'Build a Fund Group',
    definition:
      'A custom basket of mutual fund schemes whose holdings are combined together to spot group-level buying, selling, and rank changes.',
    calculation:
      'Every stock held by any selected fund is merged by ISIN (or security name when ISIN is missing). Individual fund names remain hidden in the final table.',
  },
  'search-fund': {
    title: 'Search Fund, AMC, or Code',
    definition: 'Quickly narrows the mutual fund catalog by matching text inside the scheme name, fund house (AMC), or AMFI code.',
    calculation: 'Case-insensitive substring match: scheme.name + scheme.amc + scheme.code.',
  },
  'amc': {
    title: 'AMC (Asset Management Company)',
    definition: 'The fund house that manages and issues the mutual fund scheme (for example, HDFC, SBI, or ICICI Prudential).',
  },
  'plan': {
    title: 'Plan',
    definition: 'Distinguishes between Direct plans (bought directly from the AMC with lower expense ratios) and Regular plans (bought through a distributor).',
  },
  'option': {
    title: 'Option',
    definition: 'How the mutual fund handles profits: Growth reinvests gains back into the fund, while IDCW (Income Distribution cum Capital Withdrawal) may pay out dividends.',
  },
  'category': {
    title: 'Category',
    definition: 'The SEBI-defined mandate of the fund, such as Large Cap, Mid Cap, Small Cap, Flexi Cap, or Hybrid.',
  },
  'asset-class': {
    title: 'Asset Class',
    definition: 'The broad type of investment the fund focuses on, such as Equity, Debt, Hybrid, or Commodities.',
  },
  'select-all': {
    title: 'Select All Matched',
    definition: 'Adds every mutual fund that currently matches your active search and dropdown filters to your selected group.',
    note: 'If more than 60 funds match, this still selects all matched funds—not just the first 60 displayed.',
  },
  'clear-selection': {
    title: 'Clear Selection',
    definition: 'Removes all currently selected mutual funds from the group builder so you can start fresh.',
  },
  'save-group': {
    title: 'Save Group',
    definition: 'Saves your currently selected fund codes under a custom name inside this browser so you can reload the group later.',
    note: 'Stored locally in your browser (localStorage). It is not synced to other devices yet.',
  },
  'saved-groups': {
    title: 'Saved Groups',
    definition: 'Previously saved fund baskets stored on this device. Click any group pill to load its funds into your selection.',
  },
  'comparison-period': {
    title: 'Comparison Period',
    definition: 'Selects how far back in time to compare each fund’s latest portfolio disclosure against an earlier monthly snapshot. Only schemes with a disclosure in this window are shown below.',
    calculation:
      '1M = 1 month earlier\n3M = 3 months earlier\n6M = 6 months earlier\n1Y = 12 months earlier',
    note: 'The catalog includes only schemes with at least one disclosure in the last 15 months.',
  },
  'analyze-funds': {
    title: 'Analyze Selected Funds',
    definition: 'Fetches the latest and comparison-period portfolio holdings for every selected fund, combines them by stock, and computes ranks, breadth, and changes.',
    note: 'Funds that do not have enough historical periods for the selected range are skipped and reported in a notice.',
  },
  'filter-button': {
    title: 'Filter Stocks',
    definition: 'Opens or closes the search box for the analyzed stock table so you can find a specific stock by company name or ISIN.',
    calculation: 'Case-insensitive substring match against stock.name and stock.isin.',
  },
  'kpi-total': {
    title: 'Stocks Analyzed',
    definition: 'Total number of unique stocks appearing in either the previous period or the latest period across your selected fund group.',
    calculation: 'Count of unique ISINs (or fallback name keys) across previous ∪ latest holdings.',
  },
  'kpi-new': {
    title: 'New Entries',
    definition: 'Stocks that were held by zero funds in the previous period and are now held by at least one fund in the latest period.',
    calculation: 'previousFundCount = 0 AND latestFundCount > 0',
  },
  'kpi-exits': {
    title: 'Exits',
    definition: 'Stocks that were held by at least one fund in the previous period and are now completely absent from all selected funds.',
    calculation: 'previousFundCount > 0 AND latestFundCount = 0',
  },
  'kpi-biggest-jump': {
    title: 'Biggest Rank Jump',
    definition: 'The stock held in both periods that climbed the highest number of positions on the group leaderboard.',
    calculation: 'Max(previousRank − latestRank) among stocks where rankChange > 0.',
    example: 'Moving from #114 to #18 gives a jump of +96 spots.',
  },
  'signal-all': {
    title: 'All Stocks',
    definition: 'Displays every unique stock found across the previous and latest portfolios for your selected funds.',
  },
  'signal-breakouts': {
    title: 'Breakouts',
    definition: 'Highlights unusual rising movers—stocks that rapidly broke into the top of your fund group rather than simply being persistent mega-cap holdings.',
    calculation:
      'latestRank ≤ 50 AND (\n  isNew\n  OR previousRank > 100\n  OR (previousRank − latestRank) ≥ 25\n)',
    example: 'A stock that was #125 (or not held at all) and moved into #28 qualifies as a breakout.',
  },
  'signal-new': {
    title: 'New Entries Filter',
    definition: 'Shows only stocks that entered the fund group from zero holdings in the previous period.',
    calculation: 'previousFundCount = 0 AND latestFundCount > 0',
  },
  'signal-exits': {
    title: 'Exits Filter',
    definition: 'Shows only stocks that were completely exited by all selected funds since the previous period.',
    calculation: 'previousFundCount > 0 AND latestFundCount = 0',
  },
  'signal-broad-buy': {
    title: 'Broad Buying',
    definition: 'Filters for stocks showing consensus accumulation across multiple funds rather than a single fund making a large move.',
    calculation: 'netBuyFunds ≥ 2 AND netBuyFunds > netSellFunds',
  },
  'signal-broad-sell': {
    title: 'Broad Selling',
    definition: 'Filters for stocks showing consensus reduction across multiple funds rather than a single fund trimming its stake.',
    calculation: 'netSellFunds ≥ 2 AND netSellFunds > netBuyFunds',
  },
  'col-rank': {
    title: 'Rank',
    definition: 'The stock’s position within the selected fund group’s combined portfolio, ordered from largest to smallest. Smaller numbers mean a larger combined holding.',
    calculation:
      'All held stocks in a period are sorted by combined estimated value (holding_pct × fund AUM), descending. #1 is the largest holding.\nIf no AUM data is available, ranking falls back to total share quantity.',
    example: '#18 (was #114) means the stock is currently the 18th largest holding in the group.',
  },
  'col-move': {
    title: 'Move',
    definition: 'Shows how the stock’s rank shifted between the previous period and the latest period.',
    calculation:
      'rankChange = previousRank − latestRank\n• Positive (+): climbed up the leaderboard\n• Negative (−): dropped down\n• NEW: not held previously\n• EXIT: no longer held',
    example: 'Moving from #114 to #18 → 114 − 18 = +96 (▲ +96).',
  },
  'col-stock': {
    title: 'Stock',
    definition: 'The company or security name along with its ISIN (International Securities Identification Number), a unique 12-character identifier used to merge holdings accurately across funds.',
  },
  'col-breadth': {
    title: 'Fund Breadth',
    definition: 'Measures how widely funds in your group participated in buying or selling the stock, without revealing individual fund names.',
    calculation:
      '• buy count: funds whose share quantity increased (or newly entered)\n• sell count: funds whose share quantity decreased (or exited)\n• Sort order uses (buy count − sell count).',
    example: '“7 buy · 2 sell” means 7 funds added shares while 2 funds trimmed.',
  },
  'col-quantity-change': {
    title: 'Quantity Change',
    definition: 'The net change in total number of shares held across all selected funds combined. This reflects pure fund activity without stock-price noise.',
    calculation: 'Sum of (latestQuantity − previousQuantity) across all selected funds.',
    note: 'A fund entering adds its full latest quantity; a fund exiting subtracts its full previous quantity.',
  },
  'col-value-change': {
    title: 'Value Change',
    definition: 'The exact reported rupee change (in ₹ Crore) in the combined market value of this stock held by the selected fund group.',
    calculation:
      'For each fund and period:\n  valueCrore = market_value_lakh ÷ 100\n  valueChange = Sum(latestValueCrore − previousValueCrore)',
    note: 'Reported market value reflects both share buying/selling and stock price movement between the two disclosure dates.',
  },
  'col-current-weight': {
    title: 'Current Weight',
    definition: 'What percentage of the selected fund group’s total AUM is currently invested in this stock.',
    calculation: 'latestStockValueCrore ÷ totalGroupAumCrore × 100',
    example: '2.450% means ₹2.45 out of every ₹100 of the group’s AUM is currently in this stock.',
  },
  'col-weight-change': {
    title: 'Weight Change',
    definition: 'How much the stock’s share of the group’s total AUM changed compared to the previous period, measured in percentage points (pp).',
    calculation: 'currentWeight (%) − previousWeight (%)',
    example: 'If weight moved from 2.100% to 2.450%, Weight change is +0.350 pp. For brand-new entries (previous weight = 0%), it equals Current weight.',
  },
  'sort-mobile': {
    title: 'Sort By',
    definition: 'Orders the analyzed stock cards by the selected column. Picking a metric starts in descending order; tap the direction button to flip between descending and ascending.',
  },
} as const satisfies Record<string, HelpEntry>

export type HelpTopicId = keyof typeof HELP_GLOSSARY
