import { TradeRiskPlugin } from '../../src/manager/barkat/audit/trade_risk_plugin';
import { IKiteRepo } from '../../src/repo/kite';
import { GttRefreshEvent } from '../../src/models/barkat/gtt';
import { Order, OrderType } from '../../src/models/integrations/kite';

describe('TradeRiskPlugin', () => {
  let plugin: TradeRiskPlugin;
  let kiteRepo: jest.Mocked<IKiteRepo>;

  beforeEach(() => {
    kiteRepo = {
      getGttRefereshEvent: jest.fn(),
    } as any;

    plugin = new TradeRiskPlugin(kiteRepo);
  });

  describe('validate', () => {
    it('enforces non-empty id/title', () => {
      expect(() => plugin.validate()).not.toThrow();
      expect(plugin.id).toBe('trade-risk');
      expect(plugin.title).toBe('Trade Risk Multiple');
    });
  });

  describe('run', () => {
    it('returns empty array when no GTT orders exist', async () => {
      const event = new GttRefreshEvent();
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('returns empty array when risk matches full limit (6400)', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=84, qty=400 => risk = |100-84| * 400 = 6400
      const buyOrder = new Order('HDFC', 400, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco1', [84, 120]);
      event.orders = { HDFC: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('returns empty array when risk matches half limit (3200)', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=84, qty=200 => risk = |100-84| * 200 = 3200
      const buyOrder = new Order('TCS', 200, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('TCS', 200, OrderType.TWO_LEG, 'oco1', [84, 120]);
      event.orders = { TCS: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('returns empty array when risk matches double limit (12800)', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=84, qty=800 => risk = |100-84| * 800 = 12800
      const buyOrder = new Order('RELIANCE', 800, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('RELIANCE', 800, OrderType.TWO_LEG, 'oco1', [84, 120]);
      event.orders = { RELIANCE: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it.each([
      { label: 'half (₹3200 budget)', qty: 3 },
      { label: 'full (₹6400 budget)', qty: 7 },
      { label: 'double (₹12800 budget)', qty: 13 },
    ])('accepts CERA quantity $qty for $label', async ({ qty }) => {
      const event = new GttRefreshEvent();
      // entry=4253.60, stop=3292.05 => risk/share = 961.55
      const buyOrder = new Order('CERA', qty, OrderType.SINGLE, 'buy1', [4253.6]);
      const ocoOrder = new Order('CERA', qty, OrderType.TWO_LEG, 'oco1', [3292.05, 5000]);
      event.orders = { CERA: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it.each([
      { label: 'between half and full', qty: 6 },
      { label: 'between full and double', qty: 8 },
      { label: 'above double', qty: 14 },
    ])('flags CERA quantity $qty ($label) as INVALID_RISK_MULTIPLE', async ({ qty }) => {
      const event = new GttRefreshEvent();
      // entry=4253.60, stop=3292.05 => risk/share = 961.55
      const expectedRisk = Math.round(961.55 * qty * 100) / 100;
      const buyOrder = new Order('CERA', qty, OrderType.SINGLE, 'buy1', [4253.6]);
      const ocoOrder = new Order('CERA', qty, OrderType.TWO_LEG, 'oco1', [3292.05, 5000]);
      event.orders = { CERA: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0].code).toBe('INVALID_RISK_MULTIPLE');
      expect(results[0].target).toBe('CERA');
      expect(results[0].data).toMatchObject({
        tvTicker: 'CERA',
        quantity: qty,
        computedRisk: expectedRisk,
      });
    });

    it('flags zero risk per share as INVALID_RISK_MULTIPLE', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=100 => risk/share = 0, risk = 0
      const buyOrder = new Order('HDFC', 10, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('HDFC', 10, OrderType.TWO_LEG, 'oco1', [100, 120]);
      event.orders = { HDFC: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0].code).toBe('INVALID_RISK_MULTIPLE');
      expect(results[0].data).toMatchObject({
        tvTicker: 'HDFC',
        quantity: 10,
        computedRisk: 0,
      });
    });

    it('allows ±1% tolerance on risk', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=84, qty=398 => risk = 16 * 398 = 6368 (within 1% of 6400)
      const buyOrder = new Order('INFY', 398, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('INFY', 398, OrderType.TWO_LEG, 'oco1', [84, 120]);
      event.orders = { INFY: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('emits FAIL for non-standard risk multiple', async () => {
      const event = new GttRefreshEvent();
      // entry=100, stop=90, qty=300 => risk = 10 * 300 = 3000 (not 3200, 6400 or 12800)
      const buyOrder = new Order('SBIN', 300, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('SBIN', 300, OrderType.TWO_LEG, 'oco1', [90, 120]);
      event.orders = { SBIN: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0].target).toBe('SBIN');
      expect(results[0].code).toBe('INVALID_RISK_MULTIPLE');
      expect(results[0].severity).toBe('HIGH');
      expect(results[0].data).toMatchObject({
        tvTicker: 'SBIN',
        orderId: 'oco1',
        entry: 100,
        stop: 90,
        quantity: 300,
        computedRisk: 3000,
        expectedMultiples: [3200, 6400, 12800],
      });
    });

    it('skips two-leg orders without corresponding single-leg buy order', async () => {
      const event = new GttRefreshEvent();
      // Only OCO order, no buy order
      const ocoOrder = new Order('LT', 100, OrderType.TWO_LEG, 'oco1', [90, 120]);
      event.orders = { LT: [ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('skips single-leg orders (only checks two-leg OCO)', async () => {
      const event = new GttRefreshEvent();
      const buyOrder = new Order('ITC', 100, OrderType.SINGLE, 'buy1', [200]);
      event.orders = { ITC: [buyOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('handles multiple tickers with mixed compliance', async () => {
      const event = new GttRefreshEvent();
      // HDFC: valid risk (6400)
      const hdfcBuy = new Order('HDFC', 400, OrderType.SINGLE, 'buy1', [100]);
      const hdfcOco = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco1', [84, 120]);
      // SBIN: invalid risk (3000)
      const sbinBuy = new Order('SBIN', 300, OrderType.SINGLE, 'buy2', [100]);
      const sbinOco = new Order('SBIN', 300, OrderType.TWO_LEG, 'oco2', [90, 120]);
      event.orders = {
        HDFC: [hdfcBuy, hdfcOco],
        SBIN: [sbinBuy, sbinOco],
      };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0].target).toBe('SBIN');
    });

    it('pairs multiple setups by quantity regardless of order', async () => {
      const event = new GttRefreshEvent();
      // qty 400: entry=100, stop=84 => risk = 16 * 400 = 6400 (valid)
      const buy400 = new Order('HDFC', 400, OrderType.SINGLE, 'buy400', [100]);
      const oco400 = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco400', [84, 120]);
      // qty 200: entry=120, stop=104 => risk = 16 * 200 = 3200 (valid)
      const buy200 = new Order('HDFC', 200, OrderType.SINGLE, 'buy200', [120]);
      const oco200 = new Order('HDFC', 200, OrderType.TWO_LEG, 'oco200', [104, 140]);
      // Arrange so the old first-single behavior would mispair oco200 with buy400
      event.orders = { HDFC: [buy400, oco200, buy200, oco400] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('reports only the genuinely invalid setup when multiple quantities exist', async () => {
      const event = new GttRefreshEvent();
      // qty 400: entry=100, stop=84 => risk = 6400 (valid)
      const buy400 = new Order('HDFC', 400, OrderType.SINGLE, 'buy400', [100]);
      const oco400 = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco400', [84, 120]);
      // qty 300: entry=100, stop=90 => risk = 3000 (invalid)
      const buy300 = new Order('HDFC', 300, OrderType.SINGLE, 'buy300', [100]);
      const oco300 = new Order('HDFC', 300, OrderType.TWO_LEG, 'oco300', [90, 120]);
      event.orders = { HDFC: [buy300, oco400, buy400, oco300] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0].code).toBe('INVALID_RISK_MULTIPLE');
      expect(results[0].data).toMatchObject({
        tvTicker: 'HDFC',
        orderId: 'oco300',
        entry: 100,
        stop: 90,
        computedRisk: 3000,
      });
    });

    it('skips two-leg order whose quantity has no matching single-leg buy', async () => {
      const event = new GttRefreshEvent();
      // Buy is qty 400, OCO is qty 100 => no matching quantity group pair
      const buyOrder = new Order('HDFC', 400, OrderType.SINGLE, 'buy1', [100]);
      const ocoOrder = new Order('HDFC', 100, OrderType.TWO_LEG, 'oco1', [90, 120]);
      event.orders = { HDFC: [buyOrder, ocoOrder] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toEqual([]);
    });

    it('flags ambiguous pairing when duplicate single-leg candidates share a quantity', async () => {
      const event = new GttRefreshEvent();
      const buy1 = new Order('HDFC', 400, OrderType.SINGLE, 'buy1', [100]);
      const buy2 = new Order('HDFC', 400, OrderType.SINGLE, 'buy2', [110]);
      const oco = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco1', [84, 120]);
      event.orders = { HDFC: [buy1, buy2, oco] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        code: 'AMBIGUOUS_GTT_PAIR',
        target: 'HDFC',
        severity: 'MEDIUM',
        data: {
          tvTicker: 'HDFC',
          quantity: 400,
          buyOrderIds: ['buy1', 'buy2'],
          sellOrderIds: ['oco1'],
        },
      });
      expect(results[0].data).not.toHaveProperty('orderId');
      expect(results.some((r) => r.code === 'INVALID_RISK_MULTIPLE')).toBe(false);
    });

    it('flags ambiguous pairing when duplicate two-leg candidates share a quantity', async () => {
      const event = new GttRefreshEvent();
      const buy = new Order('HDFC', 400, OrderType.SINGLE, 'buy1', [100]);
      const oco1 = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco1', [84, 120]);
      const oco2 = new Order('HDFC', 400, OrderType.TWO_LEG, 'oco2', [90, 120]);
      event.orders = { HDFC: [buy, oco1, oco2] };
      kiteRepo.getGttRefereshEvent.mockResolvedValue(event);

      const results = await plugin.run();

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        code: 'AMBIGUOUS_GTT_PAIR',
        target: 'HDFC',
        severity: 'MEDIUM',
        data: {
          tvTicker: 'HDFC',
          quantity: 400,
          buyOrderIds: ['buy1'],
          sellOrderIds: ['oco1', 'oco2'],
        },
      });
      expect(results[0].data).not.toHaveProperty('orderId');
      expect(results.some((r) => r.code === 'INVALID_RISK_MULTIPLE')).toBe(false);
    });

    it('throws error when targets provided', async () => {
      await expect(plugin.run(['HDFC'])).rejects.toThrow('does not support targeted mode');
    });
  });
});
