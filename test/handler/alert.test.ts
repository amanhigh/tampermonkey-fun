import { AlertHandler } from '../../src/handler/barkat/alert/alert';
import { IAlertManager } from '../../src/manager/barkat/alert/alert';
import { ITradingViewManager } from '../../src/manager/presentation/tv';
import { IDomManager } from '../../src/manager/presentation/dom';
import { ITickerManager } from '../../src/manager/barkat/market/ticker';
import { IAlertTickerManager } from '../../src/manager/barkat/alert/alert_ticker';
import { ITickerHandler } from '../../src/handler/barkat/market/ticker';
import { IAlertTickerHandler } from '../../src/handler/barkat/alert/alert_ticker';
import { ApiError, wrapClientError } from '../../src/models/shared/api_error';
import { AlertClicked, AlertClickAction } from '../../src/models/shared/events';
import { AlertTicker } from '../../src/models/barkat/alert/alert_ticker';
import { Alert } from '../../src/models/barkat/alert/alert';

jest.mock('../../src/util/notify', () => ({
  Notifier: {
    info: jest.fn(),
    success: jest.fn(),
    warn: jest.fn(),
    red: jest.fn(),
    message: jest.fn(),
  },
}));

describe('AlertHandler', () => {
  let handler: AlertHandler;
  let mockAlertManager: jest.Mocked<IAlertManager>;
  let mockTradingViewManager: jest.Mocked<ITradingViewManager>;
  let mockDomManager: jest.Mocked<IDomManager>;
  let mockTickerManager: jest.Mocked<ITickerManager>;
  let mockAlertTickerManager: jest.Mocked<IAlertTickerManager>;
  let mockTickerHandler: jest.Mocked<ITickerHandler>;
  let mockAlertTickerHandler: jest.Mocked<IAlertTickerHandler>;
  const { Notifier } = jest.requireMock('../../src/util/notify');

  beforeEach(() => {
    jest.clearAllMocks();

    mockAlertManager = {
      getAlertsForTicker: jest.fn(),
      createAlertForCurrentTicker: jest.fn(),
      createAlertAtCursor: jest.fn(),
      deleteAlertAtCursor: jest.fn(),
      deleteAlertsForCurrentTicker: jest.fn(),
      deleteAlert: jest.fn(),
      refreshAlerts: jest.fn(),
      createAlertClickEvent: jest.fn(),
    } as any;

    mockTradingViewManager = {
      getLastTradedPrice: jest.fn(),
    } as any;

    mockDomManager = {
      getTicker: jest.fn().mockReturnValue('TV:INFY'),
      getCurrentExchange: jest.fn().mockReturnValue('NSE'),
    } as any;

    mockTickerManager = {} as any;

    mockAlertTickerManager = {
      linkAlertTicker: jest.fn().mockResolvedValue({} as any),
      fetchAlertTicker: jest.fn(),
      getPrimaryAlertTicker: jest.fn(),
      getAlertTickers: jest.fn(),
      getAlertTickersForTicker: jest.fn(),
      deleteAlertTicker: jest.fn().mockResolvedValue(undefined),
    } as any;

    mockTickerHandler = {
      openTicker: jest.fn(),
    } as any;
    mockAlertTickerHandler = {
      linkInvestingTicker: jest.fn().mockResolvedValue(undefined),
    } as any;

    handler = new AlertHandler(
      mockAlertManager,
      mockTradingViewManager,
      mockDomManager,
      mockTickerManager,
      mockAlertTickerManager,
      mockTickerHandler,
      mockAlertTickerHandler
    );
  });

  describe('handleAlertClick', () => {
    describe('OPEN action', () => {
      it('should open ticker via tickerHandler when alert ticker is not found', () => {
        const event = new AlertClicked('INFY', AlertClickAction.OPEN);
        mockAlertTickerManager.fetchAlertTicker.mockResolvedValue(null);

        handler.handleAlertClick(event);

        expect(mockAlertTickerManager.fetchAlertTicker).toHaveBeenCalledWith('INFY');
      });

      it('should open mapped TV ticker when alert ticker exists', () => {
        const event = new AlertClicked('INFY', AlertClickAction.OPEN);
        const alertTicker: AlertTicker = {
          symbol: 'INFY',
          pair_id: '123',
          name: 'Infosys Ltd',
          exchange: 'NSE',
          type: 'PRIMARY',
          ticker: 'TV:INFY',
          created_at: '',
          updated_at: '',
        };
        mockAlertTickerManager.fetchAlertTicker.mockResolvedValue(alertTicker);

        handler.handleAlertClick(event);

        expect(mockAlertTickerManager.fetchAlertTicker).toHaveBeenCalledWith('INFY');
      });
    });

    describe('MAP action', () => {
      it('should warn and return when pairId is missing', () => {
        const event = new AlertClicked('INFY', AlertClickAction.MAP);

        handler.handleAlertClick(event);

        expect(Notifier.warn).toHaveBeenCalledWith(expect.stringContaining('no pairId'));
        expect(mockAlertTickerManager.linkAlertTicker).not.toHaveBeenCalled();
      });

      it('should create link when no alert ticker exists and pairId is present', async () => {
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);

        const event = new AlertClicked('INFY', AlertClickAction.MAP, '12345');
        handler.handleAlertClick(event);

        // Wait for promises
        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.getAlertTickersForTicker).toHaveBeenCalledWith('TV:INFY');
        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith('TV:INFY', {
          symbol: 'INFY',
          pair_id: '12345',
          name: 'INFY',
          exchange: 'NSE',
        });
        expect(Notifier.success).toHaveBeenCalledWith(expect.stringContaining('Mapped'));
      });

      it('should create link when existing alert ticker has different symbol', async () => {
        const existing: AlertTicker = {
          symbol: 'SBIN',
          pair_id: '678',
          name: 'State Bank',
          exchange: 'NSE',
          type: 'PRIMARY',
          ticker: 'TV:INFY',
          created_at: '',
          updated_at: '',
        };
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([existing]);

        const event = new AlertClicked('INFY', AlertClickAction.MAP, '12345');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith('TV:INFY', {
          symbol: 'INFY',
          pair_id: '12345',
          name: 'INFY',
          exchange: 'NSE',
        });
      });

      it('should skip duplicate linking when any alert ticker symbol matches and not call display', async () => {
        const existing: AlertTicker = {
          symbol: 'INFY',
          pair_id: '12345',
          name: 'Infosys Ltd',
          exchange: 'NSE',
          type: 'PRIMARY',
          ticker: 'TV:INFY',
          created_at: '',
          updated_at: '',
        };
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([existing]);

        const event = new AlertClicked('INFY', AlertClickAction.MAP, '12345');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).not.toHaveBeenCalled();
        expect(Notifier.info).toHaveBeenCalledWith(expect.stringContaining('Already mapped'));
      });

      it('should store alertName as name when provided', async () => {
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);

        const event = new AlertClicked('SSEC', AlertClickAction.MAP, '40820', 'Shanghai Composite');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith('TV:INFY', {
          symbol: 'SSEC',
          pair_id: '40820',
          name: 'Shanghai Composite',
          exchange: 'NSE',
        });
        expect(Notifier.success).toHaveBeenCalledWith(expect.stringContaining('Mapped'));
      });

      it('should fallback to alertTicker when alertName is not provided', async () => {
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);

        const event = new AlertClicked('SSEC', AlertClickAction.MAP, '40820');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith('TV:INFY', {
          symbol: 'SSEC',
          pair_id: '40820',
          name: 'SSEC',
          exchange: 'NSE',
        });
      });

      it('should warn and skip mapping when parent TV ticker is not tracked', async () => {
        const apiErr = new ApiError(404, 'Ticker not found');
        const wrapped = wrapClientError(apiErr, 'Failed to list all Alert tickers');
        mockAlertTickerManager.getAlertTickersForTicker.mockRejectedValue(wrapped);

        const event = new AlertClicked('INFY', AlertClickAction.MAP, '12345');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.getAlertTickersForTicker).toHaveBeenCalledWith('TV:INFY');
        expect(mockAlertTickerManager.linkAlertTicker).not.toHaveBeenCalled();
        expect(Notifier.warn).toHaveBeenCalledWith(expect.stringContaining('Start tracking'));
      });

      it('should fallback to DOM exchange when event alertExchange is blank', async () => {
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);

        // alertExchange is blank "" (as returned by Investing API for currency pairs)
        const event = new AlertClicked('USDCNY', AlertClickAction.MAP, '2111', 'US Dollar Chinese Yuan', '');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith(expect.any(String), {
          symbol: 'USDCNY',
          pair_id: '2111',
          name: 'US Dollar Chinese Yuan',
          exchange: 'NSE', // Falls back to DOM (mock getCurrentExchange returns 'NSE')
        });
        expect(Notifier.success).toHaveBeenCalledWith(expect.stringContaining('Mapped'));
      });

      it('should prefer non-empty event alertExchange over DOM exchange', async () => {
        mockAlertTickerManager.getAlertTickersForTicker.mockResolvedValue([]);

        const event = new AlertClicked('USDCNY', AlertClickAction.MAP, '2111', 'US Dollar Chinese Yuan', 'FX_IDC');
        handler.handleAlertClick(event);

        await new Promise(process.nextTick);

        expect(mockAlertTickerManager.linkAlertTicker).toHaveBeenCalledWith(expect.any(String), {
          symbol: 'USDCNY',
          pair_id: '2111',
          name: 'US Dollar Chinese Yuan',
          exchange: 'FX_IDC', // Event exchange used directly
        });
        expect(Notifier.success).toHaveBeenCalledWith(expect.stringContaining('Mapped'));
      });
    });
  });

  describe('cursor alert actions', () => {
    it('delegates creation and notifies with returned alert name and price', async () => {
      mockAlertManager.createAlertAtCursor.mockResolvedValue(new Alert('', '', 10, 'INFY'));
      mockTradingViewManager.getLastTradedPrice.mockReturnValue(100);

      await handler.createAlertAtCursor();

      expect(mockAlertManager.createAlertAtCursor).toHaveBeenCalled();
      expect(Notifier.red).toHaveBeenCalledWith(expect.stringContaining('INFY'));
    });

    it('does not notify or warn when manager returns null', async () => {
      mockAlertManager.createAlertAtCursor.mockResolvedValue(null);
      await handler.createAlertAtCursor();
      expect(Notifier.success).not.toHaveBeenCalled();
      expect(Notifier.red).not.toHaveBeenCalled();
      expect(Notifier.warn).not.toHaveBeenCalled();
    });

    it('does not report success when deletion returns null', async () => {
      mockAlertManager.deleteAlertAtCursor.mockResolvedValue(null);

      await handler.deleteAlertAtCursor();

      expect(mockAlertManager.deleteAlertAtCursor).toHaveBeenCalled();
      expect(Notifier.red).not.toHaveBeenCalled();
      expect(Notifier.warn).not.toHaveBeenCalled();
    });

    it('reports successful cursor deletion', async () => {
      mockAlertManager.deleteAlertAtCursor.mockResolvedValue(10);

      await handler.deleteAlertAtCursor();

      expect(Notifier.red).toHaveBeenCalledWith('❌ Alert deleted around price: 10');
    });
  });

  describe('handleAlertButton', () => {
    it('creates alert 20% above current price on normal click (no Ctrl)', async () => {
      mockTradingViewManager.getLastTradedPrice.mockReturnValue(100);
      mockAlertManager.createAlertForCurrentTicker = jest.fn().mockResolvedValue({ name: 'INFY' });

      handler.handleAlertButton({ ctrlKey: false } as MouseEvent);

      // Wait for async createHighAlert → createAlertAndNotify → createAlertForCurrentTicker
      await new Promise(process.nextTick);

      expect(mockTradingViewManager.getLastTradedPrice).toHaveBeenCalled();
      expect(mockAlertManager.createAlertForCurrentTicker).toHaveBeenCalled();
      // Price should be 120 (100 * 1.2)
      const priceArg = (mockAlertManager.createAlertForCurrentTicker as jest.Mock).mock.calls[0][0];
      expect(priceArg).toBe(120);
    });

    it('maps current exchange to ticker when Ctrl is pressed', async () => {
      mockTickerManager.setExchange = jest.fn().mockResolvedValue(undefined);

      handler.handleAlertButton({ ctrlKey: true } as MouseEvent);

      await new Promise(process.nextTick);

      expect(mockDomManager.getTicker).toHaveBeenCalled();
      expect(mockDomManager.getCurrentExchange).toHaveBeenCalled();
      expect(mockTickerManager.setExchange).toHaveBeenCalledWith('TV:INFY', 'NSE');
    });
  });

  describe('handleResetAlerts', () => {
    it('notifies success when the manager deletes alerts', async () => {
      mockAlertManager.deleteAlertsForCurrentTicker.mockResolvedValue(true);

      await expect(handler.handleResetAlerts()).resolves.toBeUndefined();

      expect(Notifier.red).toHaveBeenCalledWith('❌ 🚀 All alerts deleted');
      expect(Notifier.warn).not.toHaveBeenCalled();
    });

    it('warns when there are no alerts to delete', async () => {
      mockAlertManager.deleteAlertsForCurrentTicker.mockResolvedValue(false);

      await expect(handler.handleResetAlerts()).resolves.toBeUndefined();

      expect(Notifier.warn).toHaveBeenCalledWith('No alerts found to delete');
      expect(Notifier.red).not.toHaveBeenCalled();
    });

    it('warns with the manager error and resolves when deletion reports a partial failure', async () => {
      mockAlertManager.deleteAlertsForCurrentTicker.mockRejectedValue(
        new Error('Failed to delete alert 2: boom')
      );

      await expect(handler.handleResetAlerts()).resolves.toBeUndefined();

      expect(Notifier.warn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to reset alerts')
      );
      expect(Notifier.red).not.toHaveBeenCalled();
    });
  });
});
