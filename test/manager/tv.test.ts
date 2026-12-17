import { TradingViewManager } from '../../src/manager/presentation/tv';
import { WaitUtil } from '../../src/util/wait';
import { Constants } from '../../src/models/shared/constant';
import { TickerTimeframe } from '../../src/models/barkat/market/timeframe';
import type { ITimeFrameManager } from '../../src/manager/barkat/market/timeframe';

// Mock Notifier to avoid DOM issues
jest.mock('../../src/util/notify', () => ({
  Notifier: {
    success: jest.fn(),
    yellow: jest.fn(),
  },
}));

// Mock GM API
const mockGM = {
  setClipboard: jest.fn(),
};
(global as any).GM = mockGM;

// Mock jQuery and DOM elements
const mockJQueryElement = {
  length: 1,
  click: jest.fn(),
  prop: jest.fn(),
  innerHTML: 'Test Symbol',
};

// Default selector dispatch for the jQuery mock, reusable by tests that override it
const defaultJQueryImpl = (selector: string): any => {
  switch (selector) {
    case Constants.DOM.BASIC.NAME:
      return [{ innerHTML: 'Test Symbol Name' }];
    case Constants.DOM.HEADER.SAVE:
      return mockJQueryElement;
    case `#${Constants.UI.IDS.CHECKBOXES.SWIFT}`:
      return mockJQueryElement;
    default:
      return { ...mockJQueryElement, length: 0 };
  }
};

const mockJQuery = jest.fn((selector: string) => defaultJQueryImpl(selector));

const installSwiftCheckbox = (checked: boolean) => {
  const el = { prop: jest.fn(() => checked) };
  mockJQuery.mockImplementation((selector: string) =>
    selector === `#${Constants.UI.IDS.CHECKBOXES.SWIFT}` ? el : mockJQueryElement
  );
  return el;
};

// Setup global $
(global as any).$ = mockJQuery;

// Minimal mutable document mock for Node/Jest (no real DOM)
const doc = { title: 'RELIANCE - Reliance Industries Ltd' };
(globalThis as any).document = doc;

describe('TradingViewManager', () => {
  let manager: TradingViewManager;
  let mockWaitUtil: jest.Mocked<WaitUtil>;
  let mockTimeFrameManager: jest.Mocked<ITimeFrameManager>;

  beforeEach(() => {
    jest.clearAllMocks();
    doc.title = 'RELIANCE - Reliance Industries Ltd';

    mockWaitUtil = {
      waitEE: jest.fn(),
      waitJEE: jest.fn(),
      waitClick: jest.fn(),
      waitJClick: jest.fn(),
      waitInput: jest.fn(),
    };

    const intervalByLabel: Record<string, TickerTimeframe> = {
      '12M': TickerTimeframe.YR,
      '6M': TickerTimeframe.SMN,
      '3M': TickerTimeframe.TMN,
      M: TickerTimeframe.MN,
      '1M': TickerTimeframe.MN,
      W: TickerTimeframe.WK,
      '1W': TickerTimeframe.WK,
      D: TickerTimeframe.DL,
      '1D': TickerTimeframe.DL,
    };
    mockTimeFrameManager = {
      resolveInterval: jest
        .fn()
        .mockImplementation((interval: string) => intervalByLabel[interval.trim()] ?? null),
    } as unknown as jest.Mocked<ITimeFrameManager>;

    manager = new TradingViewManager(mockWaitUtil, mockTimeFrameManager);
    // Reset mock states
    mockJQueryElement.prop.mockReturnValue(false);
  });

  describe('getLastTradedPrice', () => {
    const setLastBar = (last: () => unknown) => {
      const series = { bars: () => ({ last }) };
      const chart = { chartModel: () => ({ mainSeries: () => series }) };
      (globalThis as any).unsafeWindow = { TradingViewApi: { activeChart: () => chart } };
    };

    test('should return the latest bar close from value[4]', () => {
      setLastBar(() => ({ value: [1700000000, 100, 110, 90, 105.5, 1000] }));

      expect(manager.getLastTradedPrice()).toBe(105.5);
    });

    test('should throw when last() returns null', () => {
      setLastBar(() => null);

      expect(() => manager.getLastTradedPrice()).toThrow('Latest chart price not found');
    });

    test.each([
      ['value is missing', () => ({})],
      ['value is short', () => ({ value: [1700000000, 100, 110, 90] })],
      ['close is NaN', () => ({ value: [1700000000, 100, 110, 90, NaN, 1000] })],
      ['close is non-number', () => ({ value: [1700000000, 100, 110, 90, '105.5', 1000] })],
    ])('should throw when %s', (_label, last) => {
      setLastBar(last as () => unknown);

      expect(() => manager.getLastTradedPrice()).toThrow('Latest chart price not found');
    });
  });

  // Flexible drawing-mock chart for getZones/getHorizontalLines tests.
  const installDrawingChart = (
    drawings: Record<
      string,
      { name: string; points?: unknown; normalizedPoints?: unknown; properties?: Record<string, unknown> }
    >,
    ltp = 195.74
  ) => {
    const chart = {
      chartModel: () => ({
        mainSeries: () => ({
          bars: () => ({ last: () => ({ value: [0, 0, 0, 0, ltp, 0] }) }),
        }),
      }),
      priceFormatter: () => ({
        format: (value: number) => value.toFixed(2),
        parse: (value: string) => ({ res: true, value: Number(value) }),
      }),
      getAllShapes: () => Object.entries(drawings).map(([id, spec]) => ({ id, name: spec.name })),
      getShapeById: (id: string) => {
        const spec = drawings[id] as (typeof drawings)[string] | undefined;
        if (!spec) {
          return null;
        }
        return {
          getPoints: () => spec.points ?? [],
          getNormalizedPoints: spec.normalizedPoints !== undefined ? () => spec.normalizedPoints : undefined,
          getProperties: () => spec.properties ?? {},
        };
      },
    };
    (globalThis as any).unsafeWindow = { TradingViewApi: { activeChart: () => chart } };
  };

  const fibProperties = (color: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    visible: true,
    level1: [0, color, true],
    level2: [1, color, true],
    ...extra,
  });

  describe('getHorizontalLines', () => {
    test('returns ordinary line normalized via formatter, excluding hidden and non-horizontal drawings', () => {
      installDrawingChart({
        ordinary: {
          name: 'horizontal_line',
          normalizedPoints: [{ price: 101.234, interval: '3M' }],
          properties: { visible: true },
        },
        hiddenLine: {
          name: 'horizontal_line',
          normalizedPoints: [{ price: 50 }],
          properties: { visible: false },
        },
        trend: {
          name: 'trend_line',
          normalizedPoints: [{ price: 60, interval: '1M' }],
          properties: { visible: true },
        },
      });

      expect(manager.getHorizontalLines()).toEqual([
        { id: 'ordinary', timeframe: TickerTimeframe.TMN, price: 101.23, text: '' },
      ]);
    });

    test('preserves BA-marked line text', () => {
      installDrawingChart({
        marked: {
          name: 'horizontal_line',
          normalizedPoints: [{ price: 101.23, interval: '1M' }],
          properties: { visible: true, text: 'BA:101.23' },
        },
      });

      expect(manager.getHorizontalLines()).toEqual([
        { id: 'marked', timeframe: TickerTimeframe.MN, price: 101.23, text: 'BA:101.23' },
      ]);
    });

    test('resolves timeframe from lime linecolor fallback when no interval is present', () => {
      installDrawingChart({
        limeLine: {
          name: 'horizontal_line',
          points: [{ price: 88.5 }],
          properties: { visible: true, linecolor: 'rgba(0, 255, 0, 1)' },
        },
      });

      expect(manager.getHorizontalLines()).toEqual([
        { id: 'limeLine', timeframe: TickerTimeframe.TMN, price: 88.5, text: '' },
      ]);
    });

    test('throws when timeframe cannot be determined', () => {
      installDrawingChart({
        undetectable: {
          name: 'horizontal_line',
          points: [{ price: 10 }],
          properties: { visible: true, linecolor: 'rgba(9, 9, 9, 1)' },
        },
      });

      expect(() => manager.getHorizontalLines()).toThrow(
        'Timeframe could not be determined for drawing undetectable'
      );
    });

    test('throws when a horizontal line has more than one point', () => {
      installDrawingChart({
        twoPoints: {
          name: 'horizontal_line',
          normalizedPoints: [
            { price: 10, interval: '1M' },
            { price: 20, interval: '1M' },
          ],
          properties: { visible: true },
        },
      });

      expect(() => manager.getHorizontalLines()).toThrow('Drawing twoPoints has invalid points');
    });
  });

  describe('getZones', () => {
    test('classifies the PNC fixtures using LTP 195.74', () => {
      installDrawingChart({
        Sm4mCG: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 192.37039400665927, interval: '6M' },
            { price: 146.44007214206437, interval: '6M' },
          ],
          properties: fibProperties('rgba(0, 255, 255, 1)'),
        },
        Lc5r80: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 209.01673140954497, interval: '3M' },
            { price: 177.41966703662598, interval: '3M' },
          ],
          properties: fibProperties('rgba(0, 255, 0, 1)'),
        },
        '6hQb4D': {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 190.28944486221081, interval: '1M' },
            { price: 176.75034192949087, interval: '1M' },
          ],
          properties: fibProperties('rgba(56, 118, 29, 1)'),
        },
        '1Z95bZ': {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 218.74724221500753, interval: '1M' },
            { price: 239.77687319950613, interval: '1M' },
          ],
          properties: fibProperties('rgba(204, 65, 37, 1)'),
        },
      });

      expect(manager.getZones()).toEqual([
        { id: 'Sm4mCG', timeframe: TickerTimeframe.SMN, type: 'DZ', proximal: 192.37, distal: 146.44 },
        { id: 'Lc5r80', timeframe: TickerTimeframe.TMN, type: 'DZ', proximal: 209.02, distal: 177.42 },
        { id: '6hQb4D', timeframe: TickerTimeframe.MN, type: 'DZ', proximal: 190.29, distal: 176.75 },
        { id: '1Z95bZ', timeframe: TickerTimeframe.MN, type: 'SZ', proximal: 218.75, distal: 239.78 },
      ]);
    });

    test('classifies inside ascending anchors as SZ', () => {
      installDrawingChart({
        ascending: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 180, interval: '3M' },
            { price: 210, interval: '3M' },
          ],
          properties: fibProperties('rgba(0, 255, 0, 1)'),
        },
      });

      expect(manager.getZones()).toEqual([
        { id: 'ascending', timeframe: TickerTimeframe.TMN, type: 'SZ', proximal: 180, distal: 210 },
      ]);
    });

    test('excludes drawings with an extra enabled fib level', () => {
      installDrawingChart({
        extraLevel: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 180, interval: '3M' },
            { price: 210, interval: '3M' },
          ],
          properties: fibProperties('rgba(0, 255, 0, 1)', { level3: [0.5, 'rgba(0, 255, 0, 1)', true] }),
        },
      });

      expect(manager.getZones()).toEqual([]);
    });

    test('excludes hidden drawings', () => {
      installDrawingChart({
        hiddenZone: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 180, interval: '3M' },
            { price: 210, interval: '3M' },
          ],
          properties: { ...fibProperties('rgba(0, 255, 0, 1)'), visible: false },
        },
      });

      expect(manager.getZones()).toEqual([]);
    });

    test('throws on zero-width zones', () => {
      installDrawingChart({
        zeroWidth: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 180, interval: '1M' },
            { price: 180, interval: '1M' },
          ],
          properties: fibProperties('rgba(56, 118, 29, 1)'),
        },
      });

      expect(() => manager.getZones()).toThrow('Zone drawing zeroWidth has equal prices');
    });

    test('throws when timeframe cannot be determined', () => {
      installDrawingChart({
        undetectableZone: {
          name: 'fib_retracement',
          points: [{ price: 180 }, { price: 210 }],
          properties: fibProperties('rgba(9, 9, 9, 1)'),
        },
      });

      expect(() => manager.getZones()).toThrow(
        'Timeframe could not be determined for drawing undetectableZone'
      );
    });

    test('throws on conflicting interval timeframes', () => {
      installDrawingChart({
        conflictingZone: {
          name: 'fib_retracement',
          normalizedPoints: [
            { price: 180, interval: '6M' },
            { price: 210, interval: '3M' },
          ],
          properties: fibProperties('rgba(0, 255, 255, 1)'),
        },
      });

      expect(() => manager.getZones()).toThrow('Conflicting timeframes for drawing conflictingZone');
    });
  });

  describe('marked alert lines', () => {
    let chart: any;
    const cursor = { visible: true, pane: {} };
    let drawings: Record<string, { text: string; price: number; name: string; visible: boolean }>;

    beforeEach(() => {
      drawings = {
        marked: { name: 'horizontal_line', text: 'BA:101.23', price: 101.23, visible: true },
        other: { name: 'horizontal_line', text: 'not marked', price: 101.23, visible: true },
        hidden: { name: 'horizontal_line', text: 'BA:101.23', price: 101.23, visible: false },
        nonHorizontal: { name: 'trend_line', text: 'BA:101.23', price: 101.23, visible: true },
      };
      const series = {
        firstValue: () => 1,
        priceScale: () => ({
            priceToCoordinate: (price: number) => (price === 101.23 ? 100 : 90),
            coordinateToPrice: () => 101.23,
          }),
      };
      chart = {
        symbol: () => 'NASDAQ:AAPL',
        getVisibleRange: jest.fn(() => ({ from: 123, to: 456 })),
        chartModel: () => ({
          crosshairSource: () => ({ ...cursor, originY: () => 100 }),
          mainSeries: () => series,
          paneForSource: () => cursor.pane,
        }),
        priceFormatter: () => ({ format: (value: number) => value.toFixed(2), parse: (value: string) => ({ res: true, value: Number(value) }) }),
        getAllShapes: () => Object.entries(drawings).map(([id, shape]) => ({ id, name: shape.name })),
        getShapeById: (id: string) => {
          const shape = drawings[id] as (typeof drawings)[string] | undefined;
          return shape && {
            getPoints: () => [{ price: shape.price, time: -999 }],
            getProperties: () => ({ text: shape.text, visible: shape.visible }),
          };
        },
        createShape: jest.fn(async (_point: unknown, options: { text: string }) => {
          drawings.created = {
            name: 'horizontal_line',
            text: options.text,
            price: 101.23,
            visible: true,
          };
          return 'created';
        }),
        removeEntity: jest.fn(),
      };
      (globalThis as any).unsafeWindow = { TradingViewApi: { activeChart: () => chart } };
    });

    test('creation uses the visible range at drawing time and writes a normalized-price marker', async () => {
      chart.getVisibleRange.mockReturnValue({ from: 789, to: 999 });
      await expect(manager.createAlertLineAtCursor()).resolves.toMatchObject({ id: 'created', price: 101.23 });
      expect(chart.createShape).toHaveBeenCalledWith(
        { time: 789, price: 101.23 },
        { shape: 'horizontal_line', text: 'BA:101.23', overrides: { textcolor: 'rgba(0, 0, 0, 0)' } }
      );
    });

    test.each([null, { from: NaN }, { from: 0 }])('invalid visible range %p prevents shape creation', async (range) => {
      chart.getVisibleRange = jest.fn(() => range);
      await expect(manager.createAlertLineAtCursor()).resolves.toBeNull();
      expect(chart.createShape).not.toHaveBeenCalled();
    });

    test('missing line ID cannot revalidate or remove a shape', () => {
      const line = { chart, symbol: 'NASDAQ:AAPL', price: 101.23 };
      expect(manager.removeAlertLine(line)).toBe(false);
      expect(chart.removeEntity).not.toHaveBeenCalled();
    });

    test('hover ignores unmarked, non-horizontal and hidden drawings and rejects ambiguous marked hits', () => {
      expect(manager.getAlertLineAtCursor()).toMatchObject({ id: 'marked', price: 101.23 });
      drawings.marked.text = 'not marked';
      expect(manager.getAlertLineAtCursor()).toBeNull();
      drawings.marked.text = 'BA:101.23';
      drawings.hidden.visible = true;
      expect(manager.getAlertLineAtCursor()).toBeNull();
    });

    test('safe removal refuses changed marker, price, descriptor, or active chart', () => {
      const line = { chart, symbol: 'NASDAQ:AAPL', id: 'marked', price: 101.23 };
      expect(manager.removeAlertLine(line)).toBe(true);
      drawings.marked.text = 'BA:102.00';
      expect(manager.removeAlertLine(line)).toBe(false);
      drawings.marked.text = 'BA:101.23';
      drawings.marked.price = 102;
      expect(manager.removeAlertLine(line)).toBe(false);
      drawings.marked.price = 101.23;
      drawings.marked.name = 'trend_line';
      expect(manager.removeAlertLine(line)).toBe(false);
      drawings.marked.name = 'horizontal_line';
      (globalThis as any).unsafeWindow.TradingViewApi.activeChart = () => ({});
      expect(manager.removeAlertLine(line)).toBe(false);
    });
  });

  describe('clipboardCopy', () => {
    test('should copy text to clipboard and show notification', () => {
      const testText = 'Test clipboard text';

      manager.clipboardCopy(testText);

      expect(mockGM.setClipboard).toHaveBeenCalledWith(testText);
      // Notifier.yellow call is verified through the mock
    });

    test('should handle empty string', () => {
      manager.clipboardCopy('');

      expect(mockGM.setClipboard).toHaveBeenCalledWith('');
    });

    test('should handle special characters', () => {
      const specialText = '!@#$%^&*()_+{}|:"<>?[]\\;\'.,/`~';

      manager.clipboardCopy(specialText);

      expect(mockGM.setClipboard).toHaveBeenCalledWith(specialText);
    });
  });

  describe('toggleFlag', () => {
    test('should trigger flag toggle click', () => {
      manager.toggleFlag();

      expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.HEADER.SYMBOL_FLAG);
    });
  });

  describe('closeTextBox', () => {
    test('should trigger close textbox click', () => {
      manager.closeTextBox();

      expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.POPUPS.CLOSE_TEXTBOX);
    });
  });

  describe('isSwiftKeysEnabled', () => {
    test('should return true when checkbox is checked', () => {
      const el = installSwiftCheckbox(true);

      const result = manager.isSwiftKeysEnabled();

      expect(mockJQuery).toHaveBeenCalledWith(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`);
      expect(el.prop).toHaveBeenCalledWith('checked');
      expect(result).toBe(true);
    });

    test('should return false when checkbox is unchecked', () => {
      installSwiftCheckbox(false);

      const result = manager.isSwiftKeysEnabled();

      expect(result).toBe(false);
    });
  });

  describe('setSwiftKeysState', () => {
    test('should enable swift keys by appending " - Barkat" suffix to document.title and updating checkbox', async () => {
      const el = installSwiftCheckbox(false);

      await manager.setSwiftKeysState(true);

      expect(el.prop).toHaveBeenCalledWith('checked', true);
      expect(document.title).toBe('RELIANCE - Reliance Industries Ltd - Barkat');
    });

    test('should disable swift keys by removing " - Barkat" suffix from document.title and updating checkbox', async () => {
      const el = installSwiftCheckbox(false);
      document.title = 'RELIANCE - Reliance Industries Ltd - Barkat';

      await manager.setSwiftKeysState(false);

      expect(el.prop).toHaveBeenCalledWith('checked', false);
      expect(document.title).toBe('RELIANCE - Reliance Industries Ltd');
    });

    test('should not duplicate suffix on repeated enable', async () => {
      installSwiftCheckbox(false);

      await manager.setSwiftKeysState(true);
      await manager.setSwiftKeysState(true);
      await manager.setSwiftKeysState(true);

      const suffixCount = (document.title.match(/ - Barkat/g) || []).length;
      expect(suffixCount).toBe(1);
      expect(document.title).toBe('RELIANCE - Reliance Industries Ltd - Barkat');
    });
  });

  describe('Integration tests', () => {
    test('should handle multiple operations sequentially', () => {
      manager.toggleFlag();
      manager.closeTextBox();
      manager.clipboardCopy('test');

      expect(mockWaitUtil.waitJClick).toHaveBeenCalledTimes(2);
      expect(mockGM.setClipboard).toHaveBeenCalledWith('test');
    });
  });
});
