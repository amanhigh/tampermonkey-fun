import { KiteHandler } from '../../src/handler/integrations/kite';
import { IKiteManager } from '../../src/manager/integrations/kite';
import { IWaitUtil } from '../../src/util/wait';
import { IDomManager } from '../../src/manager/presentation/dom';
import { ITradingViewManager } from '../../src/manager/presentation/tv';
import { IUIUtil } from '../../src/util/ui';
import { OrderType } from '../../src/models/integrations/kite';
import { GttRefreshEvent, GttCreateEvent } from '../../src/models/barkat/gtt';

jest.mock('../../src/util/notify', () => ({
  Notifier: {
    info: jest.fn(),
    success: jest.fn(),
    warn: jest.fn(),
    red: jest.fn(),
    message: jest.fn(),
  },
}));

describe('KiteHandler', () => {
  let kiteManagerMock: jest.Mocked<IKiteManager>;
  let waitUtilMock: jest.Mocked<IWaitUtil>;
  let tickerManagerMock: jest.Mocked<IDomManager>;
  let tvManagerMock: jest.Mocked<ITradingViewManager>;
  let uiUtilMock: jest.Mocked<IUIUtil>;
  let handler: KiteHandler;
  const { Notifier } = jest.requireMock('../../src/util/notify');

  beforeEach(() => {
    jest.clearAllMocks();
    kiteManagerMock = {
      createOrder: jest.fn(),
      createGttOrderEvent: jest.fn(),
      createGttDeleteEvent: jest.fn(),
      deleteOrder: jest.fn(),
      getGttRefereshEvent: jest.fn(),
      createGttRefreshEvent: jest.fn(),
      loadOrders: jest.fn(),
      kiteToTv: jest.fn(),
      tvToKite: jest.fn(),
    } as any;
    waitUtilMock = {
      waitJEE: jest.fn(),
    } as any;
    tickerManagerMock = {
      getTicker: jest.fn(),
    } as any;
    tvManagerMock = {
      getLastTradedPrice: jest.fn(),
    } as any;
    uiUtilMock = {
      buildButton: jest.fn(),
    } as any;
    handler = new KiteHandler(
      kiteManagerMock, waitUtilMock, tickerManagerMock, tvManagerMock, uiUtilMock
    );
  });

  it('should create instance with all dependencies', () => {
    expect(handler).toBeDefined();
    expect(handler).toBeInstanceOf(KiteHandler);
  });

  describe('handleGttCreateRequest', () => {
    const request = new GttCreateEvent('TEST', 10, 100, 90, 95, 110);

    it('should notify success when order creation succeeds', async () => {
      kiteManagerMock.createOrder.mockResolvedValue();

      await expect(handler.handleGttCreateRequest(request)).resolves.toBeUndefined();

      expect(Notifier.success).toHaveBeenCalledWith('GTT Order Created: TEST');
      expect(Notifier.warn).not.toHaveBeenCalled();
    });

    it('should notify warning when order creation fails', async () => {
      const managerMessage =
        'Sell GTT created for TEST (Qty: 10, SL/TP: 90/110). Buy not confirmed: Buy failed. Check Kite before retrying.';
      kiteManagerMock.createOrder.mockRejectedValue(new Error(managerMessage));

      await expect(handler.handleGttCreateRequest(request)).resolves.toBeUndefined();

      expect(Notifier.warn).toHaveBeenCalledWith(`Failed to create GTT order: ${managerMessage}`);
      expect(Notifier.success).not.toHaveBeenCalled();
    });
  });

  describe('reloadGttOrders', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should persist refreshed GTT orders and notify success', async () => {
      kiteManagerMock.loadOrders.mockResolvedValue({
        data: [
          {
            status: 'active',
            orders: [{ tradingsymbol: 'M_M', quantity: 10 }],
            type: OrderType.SINGLE,
            id: '1',
            condition: { trigger_values: [100] },
          },
        ],
      });
      kiteManagerMock.kiteToTv.mockReturnValue('M&M');
      kiteManagerMock.createGttRefreshEvent.mockResolvedValue();

      const reload = (handler as any).reloadGttOrders();
      await jest.advanceTimersByTimeAsync(1000);
      await reload;

      expect(kiteManagerMock.createGttRefreshEvent).toHaveBeenCalledTimes(1);
      const refreshEvent = kiteManagerMock.createGttRefreshEvent.mock.calls[0][0] as GttRefreshEvent;
      expect(refreshEvent).toBeInstanceOf(GttRefreshEvent);
      expect(refreshEvent.getCount()).toBe(1);
      const orders = refreshEvent.getOrdersForTicker('M&M');
      expect(orders).toHaveLength(1);
      expect(orders[0].id).toBe('1');
      expect(orders[0].qty).toBe(10);
      expect(Notifier.success).toHaveBeenCalledWith('GTT Map Built. Count: 1');
    });

    it('should warn and leave cached orders unchanged when loading fails', async () => {
      kiteManagerMock.loadOrders.mockRejectedValue(new Error('Kite down'));

      const reload = (handler as any).reloadGttOrders();
      await jest.advanceTimersByTimeAsync(1000);
      await expect(reload).resolves.toBeUndefined();

      expect(Notifier.warn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to refresh GTT orders: Kite down')
      );
      expect(kiteManagerMock.createGttRefreshEvent).not.toHaveBeenCalled();
    });
  });
});
