interface TradingViewSeries {
  priceScale(): { coordinateToPrice(y: number, firstValue: number): number | null };
  firstValue(): number;
}

interface TradingViewCrosshair {
  visible: boolean;
  pane: object;
  originY(): number;
}

interface TradingViewFormatter {
  format(value: number): string;
  parse(value: string): { res: boolean; value: number };
}

export interface TradingViewChart {
  chartModel(): {
    crosshairSource(): TradingViewCrosshair;
    mainSeries(): TradingViewSeries;
    paneForSource(source: TradingViewSeries): object;
  };
  priceFormatter(): TradingViewFormatter;
}
