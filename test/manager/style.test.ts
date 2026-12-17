import { StyleManager, IStyleManager } from '../../src/manager/presentation/style';
import { ITimeFrameManager } from '../../src/manager/barkat/market/timeframe';
import { WaitUtil } from '../../src/util/wait';
import { IObserveUtil } from '../../src/util/observer';
import { TickerTimeframe, Timeframe } from '../../src/models/barkat/market/timeframe';
import { Constants } from '../../src/models/shared/constant';

const mockJQueryElement = { length: 1, trigger: jest.fn().mockReturnThis() };
const mockJQuery = jest.fn(() => mockJQueryElement);
(global as any).$ = mockJQuery;

class MockKeyboardEvent {
  constructor(
    public readonly type: string,
    public readonly init: KeyboardEventInit
  ) {}
}
(global as any).KeyboardEvent = MockKeyboardEvent;

class MockObserver {
  readonly disconnect = jest.fn();
  constructor(
    public readonly target: Element,
    public readonly callback: () => void
  ) {}
}

/** Records every observer the manager subscribes through the injected util. */
const observers: MockObserver[] = [];
const mockObserveUtil = {
  attributeObserver: jest.fn(),
  nodeObserver: jest.fn((target: Element, callback: () => void) => {
    const observer = new MockObserver(target, callback);
    observers.push(observer);
    return observer as unknown as MutationObserver;
  }),
} as unknown as jest.Mocked<IObserveUtil>;

type FakeLabel = { textContent: string; closest: jest.Mock };
type FakeRow = { click: jest.Mock };

let opener: { dispatchEvent: jest.Mock } | null;
let menu: { querySelectorAll: jest.Mock } | null;
let toolbarRoot: object | null;
let portalRoot: object | null;

const mockQuerySelector = jest.fn((selector: string) => {
  if (selector === Constants.DOM.TOOLBARS.STYLE) return opener;
  if (selector === Constants.DOM.TOOLBARS.STYLE_MENU) return menu;
  if (selector === Constants.DOM.TOOLBARS.STYLE_TOOLBAR) return toolbarRoot;
  if (selector === Constants.DOM.TOOLBARS.STYLE_PORTAL) return portalRoot;
  return null;
});
(global as any).document = { querySelector: mockQuerySelector };

/** Builds a template label whose `closest` returns its own clickable row. */
const makeLabel = (text: string): FakeLabel & { row: FakeRow } => {
  const row: FakeRow = { click: jest.fn() };
  return { textContent: text, closest: jest.fn(() => row), row };
};

/** Opens the Templates menu with the given labels. */
const openMenu = (...labels: FakeLabel[]): void => {
  menu = { querySelectorAll: jest.fn(() => labels) };
};

/** Fires the observers attached to one mutated root, the way a single DOM mutation would. */
const mutate = (root: object): void => {
  observers
    .filter((observer) => observer.disconnect.mock.calls.length === 0 && observer.target === root)
    .forEach((observer) => observer.callback());
};

/** Keys dispatched to the Templates opener, in order. */
const sentKeys = (element: { dispatchEvent: jest.Mock }): string[] =>
  element.dispatchEvent.mock.calls.map(([event]) => (event as MockKeyboardEvent).init.key as string);

describe('StyleManager', () => {
  let styleManager: IStyleManager;
  let mockWaitUtil: jest.Mocked<WaitUtil>;
  let mockTimeFrameManager: jest.Mocked<ITimeFrameManager>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    observers.length = 0;
    opener = {
      dispatchEvent: jest.fn((event: MockKeyboardEvent) => {
        if (event.init.key === 'Escape') {
          menu = null;
        }
      }),
    };
    menu = null;
    toolbarRoot = {};
    portalRoot = {};
    jest.spyOn(console, 'debug').mockImplementation(() => {});

    mockJQueryElement.length = 1;
    mockJQueryElement.trigger = jest.fn().mockReturnThis();
    mockJQuery.mockReturnValue(mockJQueryElement);
    mockWaitUtil = {
      waitEE: jest.fn(),
      waitJEE: jest.fn(),
      waitClick: jest.fn(),
      waitJClick: jest.fn(),
      waitInput: jest.fn(),
    } as jest.Mocked<WaitUtil>;
    mockTimeFrameManager = {
      getTimeFrameInfo: jest.fn(),
      toggleTimeframe: jest.fn(),
      getSequence: jest.fn(),
      apply: jest.fn(),
      applyTimeframe: jest.fn(),
      getCurrentConfig: jest.fn(),
      resolveInterval: jest.fn(),
    };
    styleManager = new StyleManager(mockWaitUtil, mockTimeFrameManager, mockObserveUtil);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should create instance successfully', () => {
      expect(styleManager).toBeDefined();
      expect(styleManager).toBeInstanceOf(StyleManager);
    });
  });

  describe('selectToolbar', () => {
    it('should select toolbar at valid index', () => {
      styleManager.selectToolbar(3);
      expect(mockJQuery).toHaveBeenCalledWith(`${Constants.DOM.TOOLBARS.MAIN}:nth(3)`);
      expect(mockJQueryElement.trigger).toHaveBeenCalledTimes(1);
    });
    it('should throw error for negative index', () => {
      expect(() => styleManager.selectToolbar(-1)).toThrow('Invalid toolbar index: -1');
      expect(mockJQuery).not.toHaveBeenCalled();
    });
    it('should throw error for index greater than 10', () => {
      expect(() => styleManager.selectToolbar(11)).toThrow('Invalid toolbar index: 11');
      expect(mockJQuery).not.toHaveBeenCalled();
    });
    it('should throw error when toolbar not found', () => {
      mockJQuery.mockReturnValue({ ...mockJQueryElement, length: 0 });
      expect(() => styleManager.selectToolbar(5)).toThrow('Toolbar with index 5 not found');
    });
    it('should handle boundary values correctly', () => {
      styleManager.selectToolbar(0);
      expect(mockJQuery).toHaveBeenCalledWith(`${Constants.DOM.TOOLBARS.MAIN}:nth(0)`);
      jest.clearAllMocks();
      mockJQuery.mockReturnValue(mockJQueryElement);
      styleManager.selectToolbar(10);
      expect(mockJQuery).toHaveBeenCalledWith(`${Constants.DOM.TOOLBARS.MAIN}:nth(10)`);
    });
  });

  describe('applyZoneStyle', () => {
    it('should apply zone style with current timeframe style', () => {
      mockTimeFrameManager.getCurrentConfig.mockReturnValue({
        code: TickerTimeframe.DL, label: 'D', rank: 5, toolbar: 2, style: 'I',
      });
      const idz = makeLabel('IDZ');
      const isz = makeLabel('ISZ');
      openMenu(idz, isz);
      styleManager.applyZoneStyle('DZ');
      expect(idz.row.click).toHaveBeenCalledTimes(1);
      expect(isz.row.click).not.toHaveBeenCalled();
    });
    it('should combine different timeframe styles with zone types', () => {
      mockTimeFrameManager.getCurrentConfig.mockReturnValue({
        code: TickerTimeframe.WK, label: 'W', rank: 4, toolbar: 3, style: 'H',
      });
      const hsz = makeLabel('HSZ');
      openMenu(hsz, makeLabel('ISZ'));
      styleManager.applyZoneStyle('SZ');
      expect(hsz.row.click).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyStyle', () => {
    it('should click the exact template row once the toolbar and menu arrive', () => {
      opener = null;
      const hdz = makeLabel('HDZ');
      const vhdz = makeLabel('VHDZ');
      styleManager.applyStyle('HDZ');
      opener = { dispatchEvent: jest.fn() };
      mutate(toolbarRoot!);
      expect(sentKeys(opener)).toEqual(['ArrowDown']);
      openMenu(hdz, vhdz);
      mutate(portalRoot!);
      expect(hdz.row.click).toHaveBeenCalledTimes(1);
      expect(vhdz.row.click).not.toHaveBeenCalled();
      expect(observers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(true);
    });
    it('should retry once after the drawing toolbar switches to the selected drawing', () => {
      styleManager.applyStyle('HDZ');
      expect(sentKeys(opener!)).toEqual(['ArrowDown']);

      // Portal noise before the menu exists must not spend the retry.
      mutate(portalRoot!);
      expect(sentKeys(opener!)).toEqual(['ArrowDown']);

      // The toolbar still belongs to the previously selected drawing, so its menu has no zone template.
      openMenu(makeLabel('Save Drawing Template As…'), makeLabel('All'));
      mutate(portalRoot!);
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape']);
      expect(menu).toBeNull();

      // Nothing reopens the menu until the toolbar changes.
      mutate(portalRoot!);
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape']);

      // The toolbar switch is the signal to try again.
      mutate(toolbarRoot!);
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape', 'ArrowDown']);

      const hdz = makeLabel('HDZ');
      openMenu(hdz);
      mutate(portalRoot!);
      expect(hdz.row.click).toHaveBeenCalledTimes(1);
      expect(observers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(true);
    });
    it('should close a superseded menu and apply only the latest template', () => {
      styleManager.applyStyle('HDZ');
      expect(sentKeys(opener!)).toEqual(['ArrowDown']);

      // The next hotkey arrives while the menu Barkat opened is still rendering.
      menu = { querySelectorAll: jest.fn(() => []) };
      styleManager.applyStyle('HSZ');
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape', 'ArrowDown']);
      expect(menu).toBeNull();

      const hdz = makeLabel('HDZ');
      const hsz = makeLabel('HSZ');
      openMenu(hdz, hsz);
      mutate(portalRoot!);
      expect(hsz.row.click).toHaveBeenCalledTimes(1);
      expect(hdz.row.click).not.toHaveBeenCalled();
    });
    it('should reuse an already-open menu without touching the opener', () => {
      const hdz = makeLabel('HDZ');
      openMenu(hdz);
      styleManager.applyStyle('HDZ');
      expect(opener?.dispatchEvent).not.toHaveBeenCalled();
      expect(hdz.row.click).toHaveBeenCalledTimes(1);
    });
    it('should close the menu it opened with Escape when no template row appears', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      styleManager.applyStyle('HDZ');
      menu = { querySelectorAll: jest.fn(() => []) };
      jest.advanceTimersByTime(1000);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Template not found: HDZ'));
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape']);
    });
    it('should not reopen anything after the attempt expires', () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      styleManager.applyStyle('HDZ');
      jest.advanceTimersByTime(1000);
      expect(sentKeys(opener!)).toEqual(['ArrowDown']);
      const late = makeLabel('HDZ');
      openMenu(late);
      mutate(portalRoot!);
      expect(late.row.click).not.toHaveBeenCalled();
    });
    it('should leave a user-opened menu alone when the template is missing', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      openMenu(makeLabel('HSZ'));
      styleManager.applyStyle('HDZ');
      expect(opener?.dispatchEvent).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1000);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('menu has no matching row'));
    });
    it('should warn and close an owned menu that has no matching row', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      styleManager.applyStyle('HDZ');
      openMenu(makeLabel('HSZ'));
      mutate(portalRoot!);
      expect(warn).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1000);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('menu has no matching row'));
      expect(sentKeys(opener!)).toEqual(['ArrowDown', 'Escape']);
    });
  });

  describe('clearAll', () => {
    it('should clear all drawings with correct sequence', () => {
      styleManager.clearAll();
      expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.SIDEBAR.DELETE_ARROW, expect.any(Function));
      const callback = mockWaitUtil.waitJClick.mock.calls[0][1];
      if (callback) {
        callback();
        expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.SIDEBAR.DELETE_DRAWING);
      }
    });
    it('should use correct selectors from constants', () => {
      styleManager.clearAll();
      expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.SIDEBAR.DELETE_ARROW, expect.any(Function));
      const callback = mockWaitUtil.waitJClick.mock.calls[0][1];
      if (callback) {
        callback();
        expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.SIDEBAR.DELETE_DRAWING);
      }
    });
  });

  describe('integration scenarios', () => {
    it('should handle complete workflow of selecting toolbar and applying style', () => {
      const hdz = makeLabel('HDZ');
      styleManager.selectToolbar(2);
      openMenu(hdz);
      styleManager.applyStyle('HDZ');
      expect(mockJQuery).toHaveBeenCalledWith(`${Constants.DOM.TOOLBARS.MAIN}:nth(2)`);
      expect(mockJQueryElement.trigger).toHaveBeenCalledTimes(1);
      expect(hdz.row.click).toHaveBeenCalledTimes(1);
    });
    it('should handle zone style application workflow', () => {
      const idz = makeLabel('IDZ');
      mockTimeFrameManager.getCurrentConfig.mockReturnValue({
        code: TickerTimeframe.DL, label: 'D', rank: 5, toolbar: 2, style: 'I',
      });
      openMenu(idz);
      styleManager.applyZoneStyle(Constants.TRADING.ZONES.DEMAND);
      expect(idz.row.click).toHaveBeenCalledTimes(1);
    });
    it('should handle clear all followed by style application', () => {
      const hdz = makeLabel('HDZ');
      styleManager.clearAll();
      openMenu(hdz);
      styleManager.applyStyle('HDZ');
      expect(mockWaitUtil.waitJClick).toHaveBeenCalledWith(Constants.DOM.SIDEBAR.DELETE_ARROW, expect.any(Function));
      expect(hdz.row.click).toHaveBeenCalledTimes(1);
    });
  });

  describe('error handling', () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });
    it('should handle waitUtil errors gracefully in clearAll', () => {
      mockWaitUtil.waitJClick.mockImplementation(() => {
        throw new Error('Clear all failed');
      });
      expect(() => styleManager.clearAll()).toThrow('Clear all failed');
    });
    it('should handle timeframe manager errors gracefully', () => {
      mockTimeFrameManager.getCurrentConfig.mockImplementation(() => {
        throw new Error('TimeFrame config failed');
      });
      expect(() => styleManager.applyZoneStyle('DZ')).toThrow('TimeFrame config failed');
    });
    it('should handle jQuery selector errors gracefully', () => {
      mockJQuery.mockImplementation(() => {
        throw new Error('jQuery failed');
      });
      expect(() => styleManager.selectToolbar(1)).toThrow('jQuery failed');
    });
    it('should handle click errors gracefully', () => {
      const mockElement = { ...mockJQueryElement, length: 1, trigger: jest.fn(() => { throw new Error('Click failed'); }) };
      mockJQuery.mockReturnValue(mockElement);
      expect(() => styleManager.selectToolbar(1)).toThrow('Click failed');
    });
    it('should handle callback errors in clearAll', () => {
      styleManager.clearAll();
      const callback = mockWaitUtil.waitJClick.mock.calls[0][1];
      mockWaitUtil.waitJClick.mockImplementation(() => {
        throw new Error('Clear callback failed');
      });
      if (callback) {
        expect(() => callback()).toThrow('Clear callback failed');
      }
    });
  });

  describe('edge cases', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockJQueryElement.length = 1;
      mockJQueryElement.trigger = jest.fn().mockReturnThis();
      mockJQuery.mockReturnValue(mockJQueryElement);
    });
    it('should handle multiple rapid toolbar selections', () => {
      for (let i = 0; i <= 10; i++) {
        styleManager.selectToolbar(i);
      }
      expect(mockJQuery).toHaveBeenCalledTimes(11);
      expect(mockJQueryElement.trigger).toHaveBeenCalledTimes(11);
    });
    it('should handle zone style with various timeframe configurations', () => {
      const configs: Timeframe[] = [
        { code: TickerTimeframe.DL, label: 'D', rank: 5, toolbar: 1, style: 'I' },
        { code: TickerTimeframe.WK, label: 'W', rank: 4, toolbar: 2, style: 'H' },
        { code: TickerTimeframe.MN, label: 'M', rank: 3, toolbar: 3, style: 'VH' },
      ];
      const labels = [makeLabel('IDZ'), makeLabel('HDZ'), makeLabel('VHDZ')];
      openMenu(...labels);
      configs.forEach((config) => {
        mockTimeFrameManager.getCurrentConfig.mockReturnValueOnce(config);
        styleManager.applyZoneStyle('DZ');
      });
      labels.forEach((label) => {
        expect(label.row.click).toHaveBeenCalledTimes(1);
      });
    });
  });
});
