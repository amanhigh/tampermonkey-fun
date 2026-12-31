import { FilterManager, IFilterManager } from '../../src/manager/presentation/filter';
import { TickerArea, TickerVisibility } from '../../src/models/presentation/dom';
import { Constants } from '../../src/models/shared/constant';

/** One observable jQuery operation recorded against a selector. */
interface RecordedOp {
  selector: string;
  op: string;
  args?: unknown[];
}

let ops: RecordedOp[] = [];

/** One fixture symbol element served to targeted `reapplyFilters(tickers)` queries. */
interface SymbolFixture {
  ticker: string;
  area: TickerArea;
  style: string;
  flagColor?: string;
  textContent: string;
  innerHTML: string;
  getAttribute(name: string): string | null;
}

let symbolFixtures: SymbolFixture[] = [];

/** Register one fixture symbol (and its row) for targeted reapply queries. */
function addSymbolFixture(area: TickerArea, ticker: string, style: string, flagColor?: string): void {
  symbolFixtures.push({
    ticker,
    area,
    style,
    flagColor,
    textContent: ticker,
    innerHTML: '',
    getAttribute: (name: string) => (name === 'style' ? style : null),
  });
}

/**
 * Build a chainable jQuery stub recording every selector operation.
 * `.not(...)` returns a separate stub so narrowing `.not(...).hide()` is
 * distinguishable from the `hideAllItems()` hide call.
 */
function createChain(selector: string, elements: SymbolFixture[] = []): any {
  const record = (op: string, args?: unknown[]): void => {
    ops.push({ selector, op, args });
  };

  const narrowTarget: any = {
    hide: jest.fn(() => {
      record('not.hide');
      return narrowTarget;
    }),
  };

  const chain: any = {
    length: elements.length,
    filter: jest.fn((predicate: (index: number, el: SymbolFixture) => boolean) => {
      record('filter');
      return createChain(
        selector,
        elements.filter((el, index) => predicate(index, el))
      );
    }),
    each: jest.fn((callback: (index: number, el: SymbolFixture) => void) => {
      record('each');
      elements.forEach((el, index) => callback(index, el));
      return chain;
    }),
    closest: jest.fn((inner: string) => {
      record('closest', [inner]);
      const [el] = elements;
      return createChain(`row:${el.area.id}:${el.ticker}`, elements);
    }),
    find: jest.fn((inner: string) => {
      record('find', [inner]);
      const color = /\[style\*='color: ([^']+)'\]/.exec(inner)?.[1];
      const matched = color === undefined ? elements : elements.filter((el) => el.flagColor === color);
      return createChain(inner, matched);
    }),
    css: jest.fn((...args: unknown[]) => {
      record('css', args);
      return chain;
    }),
    show: jest.fn(() => {
      record('show');
      return chain;
    }),
    hide: jest.fn(() => {
      record('hide');
      return chain;
    }),
    has: jest.fn((inner: string) => {
      record('has', [inner]);
      return chain;
    }),
    not: jest.fn((inner: string) => {
      record('not', [inner]);
      return narrowTarget;
    }),
  };

  return chain;
}

const mockJQuery = jest.fn((target: string | SymbolFixture) => {
  if (typeof target === 'string') {
    const area = [TickerArea.WATCHLIST, TickerArea.SCREENER].find(
      (candidate) => candidate.getSymbolSelector(TickerVisibility.ALL) === target
    );
    const elements = area ? symbolFixtures.filter((fixture) => fixture.area === area) : [];
    return createChain(target, elements);
  }
  return createChain(`element:${target.ticker}`, [target]);
});
(global as any).$ = mockJQuery;

/** Symbol selector expected by the symbol filter for one area. */
const symbolSelector = (area: TickerArea, color: string): string =>
  `${area.getSymbolSelector(TickerVisibility.ALL)}[style*='color: ${color}']`;

/** Flag selector expected by the flag filter / narrowing for one area. */
const flagSelector = (area: TickerArea, color: string): string =>
  `${area.getFlagSelector()}[style*='color: ${color}']`;

/** Hide calls made directly on the row selectors (hideAllItems / reset helpers). */
const hideAllOps = (): RecordedOp[] =>
  ops.filter(
    (entry) =>
      entry.op === 'hide' &&
      (entry.selector === TickerArea.WATCHLIST.line || entry.selector === TickerArea.SCREENER.line)
  );

/** Narrowing selector operations (`.not(...)` on row selectors). */
const narrowingOps = (): RecordedOp[] =>
  ops.filter(
    (entry) =>
      entry.op === 'not' &&
      (entry.selector === TickerArea.WATCHLIST.line || entry.selector === TickerArea.SCREENER.line)
  );

/** Narrowing hides (`not(...).hide()`). */
const narrowingHideCount = (): number => ops.filter((entry) => entry.op === 'not.hide').length;

/** Show operations targeting the hidden-row selector of one area. */
const showHiddenOps = (area: TickerArea): RecordedOp[] =>
  ops.filter((entry) => entry.op === 'show' && entry.selector === `${area.line}:hidden`);

/** All selector/argument strings passed to jQuery sub-queries. */
const queryArgs = (): unknown[] => ops.flatMap((entry) => entry.args ?? []);

/** Targeted row operations recorded for one ticker in one area. */
const rowOps = (area: TickerArea, ticker: string, op: string): RecordedOp[] =>
  ops.filter((entry) => entry.op === op && entry.selector === `row:${area.id}:${ticker}`);

/** Any operation recorded directly on the global row selectors. */
const globalLineOps = (): RecordedOp[] =>
  ops.filter((entry) => entry.selector === TickerArea.WATCHLIST.line || entry.selector === TickerArea.SCREENER.line);

describe('FilterManager', () => {
  let filterManager: IFilterManager;

  beforeEach(() => {
    ops = [];
    symbolFixtures = [];
    jest.clearAllMocks();
    filterManager = new FilterManager();
  });

  describe('Constructor', () => {
    it('should seed the default white symbol filter with no narrowing', () => {
      expect(hideAllOps()).toHaveLength(2);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(1);
      expect(showHiddenOps(TickerArea.SCREENER)).toHaveLength(1);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, Constants.UI.COLORS.DEFAULT));
      expect(narrowingOps()).toHaveLength(0);
    });
  });

  describe('applySymbolFilter', () => {
    it('should replace the chain and clear narrowing on plain left-click', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');
      expect(narrowingOps()).toHaveLength(2);

      ops = [];
      filterManager.applySymbolFilter('red', false);

      // Replacement hides all, then shows rows matching the new color only
      expect(hideAllOps()).toHaveLength(2);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(1);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'red'));
      expect(queryArgs()).not.toContain(symbolSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(0);

      // A right-click after the change narrows the new symbol filter's chain, not the old one
      ops = [];
      filterManager.applyFlagFilter('blue');

      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'red'));
      expect(narrowingOps()).toHaveLength(2);
      expect(hideAllOps()).toHaveLength(2);
    });

    it('should append additively on ctrl+left-click without adding a hide-all', () => {
      filterManager.applySymbolFilter('orange', false);

      ops = [];
      filterManager.applySymbolFilter('red', true);

      // Only the base replacement filter hides all; the additive step does not
      expect(hideAllOps()).toHaveLength(2);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'orange'));
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'red'));
    });

    it('should keep narrowing applied after ctrl+left-click', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.applySymbolFilter('red', true);

      expect(hideAllOps()).toHaveLength(2);
      expect(narrowingOps()).toHaveLength(2);
      expect(narrowingOps()[0].args).toEqual([`:has(${flagSelector(TickerArea.WATCHLIST, 'blue')})`]);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'red'));
    });
  });

  describe('applyFlagFilter', () => {
    it('should replace the chain with a global flag filter from the default view', () => {
      ops = [];
      filterManager.applyFlagFilter('orange');

      expect(hideAllOps()).toHaveLength(2);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(1);
      expect(queryArgs()).toContain(flagSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(0);
    });

    it('should narrow the active category selection instead of hiding all', () => {
      filterManager.applySymbolFilter('orange', false);

      ops = [];
      filterManager.applyFlagFilter('blue');

      // Only the replayed base symbol filter hides all; narrowing adds none
      expect(hideAllOps()).toHaveLength(2);
      expect(narrowingOps()).toHaveLength(2);
      expect(narrowingOps()[0].args).toEqual([`:has(${flagSelector(TickerArea.WATCHLIST, 'blue')})`]);
      expect(narrowingHideCount()).toBe(2);
    });

    it('should switch narrowing to a new flag within the same selection', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.applyFlagFilter('green');

      expect(narrowingOps()).toHaveLength(2);
      expect(narrowingOps()[0].args).toEqual([`:has(${flagSelector(TickerArea.WATCHLIST, 'green')})`]);
      expect(narrowingOps().map((entry) => entry.args?.[0])).not.toContain(
        `:has(${flagSelector(TickerArea.WATCHLIST, 'blue')})`
      );
      expect(narrowingHideCount()).toBe(2);
    });

    it('should be idempotent when the same flag is clicked again', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.applyFlagFilter('blue');

      expect(narrowingOps()).toHaveLength(2);
      expect(narrowingOps()[0].args).toEqual([`:has(${flagSelector(TickerArea.WATCHLIST, 'blue')})`]);
    });
  });

  describe('applyGlobalFlagFilter', () => {
    it('should replace the chain with a flag filter from the default view', () => {
      ops = [];
      filterManager.applyGlobalFlagFilter('orange');

      expect(hideAllOps()).toHaveLength(2);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(1);
      expect(queryArgs()).toContain(flagSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(0);
    });

    it('should replace the chain with only the flag filter from an active category selection', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.applyGlobalFlagFilter('green');

      // Only the global flag filter remains: hide-all, flag selector shown, no symbol selector
      expect(hideAllOps()).toHaveLength(2);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(1);
      expect(queryArgs()).toContain(flagSelector(TickerArea.WATCHLIST, 'green'));
      expect(queryArgs()).not.toContain(symbolSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(0);

      // Category selection was cleared, so a right-click switches globally instead of narrowing
      ops = [];
      filterManager.applyFlagFilter('blue');

      expect(hideAllOps()).toHaveLength(2);
      expect(queryArgs()).toContain(flagSelector(TickerArea.WATCHLIST, 'blue'));
      expect(narrowingOps()).toHaveLength(0);
    });
  });

  describe('reapplyFilters', () => {
    it('should replay the active symbol selection and narrowing', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.reapplyFilters();

      expect(hideAllOps()).toHaveLength(2);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(2);
      expect(narrowingOps()[0].args).toEqual([`:has(${flagSelector(TickerArea.WATCHLIST, 'blue')})`]);
    });

    it('should re-evaluate only the listed tickers against an active symbol filter', () => {
      filterManager.applySymbolFilter('orange', false);

      addSymbolFixture(TickerArea.WATCHLIST, 'AAA', 'color: orange;');
      addSymbolFixture(TickerArea.WATCHLIST, 'BBB', 'color: green;');
      addSymbolFixture(TickerArea.WATCHLIST, 'CCC', 'color: orange;');
      addSymbolFixture(TickerArea.SCREENER, 'AAA', 'color: orange;');

      ops = [];
      filterManager.reapplyFilters(['AAA', 'BBB', 'AAA']);

      // Matching listed tickers are shown (deduped) in both areas, non-matching listed ones hidden
      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'show')).toHaveLength(1);
      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'hide')).toHaveLength(0);
      expect(rowOps(TickerArea.SCREENER, 'AAA', 'show')).toHaveLength(1);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'show')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'hide')).toHaveLength(1);

      // A non-listed ticker row receives no show/hide, and no global selector work ran
      expect(rowOps(TickerArea.WATCHLIST, 'CCC', 'show')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'CCC', 'hide')).toHaveLength(0);
      expect(globalLineOps()).toHaveLength(0);
      expect(hideAllOps()).toHaveLength(0);
      expect(showHiddenOps(TickerArea.WATCHLIST)).toHaveLength(0);
      expect(showHiddenOps(TickerArea.SCREENER)).toHaveLength(0);
      expect(narrowingOps()).toHaveLength(0);
    });

    it('should hide a targeted row whose symbol matches but whose flag does not narrow-match', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      addSymbolFixture(TickerArea.WATCHLIST, 'AAA', 'color: orange;', 'blue');
      addSymbolFixture(TickerArea.WATCHLIST, 'BBB', 'color: orange;', 'red');

      ops = [];
      filterManager.reapplyFilters(['AAA', 'BBB']);

      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'show')).toHaveLength(1);
      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'hide')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'show')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'hide')).toHaveLength(1);
      expect(globalLineOps()).toHaveLength(0);
      expect(narrowingOps()).toHaveLength(0);
    });

    it('should re-evaluate only the listed tickers against an active flag filter', () => {
      filterManager.applyGlobalFlagFilter('orange');

      addSymbolFixture(TickerArea.WATCHLIST, 'AAA', 'color: green;', 'orange');
      addSymbolFixture(TickerArea.WATCHLIST, 'BBB', 'color: green;', 'blue');

      ops = [];
      filterManager.reapplyFilters(['AAA', 'BBB']);

      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'show')).toHaveLength(1);
      expect(rowOps(TickerArea.WATCHLIST, 'AAA', 'hide')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'show')).toHaveLength(0);
      expect(rowOps(TickerArea.WATCHLIST, 'BBB', 'hide')).toHaveLength(1);
      expect(globalLineOps()).toHaveLength(0);
    });

    it('should perform a full reapply when called with an empty ticker list', () => {
      filterManager.applySymbolFilter('orange', false);
      filterManager.applyFlagFilter('blue');

      ops = [];
      filterManager.reapplyFilters([]);

      expect(hideAllOps()).toHaveLength(2);
      expect(queryArgs()).toContain(symbolSelector(TickerArea.WATCHLIST, 'orange'));
      expect(narrowingOps()).toHaveLength(2);
    });
  });
});
