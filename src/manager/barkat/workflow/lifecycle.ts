import { ITickerClient } from '../../../client/kohan/ticker';
import { IPriceAlertClient } from '../../../client/kohan/price_alert';
import { IInvestingClient } from '../../../client/integrations/investing';
import { CreateTickerRequest, Ticker } from '../../../models/barkat/market/ticker';
import { Alert } from '../../../models/barkat/alert/alert';
import { ICategoryManager } from '../market/category';
import { IAlertTickerManager } from '../alert/alert_ticker';
import { IAlertManager } from '../alert/alert';
import { IPublisher } from '../../core/event_bus';
import { DomainEventType } from '../../../models/barkat/domain_event';

/**
 * Request type for starting to track a new primary ticker.
 * Alias for the backend create-ticker request.
 */
export type StartTrackingRequest = CreateTickerRequest;

/**
 * Interface for managing ticker lifecycle operations — create, delete,
 * and the cache-invalidation + paint orchestration that wraps them.
 */
export interface ILifecycleManager {
  /**
   * Start tracking a new primary ticker: evicts stale cache, creates the
   * backend record, and schedules a repaint so the new category shows
   * immediately.
   * @param data - Ticker creation payload
   * @returns Promise resolving with created ticker record
   */
  startTracking(data: StartTrackingRequest): Promise<Ticker>;

  /**
   * Stop tracking a primary ticker: deletes remote Investing.com price alerts,
   * backend price-alert records, linked alert ticker identities, and finally
   * the primary ticker record. Fails if any remote alert cannot be deleted,
   * leaving the ticker fully tracked.
   * @param ticker - Ticker symbol to stop tracking
   */
  stopTracking(ticker: string): Promise<void>;
}

/**
 * Orchestrates ticker lifecycle operations.
 *
 * Ensures the category cache is invalidated and the UI repainted
 * whenever a ticker is created or deleted, without introducing
 * circular dependencies between TickerManager ↔ PaintManager.
 *
 * Stop-tracking cleanup order:
 * 1. Fetch linked alert tickers
 * 2. Fetch backend price alerts via AlertManager
 * 3. Validate no pending alerts exist — abort if any alert_id is blank
 * 4. Delete each remote Investing.com price alert (fail-fast)
 * 5. Delete each backend price-alert record (fail-fast)
 * 6. Delete linked alert ticker records via AlertTickerManager
 * 7. Delete primary ticker via tickerClient
 * 8. Publish TICKER_TRACKING_STOPPED
 */
export class LifecycleManager implements ILifecycleManager {
  // Ordered lifecycle cleanup requires each collaborator (ticker, category,
  // alert ticker, publisher, alert, price alert, investing) to be explicit.
  // eslint-disable-next-line max-params -- ordered cleanup requires each collaborator explicit
  constructor(
    private readonly tickerClient: ITickerClient,
    private readonly categoryManager: ICategoryManager,
    private readonly alertTickerManager: IAlertTickerManager,
    private readonly publisher: IPublisher,
    private readonly alertManager: IAlertManager,
    private readonly priceAlertClient: IPriceAlertClient,
    private readonly investingClient: IInvestingClient
  ) {}

  /** @inheritdoc */
  async startTracking(data: StartTrackingRequest): Promise<Ticker> {
    this.categoryManager.evictTicker(data.ticker);
    const ticker = await this.tickerClient.createTicker(data);

    // Publish domain event so WatchListHandler repaints the ticker
    await this.publisher.publish({
      type: DomainEventType.TICKER_TRACKING_STARTED,
      ticker: data.ticker,
    });

    return ticker;
  }

  /** @inheritdoc */
  async stopTracking(ticker: string): Promise<void> {
    this.categoryManager.evictTicker(ticker);

    // 1. Capture linked alert tickers before cascade delete
    const alertTickers = await this.alertTickerManager.getAlertTickersForTicker(ticker);

    // 2. Fetch all backend price alerts for this ticker
    const priceAlerts = await this.alertManager.getAlertsForTicker(ticker);

    // 3. Validate no pending alerts exist (alerts without alert_id)
    const pendingAlerts = priceAlerts.filter((a) => !a.id);
    if (pendingAlerts.length > 0) {
      throw new Error(
        `Cannot stop tracking ${ticker}: ${pendingAlerts.length} pending alert(s) must be resolved first. Delete or refresh pending alerts before stopping tracking.`
      );
    }

    // 4. Delete each remote Investing.com price alert (fail-fast)
    for (const alert of priceAlerts) {
      await this.investingClient.deleteAlert(new Alert(alert.id, '', 0));
    }

    // 5. Delete each backend price-alert record (fail-fast)
    for (const alert of priceAlerts) {
      await this.priceAlertClient.deletePriceAlert(alert.id);
    }

    // 6. Explicitly delete linked alert ticker records before ticker cascade
    for (const at of alertTickers) {
      await this.alertTickerManager.deleteAlertTicker(at.symbol, ticker);
    }

    // 7. Delete primary ticker
    await this.tickerClient.deleteTicker(ticker);

    // 8. Publish TICKER_TRACKING_STOPPED for UI refresh
    await this.publisher.publish({
      type: DomainEventType.TICKER_TRACKING_STOPPED,
      ticker,
    });
  }
}
