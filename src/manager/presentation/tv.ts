import { Constants } from '../../models/shared/constant';
import type { TradingViewChart } from '../../models/integrations/tradingview';
import { Notifier } from '../../util/notify';
import { IWaitUtil } from '../../util/wait';

const SWIFTKEYS_TITLE_SUFFIX = ' - Barkat';

// Error messages for LTP operations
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
   * @returns The last traded price as a float, or null if parsing fails
   */
  getLastTradedPrice(): number;

  /**
   * Reads the visible crosshair price from TradingView's active chart.
   * @returns The chart-formatted price, or null when it cannot be read safely
   */
  getCursorPrice(): number | null;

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
  public getCursorPrice(): number | null {
    try {
      const page = unsafeWindow as unknown as { TradingViewApi: { activeChart(): TradingViewChart } };
      return this.readCursorPrice(page.TradingViewApi.activeChart());
    } catch {
      return null;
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

    if (enabled) {
      if (!document.title.endsWith(SWIFTKEYS_TITLE_SUFFIX)) {
        document.title += SWIFTKEYS_TITLE_SUFFIX;
      }
    } else {
      if (document.title.endsWith(SWIFTKEYS_TITLE_SUFFIX)) {
        document.title = document.title.slice(0, -SWIFTKEYS_TITLE_SUFFIX.length);
      }
    }

    return Promise.resolve();
  }

  /**
   * Update checkbox state in DOM
   * @param enabled true to check, false to uncheck swift keys checkbox
   */
  private updateSwiftKeysCheckbox(enabled: boolean): void {
    $(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`).prop('checked', enabled);
  }

  private readCursorPrice(chart: TradingViewChart): number | null {
    const model = chart.chartModel();
    const crosshair = model.crosshairSource();
    const series = model.mainSeries();
    const pane = model.paneForSource(series);
    const y = crosshair.originY();
    const firstValue = series.firstValue();
    if (crosshair.visible !== true || !crosshair.pane || crosshair.pane !== pane) {
      return null;
    }
    if (!Number.isFinite(y) || !Number.isFinite(firstValue)) {
      return null;
    }
    const raw = series.priceScale().coordinateToPrice(y, firstValue);
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return null;
    }
    const formatter = chart.priceFormatter();
    const parsed = formatter.parse(formatter.format(raw));
    if (!parsed.res || !Number.isFinite(parsed.value) || parsed.value <= 0) {
      return null;
    }
    return parsed.value;
  }
}
