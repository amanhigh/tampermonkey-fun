/**
 * Interface and implementations for alert handling operations
 */

import { IAlertManager } from '../../../manager/barkat/alert/alert';
import { ITickerManager, TickerManager } from '../../../manager/barkat/market/ticker';
import { IAlertTickerManager } from '../../../manager/barkat/alert/alert_ticker';
import { IDomManager } from '../../../manager/presentation/dom';
import { ITradingViewManager } from '../../../manager/presentation/tv';
import { Constants } from '../../../models/shared/constant';
import { ApiError } from '../../../models/shared/api_error';
import { Notifier } from '../../../util/notify';
import { AlertTicker } from '../../../models/barkat/alert/alert_ticker';
import { AlertClicked, AlertClickAction } from '../../../models/shared/events';
import { ITickerHandler } from '../market/ticker';
import { IAlertTickerHandler } from './alert_ticker';

/**
 * Interface for managing alert operations
 */
export interface IAlertHandler {
  /**
   * Creates alerts from textbox values
   */
  createAlertsFromTextBox(input: string): Promise<void>;

  /** Creates a backend alert and its marked chart line at the captured cursor anchor. */
  createAlertAtCursor(): Promise<void>;
  /** Deletes the unique backend alert corresponding to the hovered marked line. */
  deleteAlertAtCursor(): Promise<void>;

  /**
   * Handles refresh button operations
   * - Forces alert refresh
   * - Handles order set cleanup
   */
  handleRefreshButton(): void;

  /**
   * Handles alert button actions based on modifiers
   * - Maps current exchange to TV ticker with Ctrl key
   * - Creates high alert without modifiers
   * @param e Mouse event with modifier info
   */
  handleAlertButton(e: MouseEvent): void;

  /**
   * Handles alert context menu event
   * Prevents default and triggers ticker refresh/audit
   * @param e Context menu event object
   */
  handleAlertContextMenu(e: Event): void;

  /**
   * Handles alert click events from feed
   * Opens appropriate ticker using TickerHandler
   * @param event AlertClicked event containing ticker info
   */
  handleAlertClick(event: AlertClicked): void;

  /**
   * Reset alerts by deleting all alerts for current ticker
   * Ensures UI is refreshed after operation
   */
  handleResetAlerts(): Promise<void>;
}
/**
 * Handles alert operations and user interactions
 */
export class AlertHandler implements IAlertHandler {
  // eslint-disable-next-line max-params -- Factory-injected collaborators; grouping would hide dependencies
  constructor(
    private readonly alertManager: IAlertManager,
    private readonly tradingViewManager: ITradingViewManager,
    private readonly domManager: IDomManager,
    private readonly tickerManager: ITickerManager,
    private readonly alertTickerManager: IAlertTickerManager,
    private readonly tickerHandler: ITickerHandler,
    private readonly alertTickerHandler: IAlertTickerHandler
  ) {}

  /** @inheritdoc */
  public async createAlertsFromTextBox(input: string): Promise<void> {
    const prices = String(input).trim().split(' ');
    for (const p of prices) {
      const price = parseFloat(p);
      await this.createAlertAndNotify(price);
    }

    setTimeout(() => {
      // Can't move to Command Handler due to Cyclic Dependency
      $(`#${Constants.UI.IDS.INPUTS.COMMAND}`).val('');
    }, 5000);
  }

  /**
   * Displays appropriate notification for alert creation based on price comparison with LTP
   * @param alertPrice Price at which alert was created
   * @private
   */
  private notifyAlertCreation(alertPrice: number, name: string): void {
    const ltp = this.tradingViewManager.getLastTradedPrice();
    if (alertPrice > ltp) {
      Notifier.success(`👆  ${name} - ${alertPrice}`);
    } else {
      Notifier.red(`👇 ${name}  - ${alertPrice}`);
    }
  }

  /**
   * Creates an alert for the current ticker at the given price and notifies the user.
   * @private
   */
  private async createAlertAndNotify(price: number): Promise<void> {
    const pairInfo = await this.alertManager.createAlertForCurrentTicker(price);
    this.notifyAlertCreation(price, pairInfo.name);
  }

  /** @inheritdoc */
  public async createAlertAtCursor(): Promise<void> {
    const result = await this.alertManager.createAlertAtCursor();
    if (!result) {
      return;
    }
    this.notifyAlertCreation(result.price, result.name);
  }

  /**
   * Creates an alert 20% above the current market price.
   * Called internally by handleAlertButton() when no Ctrl key is pressed.
   */
  private async createHighAlert(): Promise<void> {
    const currentPrice = this.tradingViewManager.getLastTradedPrice();
    const targetPrice = (currentPrice * 1.2).toFixed(2);
    const price = parseFloat(targetPrice);
    await this.createAlertAndNotify(price);
  }

  /** @inheritdoc */
  public async deleteAlertAtCursor(): Promise<void> {
    const result = await this.alertManager.deleteAlertAtCursor();
    if (result === null) {
      return;
    }
    Notifier.red(`❌ Alert deleted around price: ${result}`);
  }

  /**
   * Forces a full refresh of all alerts from the Investing.com backend.
   * Called internally by handleRefreshButton().
   */
  private async refreshAllAlerts(): Promise<void> {
    const count = await this.alertManager.refreshAlerts();
    if (count > 0) {
      Notifier.success(`Loaded ${count} alerts`);
    } else {
      Notifier.warn('No alerts found');
    }
  }

  /** @inheritdoc */
  public handleRefreshButton(): void {
    void this.refreshAllAlerts();
  }

  /** @inheritdoc */
  public handleAlertButton(e: MouseEvent): void {
    if (e.ctrlKey) {
      // Map current exchange to current TV ticker
      const ticker = this.domManager.getTicker();
      const exchange = TickerManager.canonicalizeExchange(this.domManager.getCurrentExchange());
      void this.tickerManager.setExchange(ticker, exchange).then(() => {
        Notifier.success(`Mapped ${ticker} to ${exchange}`);
      });
    } else {
      void this.createHighAlert();
    }
  }

  /** @inheritdoc */
  public handleAlertContextMenu(e: Event): void {
    e.preventDefault();
    void this.alertTickerHandler.linkInvestingTicker(this.domManager.getTicker());
  }

  /** @inheritdoc */
  public handleAlertClick(event: AlertClicked): void {
    switch (event.action) {
      case AlertClickAction.MAP:
        void this.handleMapAction(event);
        break;
      case AlertClickAction.OPEN:
        void this.handleOpenAction(event);
        break;
      default: {
        const unknownAction: string = event.action;
        throw new Error(`Unknown alert action: ${unknownAction}`);
      }
    }
  }

  /**
   * Handles MAP action: links investing ticker to current TV ticker using pairId.
   * Skips duplicate linking when primary symbol already matches.
   */
  private async handleMapAction(event: AlertClicked): Promise<void> {
    if (!event.pairId) {
      Notifier.warn(`Cannot map ${event.alertTicker}: no pairId in event`);
      return;
    }

    const ticker = this.domManager.getTicker();

    // Use event-provided exchange when available and non-blank (from resolved identity);
    // fall back to canonicalized TradingView DOM exchange.
    // Investing.com instrument search returns blank exchange for currency pairs like USD/CNY,
    // so we treat blank the same as missing to avoid backend validation rejection.
    const rawExchange = event.alertExchange?.trim() || this.domManager.getCurrentExchange();
    const exchange = TickerManager.canonicalizeExchange(rawExchange);

    let alertTickers: AlertTicker[];
    try {
      alertTickers = await this.alertTickerManager.getAlertTickersForTicker(ticker);
    } catch (error) {
      if (ApiError.isNotFoundError(error)) {
        Notifier.warn(`Start tracking ${ticker} before mapping ${event.alertTicker}`);
        return;
      }
      throw error;
    }
    const alreadyLinked = alertTickers.some((at) => at.symbol === event.alertTicker);
    if (alreadyLinked) {
      Notifier.info(`Already mapped: ${event.alertTicker} → ${ticker}`);
      return;
    }

    await this.alertTickerManager.linkAlertTicker(ticker, {
      symbol: event.alertTicker,
      pair_id: event.pairId,
      name: event.alertName ?? event.alertTicker,
      exchange,
    });
    Notifier.success(`Mapped ${ticker} to ${event.alertTicker}`);
  }

  /**
   * Handles OPEN action: navigates to the appropriate ticker.
   * Uses mapped TV ticker if available, otherwise opens investing ticker raw.
   */
  private async handleOpenAction(event: AlertClicked): Promise<void> {
    const alertTicker = await this.alertTickerManager.fetchAlertTicker(event.alertTicker);
    if (!alertTicker) {
      Notifier.warn(`Unmapped: ${event.alertTicker}`);
      void this.tickerHandler.openTicker(event.alertTicker);
    } else {
      void this.tickerHandler.openTicker(alertTicker.ticker);
    }
  }

  /** @inheritdoc */
  public async handleResetAlerts(): Promise<void> {
    try {
      const deleted = await this.alertManager.deleteAlertsForCurrentTicker();
      if (deleted) {
        Notifier.red('❌ 🚀 All alerts deleted');
      } else {
        Notifier.warn('No alerts found to delete');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      Notifier.warn(`Failed to reset alerts: ${message}`);
    }
  }
}
