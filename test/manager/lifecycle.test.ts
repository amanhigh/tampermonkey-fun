import { LifecycleManager, ILifecycleManager, StartTrackingRequest } from '../../src/manager/barkat/workflow/lifecycle';
import { ITickerClient } from '../../src/client/kohan/ticker';
import { IPriceAlertClient } from '../../src/client/kohan/price_alert';
import { IInvestingClient } from '../../src/client/integrations/investing';
import { ICategoryManager } from '../../src/manager/barkat/market/category';
import { IAlertTickerManager } from '../../src/manager/barkat/alert/alert_ticker';
import { IAlertManager } from '../../src/manager/barkat/alert/alert';
import { IPublisher } from '../../src/manager/core/event_bus';
import { DomainEventType } from '../../src/models/barkat/domain_event';
import { Ticker, TickerType, TickerState, TickerTrend } from '../../src/models/barkat/market/ticker';
import { TickerTimeframe } from '../../src/models/barkat/market/timeframe';
import { AlertTicker } from '../../src/models/barkat/alert/alert_ticker';
import { Alert } from '../../src/models/barkat/alert/alert';

describe('LifecycleManager', () => {
  let manager: ILifecycleManager;
  let mockTickerClient: jest.Mocked<ITickerClient>;
  let mockCategoryManager: jest.Mocked<ICategoryManager>;
  let mockAlertTickerManager: jest.Mocked<IAlertTickerManager>;
  let mockPublisher: jest.Mocked<IPublisher>;
  let mockAlertManager: jest.Mocked<IAlertManager>;
  let mockPriceAlertClient: jest.Mocked<IPriceAlertClient>;
  let mockInvestingClient: jest.Mocked<IInvestingClient>;

  const makeAlertTicker = (overrides: Partial<AlertTicker> = {}): AlertTicker => ({
    symbol: 'INFY',
    pair_id: 'pair1',
    name: 'Infosys Ltd',
    exchange: 'NSE',
    type: 'PRIMARY',
    ticker: 'TV:INFY',
    created_at: '',
    updated_at: '',
    ...overrides,
  });

  const makePriceAlert = (overrides: Partial<Alert> = {}): Alert =>
    Object.assign(new Alert('alert-1', 'pair1', 100), overrides);

  beforeEach(() => {
    jest.clearAllMocks();

    mockTickerClient = {
      createTicker: jest.fn(),
      deleteTicker: jest.fn(),
      getTicker: jest.fn(),
      patchTickerLastOpened: jest.fn(),
    } as unknown as jest.Mocked<ITickerClient>;

    mockCategoryManager = {
      evictTicker: jest.fn(),
      getTickerCategory: jest.fn(),
      recordWatchCategory: jest.fn(),
      recordFlagCategory: jest.fn(),
      getBatchCategory: jest.fn(),
    } as unknown as jest.Mocked<ICategoryManager>;

    mockAlertTickerManager = {
      getAlertTickersForTicker: jest.fn(),
      getPrimaryAlertTicker: jest.fn(),
      fetchAlertTicker: jest.fn(),
      getAlertTickers: jest.fn(),
      linkAlertTicker: jest.fn(),
      deleteAlertTicker: jest.fn(),
    } as unknown as jest.Mocked<IAlertTickerManager>;

    mockPublisher = {
      publish: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<IPublisher>;

    mockAlertManager = {
      getAlertsForTicker: jest.fn(),
      createAlertForCurrentTicker: jest.fn(),
      deleteAlertsForCurrentTicker: jest.fn(),
      deleteAlert: jest.fn(),
      refreshAlerts: jest.fn(),
      createAlertClickEvent: jest.fn(),
    } as unknown as jest.Mocked<IAlertManager>;

    mockPriceAlertClient = {
      listPriceAlerts: jest.fn().mockResolvedValue([]),
      deletePriceAlert: jest.fn().mockResolvedValue(undefined),
      createPendingPriceAlert: jest.fn(),
      replacePriceAlerts: jest.fn(),
    } as unknown as jest.Mocked<IPriceAlertClient>;

    mockInvestingClient = {
      deleteAlert: jest.fn().mockResolvedValue(undefined),
      createAlert: jest.fn(),
    } as unknown as jest.Mocked<IInvestingClient>;

    manager = new LifecycleManager(
      mockTickerClient,
      mockCategoryManager,
      mockAlertTickerManager,
      mockPublisher,
      mockAlertManager,
      mockPriceAlertClient,
      mockInvestingClient
    );
  });

  describe('startTracking', () => {
    it('should evict cache, create ticker, and paint', async () => {
      const createdTicker = new Ticker({ ticker: 'RELIANCE' });
      mockTickerClient.createTicker.mockResolvedValue(createdTicker);

      const data: StartTrackingRequest = {
        ticker: 'RELIANCE',
        exchange: 'NSE',
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        type: TickerType.EQUITY,
        state: TickerState.WATCHED,
        trend: TickerTrend.SIDEWAYS,
        last_opened_at: new Date().toISOString(),
      };

      const result = await manager.startTracking(data);

      expect(mockCategoryManager.evictTicker).toHaveBeenCalledWith('RELIANCE');
      expect(mockTickerClient.createTicker).toHaveBeenCalledWith(data);
      expect(result).toBe(createdTicker);
    });

    it('should publish TICKER_TRACKING_STARTED after successful create', async () => {
      mockTickerClient.createTicker.mockResolvedValue(new Ticker({ ticker: 'RELIANCE' }));

      await manager.startTracking({
        ticker: 'RELIANCE',
        exchange: 'NSE',
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        type: TickerType.EQUITY,
        state: TickerState.WATCHED,
        trend: TickerTrend.SIDEWAYS,
        last_opened_at: new Date().toISOString(),
      });

      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_TRACKING_STARTED,
        ticker: 'RELIANCE',
      });
    });
  });

  describe('stopTracking', () => {
    it('should delete remote/backend alerts, linked alert tickers, then ticker', async () => {
      const linked = [
        makeAlertTicker({ symbol: 'INFY', ticker: 'RELIANCE' }),
        makeAlertTicker({ symbol: 'RELIANCE.NS', ticker: 'RELIANCE' }),
      ];
      const alerts: Alert[] = [
        makePriceAlert({ id: 'alert-1', pairId: 'pair1' }),
        makePriceAlert({ id: 'alert-2', pairId: 'pair2' }),
      ];

      mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue(linked);
      mockAlertManager.getAlertsForTicker.mockResolvedValue(alerts);
      mockTickerClient.deleteTicker.mockResolvedValue(undefined);

      await manager.stopTracking('RELIANCE');

      // 1. Evict category cache
      expect(mockCategoryManager.evictTicker).toHaveBeenCalledWith('RELIANCE');

      // 2. Fetch linked alert tickers
      expect(mockAlertTickerManager.getAlertTickersForTicker).toHaveBeenCalledWith('RELIANCE');

      // 3. Fetch backend price alerts via AlertManager
      expect(mockAlertManager.getAlertsForTicker).toHaveBeenCalledWith('RELIANCE');

      // 4. Delete remote Investing.com alerts (fail-fast)
      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledTimes(2);
      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledWith(new Alert('alert-1', '', 0));
      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledWith(new Alert('alert-2', '', 0));

      // 5. Delete backend price alerts (fail-fast)
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledTimes(2);
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledWith('alert-1');
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledWith('alert-2');

      // 6. Explicitly delete linked alert tickers via manager
      expect(mockAlertTickerManager.deleteAlertTicker).toHaveBeenCalledWith('INFY', 'RELIANCE');
      expect(mockAlertTickerManager.deleteAlertTicker).toHaveBeenCalledWith('RELIANCE.NS', 'RELIANCE');

      // 7. Delete primary ticker
      expect(mockTickerClient.deleteTicker).toHaveBeenCalledWith('RELIANCE');

      // 8. Publish TICKER_TRACKING_STOPPED
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_TRACKING_STOPPED,
        ticker: 'RELIANCE',
      });
    });

    it('should handle stop tracking when no linked alert tickers exist', async () => {
      mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);
       mockAlertManager.getAlertsForTicker.mockResolvedValue([]);
      mockTickerClient.deleteTicker.mockResolvedValue(undefined);

      await manager.stopTracking('RELIANCE');

      // AlertManager is still called for fetching
       expect(mockAlertManager.getAlertsForTicker).toHaveBeenCalledWith('RELIANCE');

      // No price alerts to delete
      expect(mockInvestingClient.deleteAlert).not.toHaveBeenCalled();
      expect(mockPriceAlertClient.deletePriceAlert).not.toHaveBeenCalled();

      // No alert tickers to delete
      expect(mockAlertTickerManager.deleteAlertTicker).not.toHaveBeenCalled();

      // Still deletes ticker and publishes stopped
      expect(mockTickerClient.deleteTicker).toHaveBeenCalledWith('RELIANCE');
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_TRACKING_STOPPED,
        ticker: 'RELIANCE',
      });
    });

    it('should reject stop tracking when pending alerts exist', async () => {
      const alerts: Alert[] = [
        makePriceAlert({ id: 'alert-1', pairId: 'pair1' }),
        makePriceAlert({ id: '', pairId: 'pair2' }), // pending — no remote counterpart
      ];

      mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);
      mockAlertManager.getAlertsForTicker.mockResolvedValue(alerts);

      await expect(manager.stopTracking('RELIANCE')).rejects.toThrow('pending');

      expect(mockAlertManager.getAlertsForTicker).toHaveBeenCalledWith('RELIANCE');

      // No cleanup should happen
      expect(mockInvestingClient.deleteAlert).not.toHaveBeenCalled();
      expect(mockPriceAlertClient.deletePriceAlert).not.toHaveBeenCalled();
      expect(mockAlertTickerManager.deleteAlertTicker).not.toHaveBeenCalled();
      expect(mockTickerClient.deleteTicker).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: DomainEventType.TICKER_TRACKING_STOPPED })
      );
    });

    it('should fail stop tracking and not delete ticker when remote Investing alert deletion fails', async () => {
      const alerts: Alert[] = [makePriceAlert({ id: 'alert-1' })];

      mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);
      mockAlertManager.getAlertsForTicker.mockResolvedValue(alerts);
      mockInvestingClient.deleteAlert.mockRejectedValue(new Error('Network error'));

      await expect(manager.stopTracking('RELIANCE')).rejects.toThrow('Network error');

      expect(mockAlertManager.getAlertsForTicker).toHaveBeenCalledWith('RELIANCE');

      // Should NOT delete ticker after failure
      expect(mockTickerClient.deleteTicker).not.toHaveBeenCalled();

      // Should NOT publish TICKER_TRACKING_STOPPED
      expect(mockPublisher.publish).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: DomainEventType.TICKER_TRACKING_STOPPED })
      );
    });

    it('should fail stop tracking and not delete ticker when backend price alert deletion fails', async () => {
      const priceAlerts = [
        makePriceAlert({ id: 'alert-1' }),
        makePriceAlert({ id: 'alert-2' }),
      ];

      mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);
      mockAlertManager.getAlertsForTicker.mockResolvedValue(priceAlerts);
      // First remote delete succeeds, second backend delete fails
      mockPriceAlertClient.deletePriceAlert
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('Backend 500'));

      await expect(manager.stopTracking('RELIANCE')).rejects.toThrow('Backend 500');

      expect(mockAlertManager.getAlertsForTicker).toHaveBeenCalledWith('RELIANCE');

      // Should NOT delete ticker after failure
      expect(mockTickerClient.deleteTicker).not.toHaveBeenCalled();

      // Should NOT publish TICKER_TRACKING_STOPPED
      expect(mockPublisher.publish).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: DomainEventType.TICKER_TRACKING_STOPPED })
      );
    });
  });
});
