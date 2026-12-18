// ── Shared timeframe types ──
// Defined here (not in ticker.ts) to avoid circular dependency:
// ticker.ts → constant.ts → timeframe.ts
// timeframe.ts must not import from ticker.ts or constant.ts.

/**
 * Ordered timeframe codes representing TradingView interval presets.
 * Mirrors the Go backend model in barkat/ticker.go.
 */
export enum TickerTimeframe {
  YR = 'YR',
  SMN = 'SMN',
  TMN = 'TMN',
  MN = 'MN',
  WK = 'WK',
  DL = 'DL',
}

/**
 * Metadata for a single timeframe code: rank/order, TradingView label,
 * toolbar button index, and zone-drawing style prefix.
 */
export type Timeframe = Readonly<{
  code: TickerTimeframe;
  label: string;
  rank: number;
  toolbar: number;
  style: string;
}>;

/**
 * A fixed 4-tuple of timeframe codes derived from the top of the backend
 * ticker timeframe list. Used by chart hotkeys (positions 0-3) and
 * screenshot flows.
 */
export type Sequence = readonly [TickerTimeframe, TickerTimeframe, TickerTimeframe, TickerTimeframe];

/** Automatically derived top timeframe for trend analysis. */
export type TopTimeframe = TickerTimeframe.TMN | TickerTimeframe.SMN;

/**
 * Timeframe-based eligibility snapshot for a single ticker.
 *
 * `activeCodes` holds the backend timeframe codes sorted by catalog order.
 * `reviewExempt` is true when the ticker type is exempt from timeframe
 * review (INDEX/COMPOSITE) and false whenever eligibility is unknown,
 * e.g. after a backend read failure.
 */
export interface TimeframeInfo {
  readonly activeCodes: readonly TickerTimeframe[];
  readonly reviewExempt: boolean;
}

/**
 * TMN-prefixed Sequence (4-tuple) for timeframe hotkeys and screenshot flows.
 * Represents TMN → MN → WK → DL in catalog order.
 * Used when the ticker's allowed timeframes include DL, and as the default
 * fallback when no active timeframes are configured or on backend read failure.
 * Also used as the default timeframe list for NSE tickers when starting tracking.
 */
export const TMN_SEQUENCE: Sequence = [TickerTimeframe.TMN, TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL];

/**
 * SMN-prefixed Sequence (4-tuple) for timeframe hotkeys and screenshot flows.
 * Represents SMN → TMN → MN → WK in catalog order.
 * Used when the ticker's allowed timeframes do not include DL.
 */
export const SMN_SEQUENCE: Sequence = [
  TickerTimeframe.SMN,
  TickerTimeframe.TMN,
  TickerTimeframe.MN,
  TickerTimeframe.WK,
];

/**
 * YR-prefixed Sequence (4-tuple) for timeframe hotkeys and screenshot flows.
 * Represents YR → SMN → TMN → MN in catalog order.
 * Used when the ticker's allowed timeframes do not include WK or DL.
 */
export const YR_SEQUENCE: Sequence = [TickerTimeframe.YR, TickerTimeframe.SMN, TickerTimeframe.TMN, TickerTimeframe.MN];
