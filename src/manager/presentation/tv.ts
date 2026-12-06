import { Constants } from '../../models/shared/constant';
import type { TvAlertLine, TvChart, TvCursorContext } from '../../models/integrations/tradingview';
import { Notifier } from '../../util/notify';
import { IWaitUtil } from '../../util/wait';

const SWIFTKEYS_TITLE_SUFFIX = ' - Barkat';
const ALERT_LINE_HIT_RADIUS = 4;
const TV_ERRORS = Object.freeze({
  LTP_NOT_FOUND: 'LTP element not found',
  LTP_PARSE_FAILED: 'LTP Parse Failed',
} as const);

/**
 * Interface for managing TradingView page interactions and DOM operations
 */
export interface ITradingViewManager {
  /**
   * Retrieves the last traded price
   * @returns The last traded price as a float
   * @throws Error if the LTP element is missing or cannot be parsed
   */
  getLastTradedPrice(): number;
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
  /**
   * @param waitUtil Manager for DOM operations
   */
  constructor(private readonly waitUtil: IWaitUtil) {}

  /** @inheritdoc */
  getLastTradedPrice(): number {
    const ltpElement = $(Constants.DOM.BASIC.LTP);
    if (ltpElement.length === 0) {
      throw new Error(TV_ERRORS.LTP_NOT_FOUND);
    }

    const ltpText = ltpElement.text();
    const cleanedText = ltpText.replace(/,|\s/g, '');
    const price = parseFloat(cleanedText);

    if (isNaN(price)) {
      throw new Error(TV_ERRORS.LTP_PARSE_FAILED);
    }

    return price;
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
      const ids = this.getHorizontalLineIds(chart);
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
    return $(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`).prop('checked');
  }

  /**
   * Set swift keys state and toggle title suffix
   * @param enabled true to enable swift keys, false to disable
   * @returns Promise resolving when state change is complete
   */
  async setSwiftKeysState(enabled: boolean): Promise<void> {
    this.updateSwiftKeysCheckbox(enabled);

    const hasTitleSuffix = document.title.endsWith(SWIFTKEYS_TITLE_SUFFIX);
    if (enabled && !hasTitleSuffix) {
      document.title += SWIFTKEYS_TITLE_SUFFIX;
    } else if (!enabled && hasTitleSuffix) {
      document.title = document.title.slice(0, -SWIFTKEYS_TITLE_SUFFIX.length);
    }

    return Promise.resolve();
  }

  private getCurrentAlertLineId(line: TvAlertLine): string | null {
    try {
      if (!line.id || !this.isChartIdentityCurrent(line)) {
        return null;
      }
      const ids = this.getHorizontalLineIds(line.chart);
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
      crosshair.visible !== true ||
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
    const drawing = chart.getShapeById(id) as {
      getPoints?: () => unknown;
      getProperties?: () => Record<string, unknown>;
    } | null;
    if (!drawing || typeof drawing.getPoints !== 'function' || typeof drawing.getProperties !== 'function') {
      return null;
    }
    const properties = drawing.getProperties();
    if (properties.visible !== true) {
      return null;
    }
    const price = this.getHorizontalLinePriceFromPoints(chart, drawing.getPoints());
    return price !== null && properties.text === this.formatAlertLineMarker(price) ? price : null;
  }

  private getHorizontalLineIds(chart: TvChart): string[] | null {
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
      if (descriptor.name === 'horizontal_line' && typeof descriptor.id === 'string') {
        ids.push(descriptor.id);
      }
    }
    return ids;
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
  /**
   * Update checkbox state in DOM
   * @param enabled true to check, false to uncheck swift keys checkbox
   */
  private updateSwiftKeysCheckbox(enabled: boolean): void {
    $(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`).prop('checked', enabled);
  }
}
