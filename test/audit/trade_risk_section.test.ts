import { TradeRiskSection } from '../../src/handler/barkat/audit/trade_risk_section';
import { IAudit, AuditResult } from '../../src/models/barkat/audit/audit';
import { ITickerHandler } from '../../src/handler/barkat/market/ticker';
import { IKiteManager } from '../../src/manager/integrations/kite';
import { Notifier } from '../../src/util/notify';

describe('TradeRiskSection', () => {
  let section: TradeRiskSection;
  let mockPlugin: IAudit;
  let mockTickerHandler: Partial<ITickerHandler>;
  let mockKiteManager: Partial<IKiteManager>;
  let notifySuccessSpy: jest.SpyInstance;
  let notifyWarnSpy: jest.SpyInstance;

  const createResult = (tvTicker: string, orderId: string): AuditResult => ({
    code: 'INVALID_RISK_MULTIPLE',
    target: tvTicker,
    severity: 'HIGH',
    data: { tvTicker, orderId, entry: 100, stop: 90, quantity: 50, computedRisk: 500, expectedMultiples: [3200, 6400] },
  });

  const createAmbiguousResult = (tvTicker: string, quantity: number): AuditResult => ({
    code: 'AMBIGUOUS_GTT_PAIR',
    target: tvTicker,
    severity: 'MEDIUM',
    data: { tvTicker, quantity, buyOrderIds: ['buy-1', 'buy-2'], sellOrderIds: ['oco-1'] },
  });

  beforeEach(() => {
    mockPlugin = {
      id: 'trade-risk',
      title: 'Trade Risk Multiple',
      validate: jest.fn(),
      run: jest.fn().mockResolvedValue([]),
    };

    mockTickerHandler = { openTicker: jest.fn() };
    mockKiteManager = { deleteOrder: jest.fn().mockResolvedValue(undefined) };

    notifySuccessSpy = jest.spyOn(Notifier, 'success').mockImplementation();
    notifyWarnSpy = jest.spyOn(Notifier, 'warn').mockImplementation();

    section = new TradeRiskSection(mockPlugin, mockTickerHandler as ITickerHandler, mockKiteManager as IKiteManager);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Section Properties', () => {
    test('has correct id', () => expect(section.id).toBe('trade-risk'));
    test('has correct title', () => expect(section.title).toBe('Trade Risk Multiple'));
    test('has pagination limit', () => expect(section.limit).toBe(10));
    test('has plugin reference', () => expect(section.plugin).toBe(mockPlugin));
    test('has onFixAll handler', () => expect(section.onFixAll).toBeDefined());
  });

  describe('onLeftClick', () => {
    test('opens tvTicker in TradingView', async () => {
      await section.onLeftClick(createResult('HDFC', 'ord-1'));
      expect(mockTickerHandler.openTicker).toHaveBeenCalledWith('HDFC');
    });
  });

  describe('onRightClick', () => {
    test('deletes all orders for the same ticker', async () => {
      // Populate allResults via headerFormatter
      const results = [createResult('HDFC', 'ord-1'), createResult('HDFC', 'ord-2'), createResult('TCS', 'ord-3')];
      section.headerFormatter(results);

      await expect(section.onRightClick(createResult('HDFC', 'ord-1'))).resolves.toBe(true);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-1');
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-2');
      expect(mockKiteManager.deleteOrder).not.toHaveBeenCalledWith('ord-3');
      expect(notifySuccessSpy).toHaveBeenCalledWith('✓ Deleted 2 order(s) for HDFC');
    });

    test('deletes single order when only one for ticker', async () => {
      section.headerFormatter([createResult('HDFC', 'ord-1')]);
      await expect(section.onRightClick(createResult('HDFC', 'ord-1'))).resolves.toBe(true);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-1');
      expect(notifySuccessSpy).toHaveBeenCalledWith('✓ Deleted 1 order(s) for HDFC');
    });

    test('warns and does not delete for ambiguous pairing', async () => {
      const ambiguous = createAmbiguousResult('HDFC', 400);
      section.headerFormatter([ambiguous]);

      await expect(section.onRightClick(ambiguous)).resolves.toBe(false);
      expect(notifyWarnSpy).toHaveBeenCalled();
      expect(notifyWarnSpy.mock.calls[0][0]).toContain('HDFC');
      expect(mockKiteManager.deleteOrder).not.toHaveBeenCalled();
    });

    test('warns when no order ID found in allResults', async () => {
      section.headerFormatter([]);
      const result: AuditResult = {
        code: 'INVALID_RISK_MULTIPLE',
        target: 'HDFC',
        severity: 'HIGH',
        data: { tvTicker: 'HDFC' },
      };
      await expect(section.onRightClick(result)).resolves.toBe(false);
      expect(notifyWarnSpy).toHaveBeenCalled();
      expect(mockKiteManager.deleteOrder).not.toHaveBeenCalled();
    });
  });

  describe('onFixAll', () => {
    test('deletes all non-compliant orders', async () => {
      const results = [createResult('HDFC', 'ord-1'), createResult('TCS', 'ord-2')];
      await section.onFixAll!(results);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledTimes(2);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-1');
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-2');
      expect(notifySuccessSpy).toHaveBeenCalled();
    });

    test('does not delete ambiguous pair findings', async () => {
      const results = [createResult('HDFC', 'ord-1'), createAmbiguousResult('TCS', 400)];
      await section.onFixAll!(results);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledTimes(1);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledWith('ord-1');
    });

    test('skips results without order ID', async () => {
      const results: AuditResult[] = [
        createResult('HDFC', 'ord-1'),
        { code: 'X', target: 'BAD', severity: 'HIGH', data: {} },
      ];
      await section.onFixAll!(results);
      expect(mockKiteManager.deleteOrder).toHaveBeenCalledTimes(1);
    });
  });

  describe('headerFormatter', () => {
    test('shows success when no results', () => {
      expect(section.headerFormatter([])).toContain('No trade risk multiple issues');
    });

    test('shows count when results present', () => {
      expect(section.headerFormatter([createResult('HDFC', 'ord-1')])).toContain('1');
    });

    test('shows manual review count when ambiguous results present', () => {
      const html = section.headerFormatter([createResult('HDFC', 'ord-1'), createAmbiguousResult('TCS', 400)]);
      expect(html).toContain('1 need manual review');
    });
  });
});
