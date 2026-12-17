// ── Price Action Types ──
// Typed foundations for zone and horizontal-line reading from the chart.

import { TickerTimeframe } from './timeframe';

/** Base contract for a chart price-action element bound to a timeframe. */
export interface PriceAction {
  readonly id: string;
  readonly timeframe: TickerTimeframe;
}

/** A demand (DZ) or supply (SZ) zone between proximal and distal prices. */
export interface Zone extends PriceAction {
  readonly type: 'DZ' | 'SZ';
  readonly proximal: number;
  readonly distal: number;
}

/** A horizontal line at a fixed price with associated text. */
export interface HorizontalLine extends PriceAction {
  readonly price: number;
  readonly text: string;
}
