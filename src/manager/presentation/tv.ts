import { Constants } from '../../models/shared/constant';
import type { HorizontalLine, Zone } from '../../models/barkat/market/price_action';
import { TickerTimeframe } from '../../models/barkat/market/timeframe';
import type {
  TvAlertLine,
  TvChart,
  TvCursorContext,
  TvDrawing,
  TvDrawingPoint,
} from '../../models/integrations/tradingview';
import type { ITimeFrameManager } from '../barkat/market/timeframe';
import { Notifier } from '../../util/notify';
import { IWaitUtil } from '../../util/wait';

const SWIFTKEYS_TITLE_SUFFIX = ' - Barkat';
const ALERT_LINE_HIT_RADIUS = 4;

/**
 * Interface for managing TradingView page interactions and DOM operations
 */
export interface ITradingViewManager {
  /**
   * Retrieves the last traded price from the latest chart bar close
   * @returns The last traded price as a float
   * @throws Error if the latest chart price is missing or invalid
   */
  getLastTradedPrice(): number;
  /**
   * Returns visible endpoint-only Fibonacci zones from the chart.
   * @returns Zones in chart shape order
   * @throws Error if a supported drawing's timeframe cannot be determined
   */
  getZones(): Zone[];
  /**
   * Returns visible horizontal lines from the chart.
   * @returns Horizontal lines in chart shape order
   * @throws Error if a supported drawing's timeframe cannot be determined
   */
  getHorizontalLines(): HorizontalLine[];
  /** Captures the cursor and returns its verified marked line snapshot. */
  createAlertLineAtCursor(): Promise<TvAlertLine | null>;
  /** Finds the unique marked horizontal alert line under the main-chart cursor. */
  getAlertLineAtCursor(): TvAlertLine | null;
  /** Removes the captured line only when its identity and marker remain current. */
  removeAlertLine(line: TvAlertLine): boolean;
  /**
   * Copies the given text to the clipboard and displays a message.
   * @param text The text to be copied to the clipboard
   */
  clipboardCopy(text: string): void;

  /**
   * Toggles the flag and updates watchlist
   */
  toggleFlag(): void;

  /**
   * Closes the text box dialog
   */
  closeTextBox(): void;

  /**
   * Get current state of swift keys
   * @returns true if swift keys are enabled, false otherwise
   */
  isSwiftKeysEnabled(): boolean;

  /**
   * Set swift keys state and toggle title suffix
   * @param enabled true to enable swift keys, false to disable
   * @returns Promise resolving when state change is complete
   */
  setSwiftKeysState(enabled: boolean): Promise<void>;
}

/**
 * Manages TradingView page interactions and DOM operations
 */
export class TradingViewManager implements ITradingViewManager {
  private static readonly ALERT_LINE_MARKER = 'BA:';
  private static readonly TIMEFRAME_BY_COLOR: ReadonlyMap<string, TickerTimeframe> = new Map([
    ['rgba(0, 255, 255, 1)', TickerTimeframe.SMN],
    ['rgba(0, 255, 0, 1)', TickerTimeframe.TMN],
    ['rgba(56, 118, 29, 1)', TickerTimeframe.MN],
    ['rgba(204, 65, 37, 1)', TickerTimeframe.MN],
  ]);
  /**
   * @param waitUtil Manager for DOM operations
   * @param timeFrameManager Manager for resolving chart intervals to timeframes
   */
  constructor(
    private readonly waitUtil: IWaitUtil,
    private readonly timeFrameManager: ITimeFrameManager
  ) {}

  /** @inheritdoc */
  getLastTradedPrice(): number {
    return this.readLastPrice(this.getActiveChart());
  }

  /** @inheritdoc */
  getZones(): Zone[] {
    const chart = this.getActiveChart();
    const ltp = this.readLastPrice(chart);
    const ids = this.getDrawingIds(chart, 'fib_retracement');
    if (!ids) {
      throw new Error('Unable to read chart drawings');
    }
    const zones: Zone[] = [];

    for (const id of ids) {
      const entry = this.getVisibleDrawing(chart, id);
      if (!entry) {
        continue;
      }
      const zone = this.readZone(chart, id, entry.drawing, entry.properties, ltp);
      if (zone) {
        zones.push(zone);
      }
    }
    return zones;
  }

  /** @inheritdoc */
  getHorizontalLines(): HorizontalLine[] {
    const chart = this.getActiveChart();
    const ids = this.getDrawingIds(chart, 'horizontal_line');
    if (!ids) {
      throw new Error('Unable to read chart drawings');
    }
    const lines: HorizontalLine[] = [];

    for (const id of ids) {
      const entry = this.getVisibleDrawing(chart, id);
      if (!entry) {
        continue;
      }
      const points = this.getDrawingPoints(chart, entry.drawing, id, 1);
      const timeframe = this.resolveDrawingTimeframe(id, points, entry.properties['linecolor']);
      const text = typeof entry.properties['text'] === 'string' ? entry.properties['text'] : '';
      const point = points.at(0);
      if (!point) {
        continue;
      }
      lines.push({ id, timeframe, price: point.price, text });
    }
    return lines;
  }

  /** @inheritdoc */
  public async createAlertLineAtCursor(): Promise<TvAlertLine | null> {
    try {
      const chart = this.getActiveChart();
      const symbol = chart.symbol();
      const price = this.readCursorPrice(chart);
      if (!symbol || price === null) {
        return null;
      }
      const anchor = { chart, symbol, price };
      if (!this.isChartIdentityCurrent(anchor)) {
        return null;
      }
      const time = chart.getVisibleRange()?.from;
      if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) {
        return null;
      }
      const id = await chart.createShape(
        { time, price },
        {
          shape: 'horizontal_line',
          text: this.formatAlertLineMarker(price),
          overrides: { textcolor: 'rgba(0, 0, 0, 0)' },
        }
      );
      const line = { ...anchor, id };
      return this.getCurrentAlertLineId(line) !== null ? line : null;
    } catch {
      return null;
    }
  }

  /** @inheritdoc */
  public getAlertLineAtCursor(): TvAlertLine | null {
    try {
      const chart = this.getActiveChart();
      const context = this.readCursorContext(chart);
      if (!context) {
        return null;
      }
      const ids = this.getDrawingIds(chart, 'horizontal_line');
      if (!ids) {
        return null;
      }
      const symbol = chart.symbol();
      let hit: TvAlertLine | null = null;
      for (const id of ids) {
        const price = this.readMarkedAlertLine(chart, id);
        if (price === null) {
          continue;
        }
        const lineY = context.series.priceScale().priceToCoordinate(price, context.firstValue);
        if (lineY === null || !Number.isFinite(lineY) || Math.abs(lineY - context.y) > ALERT_LINE_HIT_RADIUS) {
          continue;
        }
        if (hit) {
          return null;
        }
        hit = { chart, symbol, id, price };
      }
      return hit;
    } catch {
      return null;
    }
  }

  /** @inheritdoc */
  public removeAlertLine(line: TvAlertLine): boolean {
    const id = this.getCurrentAlertLineId(line);
    if (id === null) {
      return false;
    }
    try {
      line.chart.removeEntity(id);
      return true;
    } catch {
      return false;
    }
  }
  /** @inheritdoc */
  clipboardCopy(text: string): void {
    void GM.setClipboard(text);
    Notifier.yellow(`📋 ClipCopy: ${text}`);
  }

  /** @inheritdoc */
  toggleFlag(): void {
    this.waitUtil.waitJClick(Constants.DOM.HEADER.SYMBOL_FLAG);
  }

  /** @inheritdoc */
  closeTextBox(): void {
    this.waitUtil.waitJClick(Constants.DOM.POPUPS.CLOSE_TEXTBOX);
  }

  /** @inheritdoc */
  isSwiftKeysEnabled(): boolean {
    return $(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`).prop('checked') === true;
  }

  /** @inheritdoc */
  // eslint-disable-next-line @typescript-eslint/require-await -- sync body; async only to satisfy Promise<void> signature
  async setSwiftKeysState(enabled: boolean): Promise<void> {
    $(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`).prop('checked', enabled);

    const hasTitleSuffix = document.title.endsWith(SWIFTKEYS_TITLE_SUFFIX);
    if (enabled && !hasTitleSuffix) {
      document.title += SWIFTKEYS_TITLE_SUFFIX;
    } else if (!enabled && hasTitleSuffix) {
      document.title = document.title.slice(0, -SWIFTKEYS_TITLE_SUFFIX.length);
    }
  }

  private getCurrentAlertLineId(line: TvAlertLine): string | null {
    try {
      if (!line.id || !this.isChartIdentityCurrent(line)) {
        return null;
      }
      const ids = this.getDrawingIds(line.chart, 'horizontal_line');
      if (!ids || ids.filter((id) => id === line.id).length !== 1) {
        return null;
      }
      const currentPrice = this.readMarkedAlertLine(line.chart, line.id);
      return currentPrice !== null && currentPrice === line.price ? line.id : null;
    } catch {
      return null;
    }
  }

  private readCursorPrice(chart: TvChart): number | null {
    const context = this.readCursorContext(chart);
    if (!context) {
      return null;
    }
    return this.normalizePrice(chart, context.series.priceScale().coordinateToPrice(context.y, context.firstValue));
  }

  private readCursorContext(chart: TvChart): TvCursorContext | null {
    const model = chart.chartModel();
    const crosshair = model.crosshairSource();
    const series = model.mainSeries();
    const y = crosshair.originY();
    const firstValue = series.firstValue();
    if (
      !crosshair.visible ||
      !crosshair.pane ||
      crosshair.pane !== model.paneForSource(series) ||
      !Number.isFinite(y) ||
      !Number.isFinite(firstValue)
    ) {
      return null;
    }
    return { series, firstValue, y };
  }

  private readMarkedAlertLine(chart: TvChart, id: string): number | null {
    const entry = this.getVisibleDrawing(chart, id);
    if (!entry || typeof entry.drawing.getPoints !== 'function') {
      return null;
    }
    const price = this.getHorizontalLinePriceFromPoints(chart, entry.drawing.getPoints());
    return price !== null && entry.properties['text'] === this.formatAlertLineMarker(price) ? price : null;
  }

  private getDrawingIds(chart: TvChart, name: 'horizontal_line' | 'fib_retracement'): string[] | null {
    const shapes = chart.getAllShapes();
    if (!Array.isArray(shapes)) {
      return null;
    }
    const ids: string[] = [];
    for (const item of shapes) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const descriptor = item as { id?: unknown; name?: unknown };
      if (descriptor.name === name && typeof descriptor.id === 'string') {
        ids.push(descriptor.id);
      }
    }
    return ids;
  }

  private getVisibleDrawing(
    chart: TvChart,
    id: string
  ): { drawing: TvDrawing; properties: Record<string, unknown> } | null {
    const drawing = chart.getShapeById(id) as TvDrawing | null;
    if (!drawing || typeof drawing !== 'object' || typeof drawing.getProperties !== 'function') {
      return null;
    }
    const properties = drawing.getProperties();
    if (properties['visible'] !== true) {
      return null;
    }
    return { drawing, properties };
  }

  private isChartIdentityCurrent(identity: { chart: TvChart; symbol: string }): boolean {
    return this.getActiveChart() === identity.chart && identity.chart.symbol() === identity.symbol;
  }
  private formatAlertLineMarker(price: number): string {
    return `${TradingViewManager.ALERT_LINE_MARKER}${price}`;
  }
  private getActiveChart(): TvChart {
    return (unsafeWindow as unknown as { TradingViewApi: { activeChart(): TvChart } }).TradingViewApi.activeChart();
  }
  private readLastPrice(chart: TvChart): number {
    const price = chart.chartModel().mainSeries().bars().last()?.value?.[4];

    if (typeof price !== 'number' || !Number.isFinite(price)) {
      throw new Error('Latest chart price not found');
    }

    return price;
  }
  private normalizePrice(chart: TvChart, raw: unknown): number | null {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return null;
    }
    const formatter = chart.priceFormatter();
    const parsed = formatter.parse(formatter.format(raw));
    return parsed.res && Number.isFinite(parsed.value) && parsed.value > 0 ? parsed.value : null;
  }
  private getHorizontalLinePriceFromPoints(chart: TvChart, points: unknown): number | null {
    if (!Array.isArray(points) || points.length !== 1 || !points[0] || typeof points[0] !== 'object') {
      return null;
    }
    return this.normalizePrice(chart, (points[0] as { price?: unknown }).price);
  }

  private readZone(
    chart: TvChart,
    id: string,
    drawing: TvDrawing,
    properties: Record<string, unknown>,
    ltp: number
  ): Zone | null {
    const levels = this.readZoneLevels(properties);
    if (!levels) {
      return null;
    }

    const points = this.getDrawingPoints(chart, drawing, id, 2);
    const [firstPoint, secondPoint] = points;
    if (!firstPoint || !secondPoint) {
      throw new Error(`Drawing ${id} has invalid points`);
    }
    const firstPrice = firstPoint.price;
    const secondPrice = secondPoint.price;
    if (firstPrice === secondPrice) {
      throw new Error(`Zone drawing ${id} has equal prices`);
    }

    const timeframe = this.resolveDrawingTimeframe(id, points, levels.color);
    const low = Math.min(firstPrice, secondPrice);
    const high = Math.max(firstPrice, secondPrice);
    // Below LTP is demand, above is supply; inside/touching follows anchor order.
    const demand = high < ltp || (low <= ltp && firstPrice > secondPrice);
    return {
      id,
      timeframe,
      type: demand ? 'DZ' : 'SZ',
      proximal: demand ? high : low,
      distal: demand ? low : high,
    };
  }

  private getDrawingPoints(chart: TvChart, drawing: TvDrawing, id: string, expectedCount: 1 | 2): TvDrawingPoint[] {
    const raw = typeof drawing.getNormalizedPoints === 'function' ? drawing.getNormalizedPoints() : drawing.getPoints();
    if (!Array.isArray(raw) || raw.length !== expectedCount) {
      throw new Error(`Drawing ${id} has invalid points`);
    }
    const points: TvDrawingPoint[] = [];
    for (const point of raw) {
      if (!point || typeof point !== 'object') {
        throw new Error(`Drawing ${id} has invalid points`);
      }
      const normalized = this.normalizePrice(chart, (point as { price?: unknown }).price);
      if (normalized === null) {
        throw new Error(`Drawing ${id} has invalid points`);
      }
      points.push({ ...(point as TvDrawingPoint), price: normalized });
    }
    return points;
  }

  private resolveDrawingTimeframe(id: string, points: readonly TvDrawingPoint[], color: unknown): TickerTimeframe {
    let timeframe: TickerTimeframe | null = null;
    let unresolved = false;
    for (const { interval } of points) {
      if (typeof interval !== 'string' || !interval) {
        continue;
      }
      const current = this.timeFrameManager.resolveInterval(interval);
      if (current === null) {
        unresolved = true;
        continue;
      }
      if (timeframe !== null && timeframe !== current) {
        throw new Error(`Conflicting timeframes for drawing ${id}`);
      }
      timeframe = current;
    }
    if (timeframe !== null && !unresolved) {
      return timeframe;
    }
    const fallback = this.getTimeframeByColor(color);
    if (!fallback) {
      throw new Error(`Timeframe could not be determined for drawing ${id}`);
    }
    return fallback;
  }

  private getTimeframeByColor(color: unknown): TickerTimeframe | undefined {
    return typeof color === 'string' ? TradingViewManager.TIMEFRAME_BY_COLOR.get(color) : undefined;
  }

  private readZoneLevels(properties: Record<string, unknown>): { color: unknown } | null {
    let hasZero = false;
    let hasOne = false;
    let color: unknown;
    for (let levelIndex = 1; levelIndex <= 24; levelIndex++) {
      const level = properties[`level${levelIndex}`];
      if (!Array.isArray(level) || level[2] !== true) {
        continue;
      }
      if (level[0] === 0 && !hasZero) {
        hasZero = true;
        color = level[1];
      } else if (level[0] === 1 && !hasOne) {
        hasOne = true;
      } else {
        return null;
      }
    }
    return hasZero && hasOne ? { color } : null;
  }
}
