import { IInvestingClient } from '../../src/client/integrations/investing';
import { IPriceAlertClient } from '../../src/client/kohan/price_alert';
import { Alert, PairInfo } from '../../src/models/barkat/alert/alert';
import { AlertTicker } from '../../src/models/barkat/alert/alert_ticker';
import { AlertClickAction } from '../../src/models/shared/events';
import { AlertManager, IAlertManager } from '../../src/manager/barkat/alert/alert';
import { IAlertTickerManager } from '../../src/manager/barkat/alert/alert_ticker';
import { IDomManager } from '../../src/manager/presentation/dom';
import { ITradingViewManager } from '../../src/manager/presentation/tv';
import { IPublisher } from '../../src/manager/core/event_bus';
import { Constants } from '../../src/models/shared/constant';
import { Notifier } from '../../src/util/notify';

jest.mock('../../src/util/notify', () => ({
  Notifier: {
    info: jest.fn(),
    success: jest.fn(),
    warn: jest.fn(),
    red: jest.fn(),
  },
}));

/** Helper: build a page response for listPriceAlerts. */
const pageResponse = (alerts: Array<{ alert_id?: string; pair_id: string; trigger_price: number; created_at: string }>, total: number, offset: number) => ({
  alerts,
  metadata: { total, offset, limit: Constants.KOHAN.PRICE_ALERT_PAGE_LIMIT },
});

describe('AlertManager', () => {
  let alertManager: IAlertManager;
  let mockPriceAlertClient: jest.Mocked<IPriceAlertClient>;
  let mockAlertTickerManager: jest.Mocked<IAlertTickerManager>;
  let mockDomManager: jest.Mocked<IDomManager>;
  let mockInvestingClient: jest.Mocked<IInvestingClient>;
  let mockTradingViewManager: jest.Mocked<ITradingViewManager>;
  let mockPublisher: jest.Mocked<IPublisher>;

  const defaultAlertTicker: AlertTicker = {
    symbol: 'HDFC',
    pair_id: '123',
    name: 'HDFC Bank',
    exchange: 'NSE',
    type: 'SECONDARY',
    ticker: 'TV:HDFC',
    created_at: '',
    updated_at: '',
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockPriceAlertClient = {
      getBaseUrl: jest.fn(),
      replacePriceAlerts: jest.fn(),
      createPendingPriceAlert: jest.fn(),
      deletePriceAlert: jest.fn(),
      listPriceAlerts: jest.fn(),
    } as any;

    mockAlertTickerManager = {
      linkAlertTicker: jest.fn(),
      getPrimaryAlertTicker: jest.fn(),
      fetchAlertTicker: jest.fn(),
      getAlertTickers: jest.fn(),
    } as any;

    mockDomManager = {
      getTicker: jest.fn(),
    } as any;

    mockInvestingClient = {
      createAlert: jest.fn(),
      deleteAlert: jest.fn(),
      getAllAlerts: jest.fn(),
    } as any;

    mockTradingViewManager = {
      getLastTradedPrice: jest.fn(),
      getZones: jest.fn(),
      getHorizontalLines: jest.fn(),
      createAlertLineAtCursor: jest.fn(),
      getAlertLineAtCursor: jest.fn(),
      removeAlertLine: jest.fn(),
      clipboardCopy: jest.fn(),
      toggleFlag: jest.fn(),
      closeTextBox: jest.fn(),
      isSwiftKeysEnabled: jest.fn(),
      setSwiftKeysState: jest.fn(),
    };

    mockPublisher = {
      publish: jest.fn().mockResolvedValue(undefined),
    } as any;

    alertManager = new AlertManager(
      mockPriceAlertClient,
      mockAlertTickerManager,
      mockDomManager,
      mockInvestingClient,
      mockTradingViewManager,
      mockPublisher
    );
  });

  describe('getAlertsForTicker', () => {
    it('aggregates pages and maps backend rows while preserving ordering and pending IDs', async () => {
      mockPriceAlertClient.listPriceAlerts
        .mockResolvedValueOnce(
          pageResponse(
            Array.from({ length: 10 }, (_, i) => ({ alert_id: `a${i}`, pair_id: '123', trigger_price: i + 1, created_at: '' })),
            15, 0
          )
        )
        .mockResolvedValueOnce(
          pageResponse(
            [
              ...Array.from({ length: 4 }, (_, i) => ({
                alert_id: `a${10 + i}`,
                pair_id: '123',
                trigger_price: 10 + i + 1,
                created_at: '',
              })),
              { pair_id: '456', trigger_price: 15, created_at: '' },
            ],
            15, 10
          )
        );

      const result = await alertManager.getAlertsForTicker('TV:HDFC');

      expect(result).toHaveLength(15);
      expect(result[0]).toEqual(new Alert('a0', '123', 1));
      expect(result[14].id).toBe('');
      expect(result[14].pairId).toBe('456');
      expect(result[14].price).toBe(15);
      expect(result[10]).toEqual(new Alert('a10', '123', 11));
      expect(mockPriceAlertClient.listPriceAlerts).toHaveBeenCalledTimes(2);
      expect(mockPriceAlertClient.listPriceAlerts).toHaveBeenNthCalledWith(1, {
        ticker: 'TV:HDFC',
        'sort-by': 'trigger_price',
        'sort-order': 'asc',
        offset: 0,
        limit: Constants.KOHAN.PRICE_ALERT_PAGE_LIMIT,
      });
      expect(mockPriceAlertClient.listPriceAlerts).toHaveBeenNthCalledWith(2, {
        ticker: 'TV:HDFC',
        'sort-by': 'trigger_price',
        'sort-order': 'asc',
        offset: 10,
        limit: Constants.KOHAN.PRICE_ALERT_PAGE_LIMIT,
      });
    });

    it('returns empty array when no alerts exist', async () => {
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(
        pageResponse([], 0, 0)
      );

      const result = await alertManager.getAlertsForTicker('TV:HDFC');

      expect(result).toEqual([]);
    });
  });

  describe('createAlertForCurrentTicker', () => {
    it('should create Investing alert and backend pending price alert', async () => {
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockAlertTickerManager.getPrimaryAlertTicker.mockResolvedValue(defaultAlertTicker);
      mockTradingViewManager.getLastTradedPrice.mockReturnValue(500);
      mockInvestingClient.createAlert.mockResolvedValue({ name: 'HDFC', pairId: '123', price: 550 });
      mockPriceAlertClient.createPendingPriceAlert.mockResolvedValue({
        pair_id: '123',
        trigger_price: 550,
        created_at: '',
      });

      const result = await alertManager.createAlertForCurrentTicker(550);

      expect(mockAlertTickerManager.getPrimaryAlertTicker).toHaveBeenCalledWith('TV:HDFC');
      expect(mockInvestingClient.createAlert).toHaveBeenCalledWith('HDFC Bank', '123', 550, 500);
      expect(mockPriceAlertClient.createPendingPriceAlert).toHaveBeenCalledWith('TV:HDFC', { trigger_price: 550 });
      expect(result).toBeInstanceOf(PairInfo);
      expect(result.name).toBe('HDFC Bank');
    });

    it('should throw error when no alert ticker found', async () => {
      mockDomManager.getTicker.mockReturnValue('TV:UNKNOWN');
      mockAlertTickerManager.getPrimaryAlertTicker.mockResolvedValue(null);
      mockDomManager.getTicker.mockReturnValue('TV:UNKNOWN');

      await expect(alertManager.createAlertForCurrentTicker(550)).rejects.toThrow('No primary alert ticker found');
    });
  });

  describe('deleteAlert', () => {
    it('should delete alert by id from Investing and backend', async () => {
      mockInvestingClient.deleteAlert.mockResolvedValue(undefined);
      mockPriceAlertClient.deletePriceAlert.mockResolvedValue(undefined);

      await alertManager.deleteAlert('1');

      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledWith(new Alert('1', '', 0));
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledWith('1');
    });

    it('should throw error when deletion fails', async () => {
      mockInvestingClient.deleteAlert.mockRejectedValue(new Error('API error'));
      await expect(alertManager.deleteAlert('1')).rejects.toThrow('Failed to delete alert 1: API error');
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  describe('createAlertAtCursor', () => {
    it('creates the confirmed cursor alert and publishes once after both writes', async () => {
      const order: string[] = [];
      const line = { chart: {} as any, symbol: 'TV:HDFC', id: 'line-1', price: 550 };
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockTradingViewManager.createAlertLineAtCursor.mockImplementation(async () => { order.push('chart'); return line; });
      mockAlertTickerManager.getPrimaryAlertTicker.mockResolvedValue(defaultAlertTicker);
      mockTradingViewManager.getLastTradedPrice.mockReturnValue(500);
      mockInvestingClient.createAlert.mockImplementation(async () => { order.push('investing'); return {} as any; });
      mockPriceAlertClient.createPendingPriceAlert.mockImplementation(async () => { order.push('backend'); return {} as any; });
      mockPublisher.publish.mockImplementation(async (event) => { order.push(`publish:${(event as any).ticker}`); });

      const result = await alertManager.createAlertAtCursor();

      expect(result).toEqual(new Alert('', '123', 550, 'HDFC Bank'));
      expect(order).toEqual(['chart', 'investing', 'backend', 'publish:TV:HDFC']);
    });

    it('does not write or publish without a verified line', async () => {
      mockTradingViewManager.createAlertLineAtCursor.mockResolvedValue(null);
      await expect(alertManager.createAlertAtCursor()).resolves.toBeNull();
      expect(mockInvestingClient.createAlert).not.toHaveBeenCalled();
      expect(mockPriceAlertClient.createPendingPriceAlert).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  describe('deleteAlertAtCursor', () => {
    const line = { chart: {} as any, symbol: 'TV:HDFC', id: 'line-1', price: 76.6162 };

    const setupMatch = () => {
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockTradingViewManager.getAlertLineAtCursor.mockReturnValue(line);
      mockAlertTickerManager.getPrimaryAlertTicker.mockResolvedValue({ pair_id: 'primary' } as any);
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(pageResponse([
        { alert_id: 'secondary-alert', pair_id: 'secondary', trigger_price: 76.616, created_at: '' },
        { alert_id: 'alert-1', pair_id: 'primary', trigger_price: 76.616, created_at: '' },
      ], 2, 0));
      mockInvestingClient.deleteAlert.mockResolvedValue(undefined);
      mockPriceAlertClient.deletePriceAlert.mockResolvedValue(undefined);
    };

    beforeEach(() => {
      setupMatch();
    });

    it('matches primary pair at provider precision and orders deletion, line removal, and publication', async () => {
      const order: string[] = [];
      mockInvestingClient.deleteAlert.mockImplementation(async () => { order.push('investing'); });
      mockPriceAlertClient.deletePriceAlert.mockImplementation(async () => { order.push('backend'); });
      mockTradingViewManager.removeAlertLine.mockImplementation(() => { order.push('remove'); return true; });
      mockPublisher.publish.mockImplementation(async () => { order.push('publish'); });

      await expect(alertManager.deleteAlertAtCursor()).resolves.toBe(line.price);
      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledWith(new Alert('alert-1', '', 0));
      expect(order).toEqual(['investing', 'backend', 'remove', 'publish']);
    });

    it('does not delete a pending match', async () => {
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(pageResponse([
        { pair_id: 'primary', trigger_price: 76.616, created_at: '' },
      ], 1, 0));
      const result = await alertManager.deleteAlertAtCursor();
      expect(result).toBeNull();
      expect(Notifier.warn).toHaveBeenCalledWith('Matching alert has no ID; refresh alerts and retry');
      expect(mockInvestingClient.deleteAlert).not.toHaveBeenCalled();
    });

    it('guards missing line IDs before fetching alerts', async () => {
      mockTradingViewManager.getAlertLineAtCursor.mockReturnValue({ price: 76.6162 } as any);
      await expect(alertManager.deleteAlertAtCursor()).resolves.toBeNull();
      expect(mockPriceAlertClient.listPriceAlerts).not.toHaveBeenCalled();
    });

    it('rejects ambiguous matches without deleting an alert', async () => {
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(pageResponse([
        { alert_id: 'one', pair_id: 'primary', trigger_price: 76.616, created_at: '' },
        { pair_id: 'primary', trigger_price: 76.6164, created_at: '' },
      ], 2, 0));
      await expect(alertManager.deleteAlertAtCursor()).resolves.toBeNull();
      expect(mockInvestingClient.deleteAlert).not.toHaveBeenCalled();
    });

    it('rejects a stale ticker captured during lookup', async () => {
      mockDomManager.getTicker.mockReturnValueOnce('TV:HDFC').mockReturnValueOnce('TV:OTHER');
      await expect(alertManager.deleteAlertAtCursor()).resolves.toBeNull();
      expect(mockInvestingClient.deleteAlert).not.toHaveBeenCalled();
    });

    it('publishes refresh after deletion even when chart line removal fails, without reporting success', async () => {
      mockTradingViewManager.removeAlertLine.mockReturnValue(false);
      await expect(alertManager.deleteAlertAtCursor()).resolves.toBeNull();
      expect(mockPublisher.publish).toHaveBeenCalledWith({ type: 'ALERTS_CHANGED', ticker: 'TV:HDFC' });
      expect(Notifier.warn).toHaveBeenCalledWith('Alert deleted, but chart line removal failed');
    });
  });

  describe('deleteAlertsForCurrentTicker', () => {
    it('should delete all resolved alerts for current ticker', async () => {
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(
        pageResponse([
          { alert_id: '1', pair_id: '123', trigger_price: 100, created_at: '' },
          { alert_id: '2', pair_id: '123', trigger_price: 200, created_at: '' },
        ], 2, 0)
      );
      mockInvestingClient.deleteAlert.mockResolvedValue(undefined);
      mockPriceAlertClient.deletePriceAlert.mockResolvedValue(undefined);

      await expect(alertManager.deleteAlertsForCurrentTicker()).resolves.toBe(true);

      expect(mockInvestingClient.deleteAlert).toHaveBeenCalledTimes(2);
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledTimes(2);
    });

    it('should publish refresh for the ticker captured before deletion', async () => {
      mockDomManager.getTicker.mockReturnValueOnce('TV:HDFC').mockReturnValue('TV:OTHER');
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(
        pageResponse([{ alert_id: '1', pair_id: '123', trigger_price: 100, created_at: '' }], 1, 0)
      );
      mockInvestingClient.deleteAlert.mockResolvedValue(undefined);
      mockPriceAlertClient.deletePriceAlert.mockResolvedValue(undefined);

      await expect(alertManager.deleteAlertsForCurrentTicker()).resolves.toBe(true);

      expect(mockPublisher.publish).toHaveBeenCalledWith({ type: 'ALERTS_CHANGED', ticker: 'TV:HDFC' });
    });

    it('publishes one refresh and rejects with the first deletion error when a deletion fails', async () => {
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(
        pageResponse([
          { alert_id: '1', pair_id: '123', trigger_price: 100, created_at: '' },
          { alert_id: '2', pair_id: '123', trigger_price: 200, created_at: '' },
        ], 2, 0)
      );
      mockInvestingClient.deleteAlert.mockResolvedValue(undefined);
      mockPriceAlertClient.deletePriceAlert.mockImplementation(async (alertId: string) => {
        if (alertId === '2') {
          throw new Error('boom');
        }
      });

      await expect(alertManager.deleteAlertsForCurrentTicker()).rejects.toThrow('Failed to delete alert 2: boom');

      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledWith('1');
      expect(mockPriceAlertClient.deletePriceAlert).toHaveBeenCalledWith('2');
      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({ type: 'ALERTS_CHANGED', ticker: 'TV:HDFC' });
      expect(Notifier.red).not.toHaveBeenCalled();
      expect(Notifier.warn).not.toHaveBeenCalled();
    });

    it('returns false without publishing when there are no alerts to delete', async () => {
      mockDomManager.getTicker.mockReturnValue('TV:HDFC');
      mockPriceAlertClient.listPriceAlerts.mockResolvedValue(pageResponse([], 0, 0));

      await expect(alertManager.deleteAlertsForCurrentTicker()).resolves.toBe(false);

      expect(Notifier.warn).not.toHaveBeenCalled();
      expect(Notifier.red).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  describe('refreshAlerts', () => {
    it('should parse Investing HTML and replace backend price alerts', async () => {
      mockInvestingClient.getAllAlerts.mockResolvedValue(
        '<div class="js-alert-item" data-trigger="price" data-pair-id="123" data-alert-id="1" data-value="100.5"></div>'
      );
      mockPriceAlertClient.replacePriceAlerts.mockResolvedValue({ pairs_replaced: 1, alerts_created: 1 });
      (global as any).$ = jest.fn((input: unknown) => {
        if (typeof input === 'string') {
          return {
            find: jest.fn().mockReturnValue({
              each: (callback: (_: number, element: unknown) => void) => {
                callback(0, {});
              },
            }),
          };
        }
        return {
          attr: jest.fn((attribute: string) => {
            const attrs: Record<string, string> = {
              'data-pair-id': '123',
              'data-value': '100.5',
              'data-alert-id': '1',
            };
            return attrs[attribute];
          }),
        };
      });

      const count = await alertManager.refreshAlerts();

      expect(mockPriceAlertClient.replacePriceAlerts).toHaveBeenCalledWith({
        alerts: [{ pair_id: '123', alert_id: '1', trigger_price: 100.5 }],
      });
      expect(count).toBe(1);
    });
  });

  describe('createAlertClickEvent', () => {
    it('should publish alert click event through GM storage', async () => {
      (global as any).GM = { setValue: jest.fn().mockResolvedValue(undefined) };

      await alertManager.createAlertClickEvent('HDFC', AlertClickAction.OPEN);

      expect((global as any).GM.setValue).toHaveBeenCalledWith(
        Constants.STORAGE.EVENTS.ALERT_CLICKED,
        expect.stringContaining('HDFC')
      );
    });

    it('should include pairId and alertName in serialized event when provided', async () => {
      (global as any).GM = { setValue: jest.fn().mockResolvedValue(undefined) };

      await alertManager.createAlertClickEvent('INFY', AlertClickAction.MAP, '8874', 'Infosys Ltd');

      const serialized = (global as any).GM.setValue.mock.calls[0][1] as string;
      const parsed = JSON.parse(serialized);
      expect(parsed.alertTicker).toBe('INFY');
      expect(parsed.action).toBe('MAP');
      expect(parsed.pairId).toBe('8874');
      expect(parsed.alertName).toBe('Infosys Ltd');
    });
  });
});
