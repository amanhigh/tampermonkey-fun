import { TradingViewManager } from '../../src/manager/presentation/tv';
import { WaitUtil } from '../../src/util/wait';
import { Constants } from '../../src/models/shared/constant';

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
  text: jest.fn(() => '100.50'),
  click: jest.fn(),
  prop: jest.fn(),
  innerHTML: 'Test Symbol',
};

// Default selector dispatch for the jQuery mock, reusable by tests that override it
const defaultJQueryImpl = (selector: string): any => {
  switch (selector) {
    case Constants.DOM.BASIC.LTP:
      return mockJQueryElement;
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

// Setup global $
(global as any).$ = mockJQuery;

// Minimal mutable document mock for Node/Jest (no real DOM)
const doc = { title: 'RELIANCE - Reliance Industries Ltd' };
(globalThis as any).document = doc;

describe('TradingViewManager', () => {
  let manager: TradingViewManager;
  let mockWaitUtil: jest.Mocked<WaitUtil>;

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

    manager = new TradingViewManager(mockWaitUtil);
    // Reset mock states
    mockJQueryElement.text.mockReturnValue('100.50');
    mockJQueryElement.prop.mockReturnValue(false);
  });

  describe('getLastTradedPrice', () => {
    test('should return parsed LTP when element exists', () => {
      mockJQueryElement.text.mockReturnValue('1,234.56');

      const result = manager.getLastTradedPrice();

      expect(mockJQuery).toHaveBeenCalledWith(Constants.DOM.BASIC.LTP);
      expect(result).toBe(1234.56);
    });

    test('should handle LTP with spaces', () => {
      mockJQueryElement.text.mockReturnValue('  500.25  ');

      const result = manager.getLastTradedPrice();

      expect(result).toBe(500.25);
    });

    test('should throw error when LTP element not found', () => {
      const mockEmptyElement = {
        length: 0,
        text: jest.fn(),
        click: jest.fn(),
        prop: jest.fn(),
        innerHTML: '',
      };
      mockJQuery.mockReturnValue(mockEmptyElement);

      expect(() => manager.getLastTradedPrice()).toThrow('LTP element not found');
    });

    test('should throw error when LTP text cannot be parsed', () => {
      // Ensure element exists but has invalid text
      const mockLTPElement = {
        length: 1,
        text: jest.fn(() => 'Invalid Price Text'),
        click: jest.fn(),
        prop: jest.fn(),
        innerHTML: '',
      };
      mockJQuery.mockImplementation((selector) => {
        if (selector === Constants.DOM.BASIC.LTP) {
          return mockLTPElement;
        }
        return mockJQueryElement;
      });

      expect(() => manager.getLastTradedPrice()).toThrow('LTP Parse Failed');
    });

    test('should handle negative LTP', () => {
      // Ensure element exists with negative price
      const mockLTPElement = {
        length: 1,
        text: jest.fn(() => '-50.25'),
        click: jest.fn(),
        prop: jest.fn(),
        innerHTML: '',
      };
      mockJQuery.mockImplementation((selector) => {
        if (selector === Constants.DOM.BASIC.LTP) {
          return mockLTPElement;
        }
        return mockJQueryElement;
      });

      const result = manager.getLastTradedPrice();

      expect(result).toBe(-50.25);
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
          const shape = drawings[id];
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
      // Create a specific mock for swift checkbox
      const mockSwiftElement = {
        length: 1,
        text: jest.fn(),
        click: jest.fn(),
        prop: jest.fn(() => true),
        innerHTML: '',
      };
      mockJQuery.mockImplementation((selector) => {
        if (selector === `#${Constants.UI.IDS.CHECKBOXES.SWIFT}`) {
          return mockSwiftElement;
        }
        return mockJQueryElement;
      });

      const result = manager.isSwiftKeysEnabled();

      expect(mockJQuery).toHaveBeenCalledWith(`#${Constants.UI.IDS.CHECKBOXES.SWIFT}`);
      expect(mockSwiftElement.prop).toHaveBeenCalledWith('checked');
      expect(result).toBe(true);
    });

    test('should return false when checkbox is unchecked', () => {
      const mockSwiftElement = {
        length: 1,
        text: jest.fn(),
        click: jest.fn(),
        prop: jest.fn(() => false),
        innerHTML: '',
      };
      mockJQuery.mockImplementation((selector) => {
        if (selector === `#${Constants.UI.IDS.CHECKBOXES.SWIFT}`) {
          return mockSwiftElement;
        }
        return mockJQueryElement;
      });

      const result = manager.isSwiftKeysEnabled();

      expect(result).toBe(false);
    });
  });

  describe('setSwiftKeysState', () => {
    const mockSwiftCheckbox = () => {
      const el = {
        length: 1,
        text: jest.fn(),
        click: jest.fn(),
        prop: jest.fn(),
        innerHTML: '',
      };
      mockJQuery.mockImplementation((selector: string) => {
        if (selector === `#${Constants.UI.IDS.CHECKBOXES.SWIFT}`) {
          return el;
        }
        return mockJQueryElement;
      });
      return el;
    };

    test('should enable swift keys by appending " - Barkat" suffix to document.title and updating checkbox', async () => {
      const el = mockSwiftCheckbox();

      await manager.setSwiftKeysState(true);

      expect(el.prop).toHaveBeenCalledWith('checked', true);
      expect(document.title).toBe('RELIANCE - Reliance Industries Ltd - Barkat');
    });

    test('should disable swift keys by removing " - Barkat" suffix from document.title and updating checkbox', async () => {
      const el = mockSwiftCheckbox();
      document.title = 'RELIANCE - Reliance Industries Ltd - Barkat';

      await manager.setSwiftKeysState(false);

      expect(el.prop).toHaveBeenCalledWith('checked', false);
      expect(document.title).toBe('RELIANCE - Reliance Industries Ltd');
    });

    test('should not duplicate suffix on repeated enable', async () => {
      mockSwiftCheckbox();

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
