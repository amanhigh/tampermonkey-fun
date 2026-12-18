import { CategoryManager, ICategoryManager } from '../../src/manager/barkat/market/category';
import { ITickerManager } from '../../src/manager/barkat/market/ticker';
import { IJournalManager } from '../../src/manager/barkat/workflow/journal';
import { Ticker, TickerType, TickerState, TickerTrend } from '../../src/models/barkat/market/ticker';
import { TickerTimeframe } from '../../src/models/barkat/market/timeframe';
import { WatchCategoryId } from '../../src/models/barkat/market/watch';
import { TickerTag } from '../../src/models/barkat/market/category';
import { FlagCategoryId } from '../../src/models/barkat/market/flag';
import { IPublisher } from '../../src/manager/core/event_bus';
import { DomainEventType } from '../../src/models/barkat/domain_event';
import { Notifier } from '../../src/util/notify';

// Mock Notifier
jest.mock('../../src/util/notify', () => ({
  Notifier: {
    red: jest.fn(),
    warn: jest.fn(),
    success: jest.fn(),
    yellow: jest.fn(),
  },
}));

describe('CategoryManager', () => {
  let categoryManager: ICategoryManager;
  let mockTickerManager: jest.Mocked<ITickerManager>;
  let mockJournalManager: jest.Mocked<IJournalManager>;
  let mockPublisher: jest.Mocked<IPublisher>;

  // ── Helpers ──

  function makeTicker(overrides: Partial<Ticker> = {}): Ticker {
    const defaults: Partial<Ticker> = {
      ticker: 'TICKER',
      exchange: '',
      timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
      type: TickerType.EQUITY,
      state: TickerState.WATCHED,
      trend: TickerTrend.SIDEWAYS,
    };
    return new Ticker({ ...defaults, ...overrides });
  }

  beforeEach(() => {
    jest.clearAllMocks();

    mockTickerManager = {
      listTickers: jest.fn().mockResolvedValue([]),
      updateTicker: jest.fn().mockResolvedValue(undefined as any),
      getTicker: jest.fn().mockRejectedValue(new Error('not found')),
      startTracking: jest.fn(),
      markRecent: jest.fn(),
      stopTracking: jest.fn(),
      setExchange: jest.fn(),
    } as unknown as jest.Mocked<ITickerManager>;

    mockJournalManager = {
      listJournals: jest.fn().mockResolvedValue([]),
      createJournal: jest.fn(),
      getJournal: jest.fn(),
      screenshotTicker: jest.fn(),
      findRunningJournal: jest.fn(),
      addJournalImages: jest.fn(),
      addReasonTags: jest.fn(),
      updateJournalStatus: jest.fn(),
      createReasonText: jest.fn(),
      publishJournalOpenEvent: jest.fn(),
    } as unknown as jest.Mocked<IJournalManager>;

    mockPublisher = {
      publish: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<IPublisher>;

    categoryManager = new CategoryManager(mockTickerManager, mockJournalManager, mockPublisher);
  });

  // ── Constructor ──

  describe('constructor', () => {
    it('should create instance with dependencies', () => {
      expect(categoryManager).toBeDefined();
      expect(categoryManager).toBeInstanceOf(CategoryManager);
    });

    it('should NOT call backend on construction', () => {
      expect(mockTickerManager.listTickers).not.toHaveBeenCalled();
      expect(mockJournalManager.listJournals).not.toHaveBeenCalled();
    });

    it('should return undefined categories for untracked ticker', async () => {
      const result = await categoryManager.getTickerCategory('ANY');
      expect(result.watch).toBeUndefined();
      expect(result.flag).toBeUndefined();
    });
  });

  // ── getTickerCategory (watch + flag combined) ──

  describe('getTickerCategory', () => {
    it('should return undefined for both categories when ticker has no match', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      const result = await categoryManager.getTickerCategory('UNKNOWN');

      expect(result.watch).toBeUndefined();
      expect(result.flag).toBeUndefined();
      // Unavailable record yields no tags
      expect(result.tags).toEqual([]);
    });

    it('should return SET_JOURNAL watch when only SET journal exists', async () => {
      mockJournalManager.listJournals.mockImplementation(async (params: any) => {
        if (params.status === 'SET') return [{ ticker: 'SET_1' }] as any;
        return [];
      });

      const result = await categoryManager.getTickerCategory('SET_1');

      expect(result.watch?.id).toBe(WatchCategoryId.SET_JOURNAL);
      expect(result.watch?.color).toBe('orange');
    });

    it('should return RUNNING watch when RUNNING journal exists', async () => {
      mockJournalManager.listJournals.mockImplementation(async (params: any) => {
        if (params.status === 'RUNNING') return [{ ticker: 'RUN_1' }] as any;
        return [];
      });

      const result = await categoryManager.getTickerCategory('RUN_1');

      expect(result.watch?.id).toBe(WatchCategoryId.RUNNING);
      expect(result.watch?.color).toBe('lime');
    });

    it('should return RUNNING when both SET and RUNNING exist', async () => {
      mockJournalManager.listJournals.mockImplementation(async (params: any) => {
        if (params.status === 'RUNNING') return [{ ticker: 'DUAL' }] as any;
        if (params.status === 'SET') return [{ ticker: 'DUAL' }] as any;
        return [];
      });

      const result = await categoryManager.getTickerCategory('DUAL');

      // RUNNING should win over SET
      expect(result.watch?.id).toBe(WatchCategoryId.RUNNING);
    });

    it('should return READY watch when ticker state is READY', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'READY_A', state: TickerState.READY }));

      const result = await categoryManager.getTickerCategory('READY_A');

      expect(result.watch?.id).toBe(WatchCategoryId.READY);
    });

    it('should return LONG_NSE watch for long-watch NSE ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'LONG_NSE', exchange: 'NSE', timeframes: [TickerTimeframe.MN, TickerTimeframe.WK] }));

      const result = await categoryManager.getTickerCategory('LONG_NSE');

      expect(result.watch?.id).toBe(WatchCategoryId.LONG_NSE);
    });

    it('should return LONG_NON_NSE watch for long-watch non-NSE ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'LONG_US', exchange: 'NASDAQ', timeframes: [TickerTimeframe.MN, TickerTimeframe.WK] }));

      const result = await categoryManager.getTickerCategory('LONG_US');

      expect(result.watch?.id).toBe(WatchCategoryId.LONG_NON_NSE);
    });

    it('should return INDEX watch for market instrument types', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'IND_A', type: TickerType.INDEX }));

      const result = await categoryManager.getTickerCategory('IND_A');

      expect(result.watch?.id).toBe(WatchCategoryId.INDEX);
    });

    it('should return COMPOSITE watch for composite ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'COMP_A', type: TickerType.COMPOSITE, is_fno: true })
      );

      const result = await categoryManager.getTickerCategory('COMP_A');

      expect(result.watch?.id).toBe(WatchCategoryId.COMPOSITE);
      // Tags are retained on the composite short-circuit path; COMPOSITE is
      // exempt from the missing-YR rule so only the FNO tag remains
      expect(result.tags).toEqual([TickerTag.FNO]);
    });

    it('should NOT treat slash FX ticker as composite when backend type is FX', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'USD/CNY', type: TickerType.FX })
      );

      const result = await categoryManager.getTickerCategory('USD/CNY');

      // Should NOT get COMPOSITE watch — backend says FX
      expect(result.watch?.id).not.toBe(WatchCategoryId.COMPOSITE);
      expect(result.watch?.id).toBe(WatchCategoryId.INDEX);
    });

    it('should NOT return DEFAULT_DAILY watch (UI-only fallback)', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);

      const result = await categoryManager.getTickerCategory('WATCH_TICKER');

      expect(result.watch).toBeUndefined();
    });

    it('should skip journal lookup for composite ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'COMP_B', type: TickerType.COMPOSITE }));

      await categoryManager.getTickerCategory('COMP_B');

      expect(mockJournalManager.listJournals).not.toHaveBeenCalled();
    });

    it('should NOT skip journal lookup for slash ticker when backend not found', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      await categoryManager.getTickerCategory('BANKNIFTY/NIFTY');

      // Backend 404 means no COMPOSITE type — journal lookup should fire
      expect(mockJournalManager.listJournals).toHaveBeenCalled();
    });

    it('should query journals with ticker filter RUNNING first then SET fallback', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      await categoryManager.getTickerCategory('SOME_TICKER');

      // First query: RUNNING
      expect(mockJournalManager.listJournals).toHaveBeenCalledTimes(2);
      expect(mockJournalManager.listJournals).toHaveBeenNthCalledWith(1,
        expect.objectContaining({ ticker: 'SOME_TICKER', status: 'RUNNING' })
      );
      // Second query: SET fallback
      expect(mockJournalManager.listJournals).toHaveBeenNthCalledWith(2,
        expect.objectContaining({ ticker: 'SOME_TICKER', status: 'SET' })
      );
    });

    it('should query ticker from backend ticker manager', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      await categoryManager.getTickerCategory('SOME_TICKER');

      expect(mockTickerManager.getTicker).toHaveBeenCalledWith('SOME_TICKER');
    });

    it('should reuse cached category for repeated categorized ticker lookup', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'CACHED', state: TickerState.READY }));

      // First call — populates cache
      const first = await categoryManager.getTickerCategory('CACHED');
      expect(first.watch?.id).toBe(WatchCategoryId.READY);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      // Second call — cache hit, no backend call
      jest.clearAllMocks();
      const second = await categoryManager.getTickerCategory('CACHED');
      expect(second.watch?.id).toBe(WatchCategoryId.READY);
      expect(mockTickerManager.getTicker).not.toHaveBeenCalled();
      expect(mockJournalManager.listJournals).not.toHaveBeenCalled();
    });

    it('should NOT cache uncategorized ticker result (misses hit backend each time)', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      // First call — miss, no category cached
      const first = await categoryManager.getTickerCategory('MISS');
      expect(first.watch).toBeUndefined();
      expect(first.flag).toBeUndefined();
      // Failed backend lookup yields no tags
      expect(first.tags).toEqual([]);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      // Second call — still a miss, hits backend again
      jest.clearAllMocks();
      const second = await categoryManager.getTickerCategory('MISS');
      expect(second.watch).toBeUndefined();
      expect(second.flag).toBeUndefined();
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
      expect(mockJournalManager.listJournals).toHaveBeenCalledTimes(2);
    });

    // ── Flag-specific category resolution ──

    it('should return SIDEWAYS flag for SIDEWAYS trend ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'SIDE_A', trend: TickerTrend.SIDEWAYS })
      );

      const result = await categoryManager.getTickerCategory('SIDE_A');
      expect(result.flag?.id).toBe(FlagCategoryId.SIDEWAYS);
    });

    it('should return CRYPTO flag for CRYPTO type ticker', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'BTC', type: TickerType.CRYPTO })
      );

      const result = await categoryManager.getTickerCategory('BTC');
      expect(result.flag?.id).toBe(FlagCategoryId.CRYPTO);
    });

    it('should return both watch and flag categories from a single lookup', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'BOTH', state: TickerState.READY, trend: TickerTrend.UPTREND, is_fno: true })
      );

      const result = await categoryManager.getTickerCategory('BOTH');

      // Watch derived from state=READY
      expect(result.watch?.id).toBe(WatchCategoryId.READY);
      // Flag derived from trend=UPTREND
      expect(result.flag?.id).toBe(FlagCategoryId.UPTREND);
      // Tags derived from the same record (defaults lack YR, record is FNO)
      expect(result.tags).toEqual([TickerTag.TIMEFRAME_PENDING, TickerTag.FNO]);
      // Single backend ticker fetch
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
    });

    it('should return flag even when watch is undefined', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'FLAG_ONLY', trend: TickerTrend.UPTREND, type: TickerType.EQUITY, state: TickerState.WATCHED, timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL] })
      );

      const result = await categoryManager.getTickerCategory('FLAG_ONLY');

      expect(result.watch).toBeUndefined();
      expect(result.flag?.id).toBe(FlagCategoryId.UPTREND);
    });

    it('should return watch even when flag is undefined', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'WATCH_ONLY', state: TickerState.READY, trend: undefined, type: TickerType.EQUITY })
      );

      const result = await categoryManager.getTickerCategory('WATCH_ONLY');

      expect(result.watch?.id).toBe(WatchCategoryId.READY);
      expect(result.flag).toBeUndefined();
    });

    // ── Tag-specific tests ──

    it.each([
      {
        label: 'saved timeframes miss YR',
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        isFno: false,
        expected: [TickerTag.TIMEFRAME_PENDING],
      },
      {
        label: 'saved timeframe list is empty',
        timeframes: [],
        isFno: false,
        expected: [TickerTag.TIMEFRAME_PENDING],
      },
      {
        label: 'saved timeframes include YR',
        timeframes: [TickerTimeframe.YR, TickerTimeframe.SMN, TickerTimeframe.TMN, TickerTimeframe.MN],
        isFno: false,
        expected: [],
      },
      {
        label: 'FNO ticker misses YR',
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        isFno: true,
        expected: [TickerTag.TIMEFRAME_PENDING, TickerTag.FNO],
      },
      {
        label: 'FNO ticker includes YR',
        timeframes: [TickerTimeframe.YR, TickerTimeframe.DL],
        isFno: true,
        expected: [TickerTag.FNO],
      },
    ])('should derive tags when $label', async ({ timeframes, isFno, expected }) => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TAG_T', timeframes: timeframes as TickerTimeframe[], is_fno: isFno })
      );

      const result = await categoryManager.getTickerCategory('TAG_T');

      expect(result.tags).toEqual(expected);
    });

    it.each([
      { type: TickerType.INDEX, isFno: false, expected: [] },
      { type: TickerType.COMPOSITE, isFno: false, expected: [] },
      { type: TickerType.INDEX, isFno: true, expected: [TickerTag.FNO] },
      { type: TickerType.COMPOSITE, isFno: true, expected: [TickerTag.FNO] },
      { type: TickerType.EQUITY, isFno: false, expected: [TickerTag.TIMEFRAME_PENDING] },
      { type: TickerType.FX, isFno: false, expected: [TickerTag.TIMEFRAME_PENDING] },
      { type: TickerType.COMMODITY, isFno: false, expected: [TickerTag.TIMEFRAME_PENDING] },
      { type: TickerType.BOND, isFno: false, expected: [TickerTag.TIMEFRAME_PENDING] },
      { type: TickerType.CRYPTO, isFno: false, expected: [TickerTag.TIMEFRAME_PENDING] },
    ])('should derive tags for $type missing YR (FNO: $isFno)', async ({ type, isFno, expected }) => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TEST', type, timeframes: [], is_fno: isFno })
      );

      const result = await categoryManager.getTickerCategory('TEST');

      expect(result.tags).toEqual(expected);
    });

    it.each([
      {
        label: 'pending-timeframe-only',
        fixture: {
          type: TickerType.EQUITY,
          state: TickerState.WATCHED,
          trend: undefined,
          timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        },
        expected: [TickerTag.TIMEFRAME_PENDING],
      },
      {
        label: 'FNO-only',
        fixture: {
          type: TickerType.EQUITY,
          state: TickerState.WATCHED,
          trend: undefined,
          timeframes: [TickerTimeframe.YR, TickerTimeframe.DL],
          is_fno: true,
        },
        expected: [TickerTag.FNO],
      },
    ])('should cache a $label result even when watch and flag are absent', async ({ label, fixture, expected }) => {
      const ticker = `CACHE_${label.toUpperCase().replace(/-/g, '_')}`;
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker, ...fixture }));

      // First call — tag-only result is cached
      const first = await categoryManager.getTickerCategory(ticker);
      expect(first.watch).toBeUndefined();
      expect(first.flag).toBeUndefined();
      expect(first.tags).toEqual(expected);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      // Second call — cache hit, no backend call
      jest.clearAllMocks();
      const second = await categoryManager.getTickerCategory(ticker);
      expect(second.tags).toEqual(expected);
      expect(mockTickerManager.getTicker).not.toHaveBeenCalled();
    });

    it.each([
      {
        label: 'timeframe change preserving FNO',
        before: { timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL], is_fno: true },
        expectedBefore: [TickerTag.TIMEFRAME_PENDING, TickerTag.FNO],
        after: {
          timeframes: [TickerTimeframe.YR, TickerTimeframe.SMN, TickerTimeframe.TMN, TickerTimeframe.MN],
          is_fno: true,
        },
        expectedAfter: [TickerTag.FNO],
      },
      {
        label: 'FNO change preserving pending',
        before: { timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL], is_fno: true },
        expectedBefore: [TickerTag.TIMEFRAME_PENDING, TickerTag.FNO],
        after: { timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL], is_fno: false },
        expectedAfter: [TickerTag.TIMEFRAME_PENDING],
      },
    ])('should recompute tags after eviction on $label', async ({ before, expectedBefore, after, expectedAfter }) => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'TAG_EVICT', ...before }));

      const first = await categoryManager.getTickerCategory('TAG_EVICT');
      expect(first.tags).toEqual(expectedBefore);

      // Backend record changed — evict to force a fresh derivation
      categoryManager.evictTicker('TAG_EVICT');
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'TAG_EVICT', ...after }));

      const second = await categoryManager.getTickerCategory('TAG_EVICT');
      expect(second.tags).toEqual(expectedAfter);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(2);
    });

    // ── TrendCheck tests ──

    it.each([
      {
        label: 'equity with DL saved',
        trend: TickerTrend.UPTREND,
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK, TickerTimeframe.DL],
        expectedTimeframe: TickerTimeframe.TMN,
      },
      {
        label: 'equity with WK but no DL saved',
        trend: TickerTrend.DOWNTREND,
        timeframes: [TickerTimeframe.MN, TickerTimeframe.WK],
        expectedTimeframe: TickerTimeframe.SMN,
      },
      {
        label: 'equity with SMN/TMN/MN saved',
        trend: TickerTrend.SIDEWAYS,
        timeframes: [TickerTimeframe.SMN, TickerTimeframe.TMN, TickerTimeframe.MN],
        expectedTimeframe: TickerTimeframe.SMN,
      },
    ])('should return trendCheck when $label', async ({ trend, timeframes, expectedTimeframe }) => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TC_EQUITY', trend, timeframes: timeframes as TickerTimeframe[] })
      );

      const result = await categoryManager.getTickerCategory('TC_EQUITY');

      expect(result.trendCheck).toEqual({ trend, timeframe: expectedTimeframe });
    });

    it.each([
      { type: TickerType.CRYPTO, ticker: 'TC_CRYPTO' },
      { type: TickerType.INDEX, ticker: 'TC_INDEX' },
    ])('should not return trendCheck for non-equity $type with a valid trend', async ({ type, ticker }) => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker, type, trend: TickerTrend.UPTREND }));

      const result = await categoryManager.getTickerCategory(ticker);

      expect(result.trendCheck).toBeUndefined();
    });

    it('should not return trendCheck for equity with missing trend', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'TC_NOTREND', trend: undefined }));

      const result = await categoryManager.getTickerCategory('TC_NOTREND');

      expect(result.trendCheck).toBeUndefined();
    });
  });

  // ── recordWatchCategory ──

  describe('recordWatchCategory', () => {
    it('should update ticker for READY category', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.READY, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { state: TickerState.READY });
    });

    it('should update ticker for INDEX category', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.INDEX, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { type: TickerType.INDEX });
    });

    it('should NOT update backend for COMPOSITE (unsupported)', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.COMPOSITE, ['TEST']);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
    });

    it('should NOT update backend for SET_JOURNAL (journal-derived)', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.SET_JOURNAL, ['TEST']);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
    });

    it('should NOT update backend for RUNNING (journal-derived)', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.RUNNING, ['TEST']);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
    });

    it('should handle empty ticker array', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.READY, []);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
    });

    it('should evict cache after successful watch update and refetch next lookup', async () => {
      // Populate cache with uncategorized result
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));
      await categoryManager.getTickerCategory('EVICT_ME');
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();
      mockTickerManager.updateTicker.mockResolvedValue(undefined as any);

      // Record READY — evicts cache before/after update
      await categoryManager.recordWatchCategory(WatchCategoryId.READY, ['EVICT_ME']);
      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('EVICT_ME', { state: TickerState.READY });

      // Cache was evicted — next lookup refetches backend
      mockTickerManager.getTicker.mockResolvedValue(makeTicker({ ticker: 'EVICT_ME', state: TickerState.READY }));
      const result = await categoryManager.getTickerCategory('EVICT_ME');
      expect(result.watch?.id).toBe(WatchCategoryId.READY);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
    });

    it('should publish TICKER_CATEGORY_CHANGED for supported watch update', async () => {
      mockTickerManager.updateTicker.mockResolvedValue(undefined as any);

      await categoryManager.recordWatchCategory(WatchCategoryId.READY, ['TICKER_A', 'TICKER_B']);

      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['TICKER_A', 'TICKER_B'],
      });
    });

    it('should publish only successfully updated tickers when one backend update fails', async () => {
      mockTickerManager.updateTicker.mockImplementation(async (ticker: string) => {
        if (ticker === 'FAIL_T') throw new Error('Backend error');
        return undefined as any;
      });

      await categoryManager.recordWatchCategory(WatchCategoryId.READY, ['FAIL_T', 'OK_T']);

      // Both tickers attempted — best effort batch
      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('FAIL_T', { state: TickerState.READY });
      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('OK_T', { state: TickerState.READY });
      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['OK_T'],
      });
    });

    it('should NOT publish event for unsupported category', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.COMPOSITE, ['TEST']);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('should NOT publish event for empty ticker array', async () => {
      await categoryManager.recordWatchCategory(WatchCategoryId.READY, []);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  // ── recordFlagCategory ──

  describe('recordFlagCategory', () => {
    it('should call updateTicker for SIDEWAYS', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.SIDEWAYS, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { trend: TickerTrend.SIDEWAYS, type: TickerType.EQUITY, state: TickerState.WATCHED });
    });

    it('should call updateTicker for DOWNTREND', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.DOWNTREND, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { trend: TickerTrend.DOWNTREND, type: TickerType.EQUITY, state: TickerState.WATCHED });
    });

    it('should call updateTicker for CRYPTO', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.CRYPTO, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { type: TickerType.CRYPTO, state: TickerState.WATCHED });
    });

    it('should call updateTicker for UPTREND', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.UPTREND, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { trend: TickerTrend.UPTREND, type: TickerType.EQUITY, state: TickerState.WATCHED });
    });

    it('should call updateTicker for INDEX', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.INDEX, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { type: TickerType.INDEX, state: TickerState.WATCHED });
    });

    it('should call updateTicker for GOLD_INDEX', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.GOLD_INDEX, ['TEST']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('TEST', { type: TickerType.COMPOSITE, state: TickerState.WATCHED });
    });

    it('should evict cache after successful flag update and refetch next lookup', async () => {
      // Prime: cache knows SIDEWAYS
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TICKER_A', trend: TickerTrend.SIDEWAYS })
      );
      await categoryManager.getTickerCategory('TICKER_A');
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      jest.clearAllMocks();
      mockTickerManager.updateTicker.mockResolvedValue(undefined as any);

      // Record DOWNTREND — evicts cache before/after update
      await categoryManager.recordFlagCategory(FlagCategoryId.DOWNTREND, ['TICKER_A']);

      // Cache was evicted — next lookup refetches backend
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TICKER_A', trend: TickerTrend.DOWNTREND })
      );
      const result = await categoryManager.getTickerCategory('TICKER_A');
      expect(result.flag?.id).toBe(FlagCategoryId.DOWNTREND);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
    });

    it('should evict cache on backend failure', async () => {
      // Populate: cache has SIDEWAYS
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TICKER_A', trend: TickerTrend.SIDEWAYS })
      );
      await categoryManager.getTickerCategory('TICKER_A');
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);

      // syncBackend will fail
      jest.clearAllMocks();
      mockTickerManager.updateTicker.mockRejectedValue(new Error('Backend error'));

      // Record DOWNTREND — cache evicted on failure
      await categoryManager.recordFlagCategory(FlagCategoryId.DOWNTREND, ['TICKER_A']);

      // Failed update must not emit a TICKER_CATEGORY_CHANGED event
      expect(mockPublisher.publish).not.toHaveBeenCalled();

      // Next lookup re-fetches from backend (cache was evicted)
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'TICKER_A', trend: TickerTrend.SIDEWAYS })
      );
      const result = await categoryManager.getTickerCategory('TICKER_A');
      // Falls back to pre-update backend data (SIDEWAYS, not DOWNTREND)
      expect(result.flag?.id).toBe(FlagCategoryId.SIDEWAYS);
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
    });

    it('should refetch backend after flag recording and derive fresh categories', async () => {
      // Scenario: ticker is INDEX. User presses F8 (UPTREND). After backend update
      // sets type=EQUITY, next lookup recomputes both watch + flag from fresh data.

      // Prime: cache knows INDEX watch + INDEX flag
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'IND_X', type: TickerType.INDEX })
      );
      let result = await categoryManager.getTickerCategory('IND_X');
      expect(result.watch?.id).toBe(WatchCategoryId.INDEX);
      expect(result.flag?.id).toBe(FlagCategoryId.INDEX);

      // Record UPTREND flag
      mockTickerManager.updateTicker.mockResolvedValue(undefined as any);
      jest.clearAllMocks();

      // After UPTREND update, backend would set type=EQUITY, trend=UPTREND
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'IND_X', type: TickerType.EQUITY, trend: TickerTrend.UPTREND })
      );

      await categoryManager.recordFlagCategory(FlagCategoryId.UPTREND, ['IND_X']);

      // Cache was evicted — next lookup refetches from backend
      result = await categoryManager.getTickerCategory('IND_X');
      expect(result.flag?.id).toBe(FlagCategoryId.UPTREND);
      // Watch: EQUITY with DL timeframes → undefined (DEFAULT_DAILY)
      expect(result.watch).toBeUndefined();
      expect(mockTickerManager.getTicker).toHaveBeenCalledTimes(1);
    });

    it('should publish TICKER_CATEGORY_CHANGED after flag update', async () => {
      mockTickerManager.updateTicker.mockResolvedValue(undefined as any);

      await categoryManager.recordFlagCategory(FlagCategoryId.UPTREND, ['FLAG_A', 'FLAG_B']);

      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['FLAG_A', 'FLAG_B'],
      });
    });

    it('should handle empty ticker array', async () => {
      await categoryManager.recordFlagCategory(FlagCategoryId.SIDEWAYS, []);
      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
    });
  });

  // ── toggleReadyState ──

  describe('toggleReadyState', () => {
    it('should toggle READY ticker to WATCHED and publish event', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'READY_A', state: TickerState.READY })
      );

      await categoryManager.toggleReadyState('READY_A');

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_A', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_A'],
      });
    });

    it('should toggle WATCHED ticker to READY and publish event', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'WATCHED_A', state: TickerState.WATCHED })
      );

      await categoryManager.toggleReadyState('WATCHED_A');

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('WATCHED_A', { state: TickerState.READY });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['WATCHED_A'],
      });
    });

    it('should clear a persisted READY ticker even when a RUNNING journal is displayed', async () => {
      mockJournalManager.listJournals.mockResolvedValue([
        { id: 'jrn_1', ticker: 'READY_A', status: 'RUNNING' } as any,
      ]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'READY_A', state: TickerState.READY })
      );

      await categoryManager.toggleReadyState('READY_A');

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_A', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_A'],
      });
    });

    it('should not notify success or publish when the backend update fails', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'READY_A', state: TickerState.READY })
      );
      mockTickerManager.updateTicker.mockRejectedValue(new Error('Backend error'));

      await expect(categoryManager.toggleReadyState('READY_A')).resolves.toBeUndefined();

      expect(Notifier.success).not.toHaveBeenCalled();
      expect(Notifier.red).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
      expect(Notifier.warn).toHaveBeenCalledWith('Failed to update category for READY_A');
    });

    it('should warn and skip update when the ticker read fails', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockRejectedValue(new Error('not found'));

      await expect(categoryManager.toggleReadyState('MISSING_A')).resolves.toBeUndefined();

      expect(Notifier.warn).toHaveBeenCalled();
      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  // ── clearReadyState ──

  describe('clearReadyState', () => {
    it('should clear READY ticker to WATCHED and publish event', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'READY_A', state: TickerState.READY })
      );

      await categoryManager.clearReadyState(['READY_A']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_A', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_A'],
      });
    });

    it('should skip WATCHED ticker without marking it READY', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'WATCHED_A', state: TickerState.WATCHED })
      );

      await categoryManager.clearReadyState(['WATCHED_A']);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });

    it('should publish only actually-cleared tickers from mixed list', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockImplementation(async (ticker: string) => {
        if (ticker === 'READY_T') return makeTicker({ ticker: 'READY_T', state: TickerState.READY });
        return makeTicker({ ticker: 'WATCHED_T', state: TickerState.WATCHED });
      });

      await categoryManager.clearReadyState(['READY_T', 'WATCHED_T']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_T', { state: TickerState.WATCHED });
      expect(mockTickerManager.updateTicker).not.toHaveBeenCalledWith('WATCHED_T', { state: TickerState.READY });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_T'],
      });
    });

    it('should clear a persisted READY ticker even when a RUNNING journal is displayed', async () => {
      mockJournalManager.listJournals.mockResolvedValue([
        { id: 'jrn_1', ticker: 'READY_A', status: 'RUNNING' } as any,
      ]);
      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'READY_A', state: TickerState.READY })
      );

      await categoryManager.clearReadyState(['READY_A']);

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_A', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_A'],
      });
    });

    it('should skip a failed ticker read and continue clearing the rest of the batch', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockImplementation(async (ticker: string) => {
        if (ticker === 'FAIL_T') throw new Error('not found');
        return makeTicker({ ticker, state: TickerState.READY });
      });

      await expect(categoryManager.clearReadyState(['FAIL_T', 'READY_T'])).resolves.toBeUndefined();

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalledWith('FAIL_T', expect.anything());
      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('READY_T', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['READY_T'],
      });
    });

    it('should publish and notify only tickers whose backend update succeeded', async () => {
      mockJournalManager.listJournals.mockResolvedValue([]);
      mockTickerManager.getTicker.mockImplementation(async (ticker: string) =>
        makeTicker({ ticker, state: TickerState.READY })
      );
      mockTickerManager.updateTicker.mockImplementation(async (ticker: string) => {
        if (ticker === 'FAIL_T') throw new Error('Backend error');
        return undefined as any;
      });

      await expect(categoryManager.clearReadyState(['FAIL_T', 'OK_T'])).resolves.toBeUndefined();

      expect(mockTickerManager.updateTicker).toHaveBeenCalledWith('OK_T', { state: TickerState.WATCHED });
      expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['OK_T'],
      });
      expect(Notifier.success).toHaveBeenCalledTimes(1);
      expect(Notifier.success).toHaveBeenCalledWith('⏹ Cleared ready OK_T');
    });

    it('should not update or publish for empty ticker array', async () => {
      await categoryManager.clearReadyState([]);

      expect(mockTickerManager.updateTicker).not.toHaveBeenCalled();
      expect(mockPublisher.publish).not.toHaveBeenCalled();
    });
  });

  // ── publishCategoryChanged ──

  describe('publishCategoryChanged', () => {
    it('should evict a cached RUNNING category and publish for the ticker', async () => {
      // Prime the cache with RUNNING category
      mockJournalManager.listJournals
        .mockResolvedValueOnce([{ id: 'jrn_1', ticker: 'EVICT_TEST', status: 'RUNNING' } as any])
        .mockResolvedValueOnce([])  // no SET journals
        .mockResolvedValueOnce([])  // fresh lookup: no RUNNING
        .mockResolvedValueOnce([]); // fresh lookup: no SET

      mockTickerManager.getTicker.mockResolvedValue(
        makeTicker({ ticker: 'EVICT_TEST', state: TickerState.WATCHED })
      );

      // First lookup primes cache with RUNNING
      const firstResult = await categoryManager.getTickerCategory('EVICT_TEST');
      expect(firstResult.watch?.id).toBe(WatchCategoryId.RUNNING);

      // Change backend state: no more RUNNING journal
      mockJournalManager.listJournals.mockReset();
      mockJournalManager.listJournals
        .mockResolvedValueOnce([]) // no RUNNING
        .mockResolvedValueOnce([]); // no SET

      // Publish category change (should evict + publish)
      await categoryManager.publishCategoryChanged(['EVICT_TEST']);

      // Verify event was published with correct ticker
      expect(mockPublisher.publish).toHaveBeenCalledWith({
        type: DomainEventType.TICKER_CATEGORY_CHANGED,
        tickers: ['EVICT_TEST'],
      });

      // Verify cache was evicted — next lookup re-fetches and no longer returns RUNNING
      const secondResult = await categoryManager.getTickerCategory('EVICT_TEST');
      expect(secondResult.watch?.id).toBeUndefined();
    });

    it('should not evict or publish for an empty ticker list', async () => {
      await categoryManager.publishCategoryChanged([]);

      expect(mockPublisher.publish).not.toHaveBeenCalled();
      // No tickers means no eviction calls — LRU cache delete not called
    });
  });
});
