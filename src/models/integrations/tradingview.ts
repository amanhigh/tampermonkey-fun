// ********** Chart contract **********
export interface TvChart {
  chartModel(): {
    crosshairSource(): TvCrosshair;
    mainSeries(): TvViewSeries;
    paneForSource(source: TvViewSeries): object;
  };
  priceFormatter(): TvFormatter;
  symbol(): string;
  getAllShapes(): unknown;
  getShapeById(id: string): unknown;
  createShape(
    point: { time: number; price: number },
    options: { shape: string; text: string; overrides: { textcolor: string } }
  ): Promise<string>;
  getVisibleRange(): { from: number } | null;
  removeEntity(id: string): void;
}

interface TvViewSeries {
  priceScale(): {
    coordinateToPrice(y: number, firstValue: number): number | null;
    priceToCoordinate(price: number, firstValue: number): number | null;
  };
  firstValue(): number;
  bars(): { last(): { value: readonly number[] } | null };
}

interface TvCrosshair {
  visible: boolean;
  pane: object;
  originY(): number;
}

interface TvFormatter {
  format(value: number): string;
  parse(value: string): { res: boolean; value: number };
}

// ********** Cursor context **********
export interface TvCursorContext {
  series: TvViewSeries;
  firstValue: number;
  y: number;
}

// ********** Drawing contracts **********
export interface TvDrawingPoint {
  readonly price: number;
  readonly interval?: string;
}

export interface TvDrawing {
  getPoints(): unknown;
  getNormalizedPoints?(): unknown;
  getProperties(): Record<string, unknown>;
}

// ********** Alert-line snapshots **********
export interface TvAlertLine {
  readonly chart: TvChart;
  readonly symbol: string;
  readonly price: number;
  readonly id?: string;
}
