import { IInvestingClient } from '../../../client/integrations/investing';
import { IPriceAlertClient } from '../../../client/kohan/price_alert';
import { Alert, PairInfo } from '../../../models/barkat/alert/alert';
import { Constants } from '../../../models/shared/constant';
import { AlertClicked, AlertClickAction } from '../../../models/shared/events';
import { PriceAlertInput } from '../../../models/barkat/alert/price_alert';
import { Notifier } from '../../../util/notify';
import { IAlertTickerManager } from './alert_ticker';
import { IDomManager } from '../../presentation/dom';
import { ITradingViewManager } from '../../presentation/tv';
import { IPublisher } from '../../core/event_bus';
import { DomainEventType } from '../../../models/barkat/domain_event';
import { BaseManager } from '../../core/base';

/**
 * Interface for managing alert operations.
 */
export interface IAlertManager {
  // ── Alert queries ──
  /**
   * Get all alerts for a specific TradingView ticker.
   * @param tvTicker TradingView ticker
   * @returns Promise resolving to array of alerts sorted by price
   */
  getAlertsForTicker(tvTicker: string): Promise<Alert[]>;

  // ── Standard alert mutations ──
  /** Create an alert for the current TradingView ticker. */
  createAlertForCurrentTicker(price: number): Promise<PairInfo>;

  /**
   * Delete specified alert by alert ID.
   * @param alertId Alert identifier
   * @throws Error if deletion fails
   */
  deleteAlert(alertId: string): Promise<void>;

  /**
   * Delete resolved alerts for the current ticker; pending alerts are skipped.
   * Returns `false` without publishing when there are no alerts to delete.
   * Publishes a single refresh for the captured ticker even if a deletion fails,
   * and throws the deletion error on failure.
   * @returns `true` when a non-empty batch was deleted, `false` otherwise
   */
  deleteAlertsForCurrentTicker(): Promise<boolean>;

  // ── Marked chart-line workflows ──
  /** Create and mark an alert at the captured chart cursor. */
  createAlertAtCursor(): Promise<Alert | null>;
  /** Delete the unique alert represented by the hovered marked chart line. */
  deleteAlertAtCursor(): Promise<number | null>;

  // ── Synchronization and feed events ──
  /**
   * Refresh alerts from Investing.com into backend Price Alert store.
   * @returns Promise resolving to number of parsed alerts sent to backend
   */
  refreshAlerts(): Promise<number>;

  /**
   * Creates alert click event for ticker operations.
   * @param alertExchange - Optional exchange from resolved identity (alert_ticker or instrument)
   */
  createAlertClickEvent(
    alertTicker: string,
    action: AlertClickAction,
    pairId?: string,
    alertName?: string,
    alertExchange?: string
  ): Promise<void>;
}

/**
 * Manages alert operations using Investing.com for live actions and Kohan Price Alert APIs for storage.
 */
export class AlertManager extends BaseManager implements IAlertManager {
  constructor(
    private readonly priceAlertClient: IPriceAlertClient,
    private readonly alertTickerManager: IAlertTickerManager,
    private readonly domManager: IDomManager,
    private readonly investingClient: IInvestingClient,
    private readonly tradingViewManager: ITradingViewManager,
    private readonly publisher: IPublisher
  ) {
    super();
  }

  // ── Alert queries ──
  /** @inheritdoc */
  async getAlertsForTicker(ticker: string): Promise<Alert[]> {
    const alerts = await this.listAllPages(
      async (offset, limit) =>
        this.priceAlertClient.listPriceAlerts({
          ticker,
          'sort-by': 'trigger_price',
          'sort-order': 'asc',
          offset,
          limit,
        }),
      (page) => page.alerts,
      Constants.KOHAN.PRICE_ALERT_PAGE_LIMIT
    );
    return alerts.map((alert) => new Alert(alert.alert_id ?? '', alert.pair_id, alert.trigger_price));
  }

  // ── Standard alert mutations ──
  /** @inheritdoc */
  async createAlertForCurrentTicker(price: number): Promise<PairInfo> {
    const ticker = this.domManager.getTicker();
    const result = await this.createAlert(price, ticker);
    await this.publishAlertsChanged(ticker);
    return result;
  }

  /** @inheritdoc */
  async deleteAlert(alertId: string): Promise<void> {
    const ticker = this.domManager.getTicker();
    await this.deleteAlertById(alertId);
    await this.publishAlertsChanged(ticker);
  }

  /** @inheritdoc */
  async deleteAlertsForCurrentTicker(): Promise<boolean> {
    const ticker = this.domManager.getTicker();
    const alerts = await this.getAlertsForTicker(ticker);
    const deletableAlerts = alerts.filter((alert) => alert.id !== '');
    if (deletableAlerts.length === 0) {
      return false;
    }

    try {
      await Promise.all(deletableAlerts.map(async (alert) => this.deleteAlertById(alert.id)));
    } finally {
      await this.publishAlertsChanged(ticker);
    }
    return true;
  }

  // ── Marked chart-line workflows ──
  /** @inheritdoc */
  async createAlertAtCursor(): Promise<Alert | null> {
    const ticker = this.domManager.getTicker();
    const line = await this.tradingViewManager.createAlertLineAtCursor();
    if (!line) {
      Notifier.warn('Unable to create and confirm the chart alert line');
      return null;
    }
    let createdAlert: Alert;
    try {
      const primary = await this.alertTickerManager.getPrimaryAlertTicker(ticker);
      if (!primary) {
        this.tradingViewManager.removeAlertLine(line);
        Notifier.warn('No primary alert ticker found for current chart ticker');
        return null;
      }
      const pairInfo = new PairInfo(primary.name, primary.pair_id, primary.exchange ?? '', primary.symbol);
      const ltp = this.tradingViewManager.getLastTradedPrice();
      if (this.domManager.getTicker() !== ticker) {
        this.tradingViewManager.removeAlertLine(line);
        Notifier.warn('Chart ticker changed; alert creation skipped');
        return null;
      }
      let pendingSaved: boolean;
      try {
        pendingSaved = await this.createAlertWrites(pairInfo, line.price, ticker, ltp);
      } catch {
        this.tradingViewManager.removeAlertLine(line);
        Notifier.warn('Investing alert creation response is uncertain; verify the alert before retrying');
        return null;
      }
      if (!pendingSaved) {
        Notifier.warn('Alert was created on Investing.com but is not saved; refresh alerts before retrying');
        return null;
      }
      createdAlert = new Alert('', pairInfo.pairId, line.price, pairInfo.name);
    } catch (error) {
      this.tradingViewManager.removeAlertLine(line);
      throw error;
    }
    await this.publishAlertsChanged(ticker);
    return createdAlert;
  }

  /** @inheritdoc */
  async deleteAlertAtCursor(): Promise<number | null> {
    const line = this.tradingViewManager.getAlertLineAtCursor();
    if (!line) {
      Notifier.warn('No marked alert line under cursor');
      return null;
    }
    if (!line.id) {
      Notifier.warn('Marked alert line has no ID; deletion skipped');
      return null;
    }
    const ticker = this.domManager.getTicker();
    const [primary, alerts] = await Promise.all([
      this.alertTickerManager.getPrimaryAlertTicker(ticker),
      this.getAlertsForTicker(ticker),
    ]);
    if (!primary) {
      Notifier.warn('No primary alert ticker is mapped; refresh alerts and retry');
      return null;
    }
    const linePrice = line.price.toFixed(3);
    const matches = alerts.filter((alert) => alert.pairId === primary.pair_id && alert.price.toFixed(3) === linePrice);
    if (matches.length !== 1) {
      Notifier.warn('Alert line match is ambiguous or missing; refresh alerts and retry');
      return null;
    }
    const [alert] = matches;
    if (!alert) {
      return null;
    }
    if (!alert.id) {
      Notifier.warn('Matching alert has no ID; refresh alerts and retry');
      return null;
    }
    if (this.domManager.getTicker() !== ticker) {
      Notifier.warn('Ticker changed; deletion skipped');
      return null;
    }
    await this.deleteAlertById(alert.id);
    try {
      if (!this.tradingViewManager.removeAlertLine(line)) {
        Notifier.warn('Alert deleted, but chart line removal failed');
        return null;
      }
      return line.price;
    } finally {
      await this.publishAlertsChanged(ticker);
    }
  }

  /** @inheritdoc */
  async refreshAlerts(): Promise<number> {
    const html = await this.investingClient.getAllAlerts();
    const alerts = this.parsePriceAlertsFromHtml(html);
    await this.priceAlertClient.replacePriceAlerts({ alerts });
    const count = alerts.length;
    await this.publishAlertsChanged();
    return count;
  }

  /** @inheritdoc */
  async createAlertClickEvent(
    alertTicker: string,
    action: AlertClickAction,
    pairId?: string,
    alertName?: string,
    alertExchange?: string
  ): Promise<void> {
    const event = new AlertClicked(alertTicker, action, pairId, alertName, alertExchange);
    await GM.setValue(Constants.STORAGE.EVENTS.ALERT_CLICKED, event.stringify());
  }

  // ── Alert creation writes ──
  /**
   * Create alert via Investing.com and persist pending alert in Kohan.
   */
  private async createAlert(price: number, tvTicker: string): Promise<PairInfo> {
    const alertTicker = await this.alertTickerManager.getPrimaryAlertTicker(tvTicker);
    if (!alertTicker) {
      throw new Error(`No primary alert ticker found for ${tvTicker}`);
    }

    const pairInfo = new PairInfo(
      alertTicker.name,
      alertTicker.pair_id,
      alertTicker.exchange ?? '',
      alertTicker.symbol
    );

    try {
      const ltp = this.tradingViewManager.getLastTradedPrice();
      if (!(await this.createAlertWrites(pairInfo, price, tvTicker, ltp))) {
        throw new Error('Pending alert save failed');
      }
      return pairInfo;
    } catch {
      throw new Error(`Failed to create alert for ${alertTicker.symbol} at price ${price}`);
    }
  }

  /** Create at Investing.com, then persist the pending backend row. */
  private async createAlertWrites(pairInfo: PairInfo, price: number, ticker: string, ltp: number): Promise<boolean> {
    await this.investingClient.createAlert(pairInfo.name, pairInfo.pairId, price, ltp);
    try {
      await this.priceAlertClient.createPendingPriceAlert(ticker, { trigger_price: price });
      return true;
    } catch {
      return false;
    }
  }

  // ── Alert deletion ──
  /**
   * Internal delete by alert ID without publishing ALERTS_CHANGED.
   * Used by batch methods to avoid duplicate events.
   */
  private async deleteAlertById(alertId: string): Promise<void> {
    try {
      await this.investingClient.deleteAlert(new Alert(alertId, '', 0));
      await this.priceAlertClient.deletePriceAlert(alertId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Failed to delete alert ${alertId}: ${message}`);
    }
  }

  // ── Synchronization helpers ──
  /**
   * Parse Investing.com alert-center HTML into backend PriceAlertInput rows.
   */
  private parsePriceAlertsFromHtml(html: string): PriceAlertInput[] {
    const alerts: PriceAlertInput[] = [];

    $(html)
      .find('.js-alert-item[data-trigger=price]')
      .each((_, alertElement) => {
        const $alert = $(alertElement);
        const pairId = $alert.attr('data-pair-id') || '';
        const price = parseFloat($alert.attr('data-value') || '0');
        const alertId = $alert.attr('data-alert-id') || '';

        if (pairId && alertId && price > 0) {
          alerts.push({ pair_id: pairId, alert_id: alertId, trigger_price: price });
        } else {
          console.warn('Invalid alert:', pairId, alertId, price);
        }
      });

    return alerts;
  }

  /**
   * Publish ALERTS_CHANGED event for the current ticker.
   */
  private async publishAlertsChanged(ticker = this.domManager.getTicker()): Promise<void> {
    await this.publisher.publish({
      type: DomainEventType.ALERTS_CHANGED,
      ticker,
    });
  }
}
