import { LRUCache } from 'lru-cache';
import { Constants } from '../../../models/shared/constant';
import { ITickerManager } from './ticker';
import { IJournalManager } from '../workflow/journal';
import { Notifier } from '../../../util/notify';
import { TickerState, TickerType, TickerTrend, TickerUpdateRequest } from '../../../models/barkat/market/ticker';
import { WatchCategory, WatchCategoryId } from '../../../models/barkat/market/watch';
import { FlagCategory, FlagCategoryId } from '../../../models/barkat/market/flag';
import { TickerCategory, TickerTag } from '../../../models/barkat/market/category';
import { Ticker, isTimeframeReviewExempt } from '../../../models/barkat/market/ticker';
import { TickerTimeframe, TopTimeframe } from '../../../models/barkat/market/timeframe';
import { WatchClassifier, FlagClassifier } from './classification';
import { IPublisher } from '../../core/event_bus';
import { DomainEventType } from '../../../models/barkat/domain_event';

// Re-export classification helpers for test and external use
export { WatchClassifier, FlagClassifier };

/**
 * Interface for unified category management.
 *
 * Resolves both watch and flag categories from a single backend lookup,
 * returning a combined TickerCategory result.
 */
export interface ICategoryManager {
  /**
   * Get the combined watch + flag categories for a single ticker.
   * Resolves from backend data with an LRU cache.
   * @param ticker Ticker symbol to look up
   */
  getTickerCategory(ticker: string): Promise<TickerCategory>;

  /**
   * Records selected tickers in the given watch category.
   * Fires async backend updates for supported categories.
   * Resolves when all backend updates complete.
   * @param categoryId Watch category identifier to record into
   * @param tickers List of ticker symbols to assign
   */
  recordWatchCategory(categoryId: WatchCategoryId, tickers: string[]): Promise<void>;

  /**
   * Records selected tickers in the given flag category.
   * Fires an async backend update per ticker.
   * Resolves when all backend updates complete.
   * @param categoryId Flag category identifier to record into
   * @param tickers List of ticker symbols to assign
   */
  recordFlagCategory(categoryId: FlagCategoryId, tickers: string[]): Promise<void>;

  /**
   * Resolve categories for many tickers in parallel batches.
   * Returns a map so callers can iterate without further I/O.
   * @param tickers Ticker symbols to look up
   * @param concurrency Max concurrent fetches per batch (default 10)
   */
  getBatchCategory(tickers: string[], concurrency?: number): Promise<Map<string, TickerCategory>>;

  /**
   * Evict a single ticker from the category cache.
   * Next lookup will re-fetch from backend.
   * @param ticker Ticker symbol to evict
   */
  evictTicker(ticker: string): void;

  /**
   * Evicts cached categories for the affected tickers and publishes
   * TICKER_CATEGORY_CHANGED so subscribed handlers can refresh.
   * No-ops when tickers is empty.
   * @param tickers Tickers whose derived category may have changed
   */
  publishCategoryChanged(tickers: string[]): Promise<void>;

  /**
   * Toggle READY state for a single ticker.
   * - If the ticker is currently READY, clear it to WATCHED.
   * - If the ticker is NOT currently READY, mark it as READY.
   * Publishes TICKER_CATEGORY_CHANGED after update.
   * @param ticker Ticker symbol to toggle
   */
  toggleReadyState(ticker: string): Promise<void>;

  /**
   * Clear READY state for tickers that are currently READY.
   * Non-READY tickers are silently skipped.
   * Publishes TICKER_CATEGORY_CHANGED only for tickers that were
   * actually cleared.
   * @param tickers Ticker symbols to clear READY for
   */
  clearReadyState(tickers: string[]): Promise<void>;
}

// ── Implementation ──

/**
 * Manages watch + flag category resolution using a unified LRU cache.
 *
 * Journal status (RUNNING) is checked first for watch classification.
 * All other categories (watch and flag) are derived from the backend
 * ticker record.
 *
 * Record operations evict the cache entry before and after the backend
 * update so the next paint always reflects fresh backend data. No
 * optimistic partial cache is written — immediate paint fetches from
 * backend and derives both watch + flag correctly.
 */
export class CategoryManager implements ICategoryManager {
  /** LRU cache for ticker → combined category lookups. */
  private readonly categoryCache = new LRUCache<string, TickerCategory>({
    max: Constants.CACHE.CATEGORY.MAX,
    ttl: Constants.CACHE.CATEGORY.TTL_MS,
    fetchMethod: async (key: string): Promise<TickerCategory | undefined> => {
      return this.loadTickerCategory(key);
    },
  });

  constructor(
    private readonly tickerManager: ITickerManager,
    private readonly journalManager: IJournalManager,
    private readonly publisher: IPublisher
  ) {}

  // ── Public API ──

  /** @inheritdoc */
  async getTickerCategory(ticker: string): Promise<TickerCategory> {
    return (await this.categoryCache.fetch(ticker)) ?? { watch: undefined, flag: undefined, tags: [] };
  }

  /** @inheritdoc */
  async recordWatchCategory(categoryId: WatchCategoryId, tickers: string[]): Promise<void> {
    const cat = WatchClassifier.findById(categoryId);
    const update = cat.recordUpdate;

    if (update === null) {
      Notifier.warn(`Category ${categoryId} does not support manual recording`);
      return;
    }

    await this.syncTickersAndPublish(tickers, update);
  }

  /** @inheritdoc */
  async recordFlagCategory(categoryId: FlagCategoryId, tickers: string[]): Promise<void> {
    const cat = FlagClassifier.findById(categoryId);

    await this.syncTickersAndPublish(tickers, cat.update);
  }

  /** @inheritdoc */
  async getBatchCategory(tickers: string[], concurrency: number = 10): Promise<Map<string, TickerCategory>> {
    const results = new Map<string, TickerCategory>();
    for (let i = 0; i < tickers.length; i += concurrency) {
      const batch = tickers.slice(i, i + concurrency);
      const entries = await Promise.all(
        batch.map(async (ticker) => {
          const cat = await this.getTickerCategory(ticker);
          return [ticker, cat] as const;
        })
      );
      for (const [ticker, cat] of entries) {
        results.set(ticker, cat);
      }
    }
    return results;
  }

  /** @inheritdoc */
  evictTicker(ticker: string): void {
    this.categoryCache.delete(ticker);
  }

  /** @inheritdoc */
  async toggleReadyState(ticker: string): Promise<void> {
    // Read the persisted record rather than the display category, which
    // journal precedence can override for a ticker that is READY in storage.
    const isReady = await this.readReadyState(ticker);
    if (isReady === undefined) {
      return;
    }

    const update = isReady ? { state: TickerState.WATCHED } : { state: TickerState.READY };
    const updated = await this.syncBackend(ticker, update);
    if (!updated) {
      return;
    }

    if (isReady) {
      Notifier.success(`⏹ Cleared ready ${ticker}`);
    } else {
      Notifier.red(`⏺ Marked ready ${ticker}`);
    }

    await this.publishCategoryChanged([ticker]);
  }

  /** @inheritdoc */
  async clearReadyState(tickers: string[]): Promise<void> {
    if (tickers.length === 0) {
      return;
    }

    const cleared: string[] = [];
    for (const ticker of tickers) {
      const isReady = await this.readReadyState(ticker);
      if (isReady === undefined) {
        continue;
      }
      if (isReady) {
        const updated = await this.syncBackend(ticker, { state: TickerState.WATCHED });
        if (updated) {
          Notifier.success(`⏹ Cleared ready ${ticker}`);
          cleared.push(ticker);
        }
      }
    }

    await this.publishCategoryChanged(cleared);
  }

  // ── Publish helper ──

  /** @inheritdoc */
  async publishCategoryChanged(tickers: string[]): Promise<void> {
    if (tickers.length === 0) {
      return;
    }

    for (const ticker of tickers) {
      this.evictTicker(ticker);
    }

    await this.publisher.publish({
      type: DomainEventType.TICKER_CATEGORY_CHANGED,
      tickers,
    });
  }

  // ── Cache fetch method ──

  /**
   * Load a ticker's combined categories from backend data.
   * Backend COMPOSITE detection short-circuits journal lookup.
   * Returns undefined only when there is nothing to cache — no category
   * and no tags (avoids caching a complete miss).
   */
  private async loadTickerCategory(ticker: string): Promise<TickerCategory | undefined> {
    const tickerRecord = await this.tickerManager.getTicker(ticker).catch(() => undefined);

    // Supplemental tags from the same already-fetched record
    const tags = this.deriveTags(tickerRecord);

    // Backend-derived watch category (may be COMPOSITE for composite tickers)
    const backendWatch = tickerRecord ? WatchClassifier.findByTicker(tickerRecord) : undefined;

    // Composite tickers short-circuit: skip journal lookup entirely
    if (tickerRecord && backendWatch?.id === WatchCategoryId.COMPOSITE) {
      return {
        watch: backendWatch,
        flag: FlagClassifier.findByTicker(tickerRecord),
        tags,
        ...this.trendCheckField(tickerRecord),
      };
    }

    // Non-composite: resolve journal-based category (RUNNING takes priority)
    let watch: WatchCategory | undefined;
    let flag: FlagCategory | undefined;

    const journalCategory = await this.resolveJournalCategory(ticker);
    if (journalCategory !== undefined) {
      watch = journalCategory;
    } else {
      watch = backendWatch;
    }

    // Flag: derived from ticker record only
    if (tickerRecord !== undefined) {
      flag = FlagClassifier.findByTicker(tickerRecord);
    }

    // Nothing to cache — avoid caching a complete miss
    if (watch === undefined && flag === undefined && tags.length === 0) {
      return undefined;
    }

    return {
      watch,
      flag,
      tags,
      ...this.trendCheckField(tickerRecord),
    };
  }

  // ── Tag helpers ──

  /**
   * Derives supplemental tags from an already-fetched ticker record.
   *
   * Each emitted tag's rule semantics are owned by {@link TickerTag}.
   * An unavailable record yields no tags.
   */
  private deriveTags(tickerRecord: Ticker | undefined): readonly TickerTag[] {
    if (tickerRecord === undefined) {
      return [];
    }

    const tags: TickerTag[] = [];

    // Pending timeframe review does not apply to index or composite tickers.
    const isTimeframeExempt = isTimeframeReviewExempt(tickerRecord.type);

    if (!isTimeframeExempt && !tickerRecord.timeframes.includes(TickerTimeframe.YR)) {
      tags.push(TickerTag.TIMEFRAME_PENDING);
    }
    if (tickerRecord.is_fno) {
      tags.push(TickerTag.FNO);
    }
    return tags;
  }

  /**
   * Spread fragment carrying the trend check when one applies.
   * Returns a check only for equities with a known saved trend; the top
   * timeframe is derived from the saved timeframe codes. Missing or
   * unknown runtime trend values yield no check. Omits the property
   * entirely otherwise (exactOptionalPropertyTypes).
   */
  private trendCheckField(tickerRecord: Ticker | undefined): Pick<TickerCategory, 'trendCheck'> {
    if (tickerRecord === undefined || tickerRecord.type !== TickerType.EQUITY) {
      return {};
    }

    const trend = tickerRecord.trend;
    if (trend !== TickerTrend.UPTREND && trend !== TickerTrend.SIDEWAYS && trend !== TickerTrend.DOWNTREND) {
      return {};
    }

    const timeframe: TopTimeframe =
      tickerRecord.timeframes.length === 0 || tickerRecord.timeframes.includes(TickerTimeframe.DL)
        ? TickerTimeframe.TMN
        : TickerTimeframe.SMN;
    return { trendCheck: { trend, timeframe } };
  }

  // ── Classification helpers ──

  /**
   * Resolves journal-based watch category for a ticker.
   *
   * Priority:
   *   1 RUNNING journal  → WatchCategoryId.RUNNING  (lime)
   *   2 SET journal      → WatchCategoryId.SET_JOURNAL (orange)
   *   3 None             → undefined (falls through to backend-derived categories)
   */
  private async resolveJournalCategory(ticker: string): Promise<WatchCategory | undefined> {
    const journalManager = this.journalManager;

    // Priority 1: RUNNING
    const runningJournals = await journalManager.listJournals({ ticker, status: 'RUNNING' });
    if (runningJournals.length > 0) {
      return WatchClassifier.findById(WatchCategoryId.RUNNING);
    }

    // Priority 2: SET
    const setJournals = await journalManager.listJournals({ ticker, status: 'SET' });
    if (setJournals.length > 0) {
      return WatchClassifier.findById(WatchCategoryId.SET_JOURNAL);
    }

    return undefined;
  }

  // ── Backend sync ──

  /**
   * Sync every ticker's category update to the backend and publish
   * TICKER_CATEGORY_CHANGED for the tickers that synced successfully.
   * @param tickers Ticker symbols to update
   * @param update Backend update payload applied to each ticker
   */
  private async syncTickersAndPublish(tickers: string[], update: TickerUpdateRequest): Promise<void> {
    const results = await Promise.all(tickers.map(async (ticker) => this.syncBackend(ticker, update)));
    const updated = tickers.filter((_, index) => results[index]);

    await this.publishCategoryChanged(updated);
  }

  /**
   * Read the persisted READY state for a ticker.
   * Warns and returns undefined when the ticker record cannot be read.
   * @param ticker Ticker symbol to read
   * @returns true when READY, false otherwise, or undefined on read failure
   */
  private async readReadyState(ticker: string): Promise<boolean | undefined> {
    const record = await this.tickerManager.getTicker(ticker).catch(() => undefined);
    if (record === undefined) {
      Notifier.warn(`Unable to read state for ${ticker}`);
      return undefined;
    }

    return record.state === TickerState.READY;
  }

  /**
   * Persist a category assignment to the backend.
   *
   * Evicts the cache before and after update so the next paint
   * re-fetches fresh backend data and derives both watch + flag
   * from the current backend state. No optimistic partial cache
   * is written — this avoids stale side category bugs.
   *
   * On failure the cache is evicted and a warning is shown.
   * @returns true when the backend update was persisted, false on failure
   */
  private async syncBackend(ticker: string, update: TickerUpdateRequest): Promise<boolean> {
    // Evict before update to avoid stale cache during the update window
    this.evictTicker(ticker);

    try {
      await this.tickerManager.updateTicker(ticker, update);
      // Evict after success so next lookup refetches authoritative backend data
      this.evictTicker(ticker);
      return true;
    } catch {
      this.evictTicker(ticker);
      Notifier.warn(`Failed to update category for ${ticker}`);
      return false;
    }
  }
}
