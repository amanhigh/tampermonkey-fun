import { TickerArea, TickerVisibility } from '../../models/presentation/dom';
import { ICategoryManager } from '../barkat/market/category';
import { IDomManager } from './dom';
import { IDisplayManager } from './display';
import { IRecentManager } from '../barkat/market/recent';
import { IBarkatManager } from '../barkat/market/barkat';
import { Constants } from '../../models/shared/constant';
import { BucketSummary, WatchCategoryId, WatchCategory } from '../../models/barkat/market/watch';
import { TickerCategory, TickerTag, TrendCheck } from '../../models/barkat/market/category';
import { TickerTrend } from '../../models/barkat/market/ticker';
import { toTickerTrend } from '../../models/barkat/market/analysis';
import { ALL_FLAG_CATEGORIES } from '../../models/barkat/market/flag';

/**
 * Interface for managing painting operations for TradingView elements
 */
export interface IPaintManager {
  /**
   * Full visual repaint of all visible panels.
   * Paints WATCHLIST, then paints SCREENER if visible,
   * then repaints the current ticker header.
   */
  paint(): Promise<void>;

  /**
   * Targeted paint for one or more tickers.
   * Paints the tickers in WATCHLIST and also in SCREENER
   * when the screener is visible. Repaints the current ticker
   * header at the end.
   * @param tickers Ticker symbols to repaint
   */
  paintTickers(tickers: string[]): Promise<void>;

  /**
   * Repaint only the current ticker's header (name, flag, exchange).
   * Uses DisplayManager.resolve() to pick the correct color.
   * Called by internal paint paths and by the header-replacement DOM observer.
   */
  paintHeader(): Promise<void>;

  /**
   * Classifies tickers in the WATCHLIST and returns bucket counts
   * WITHOUT resetting or painting DOM. Use when summary labels need
   * refreshing after targeted ticker repaints.
   * @param changedTickers When omitted, every watchlist ticker is
   * re-resolved (full recompute). When provided, only those tickers are
   * re-resolved and bucket counts are adjusted from the last full
   * snapshot, provided a snapshot exists, watchlist membership is
   * unchanged, and every changed ticker is still in the watchlist;
   * otherwise falls back to a full recompute. A missing category for
   * any resolved ticker throws.
   */
  summarizeBuckets(changedTickers?: readonly string[]): Promise<BucketSummary>;
}

/**
 * Context for painting all tickers in a single area.
 * Bundles area metadata, DOM selectors, and screener-only data.
 * @internal
 */
interface AreaPaintContext {
  readonly area: TickerArea;
  readonly itemSelector: string;
  readonly flagSelector: string;
  readonly watchlistTickerSet: Set<string> | undefined;
  readonly recentTickers: Set<string> | undefined;
}

/**
 * Snapshot of the last full bucket computation, adjusted incrementally
 * by later targeted summaries. `categories` maps each watchlist ticker
 * to its watch category id (`undefined` = uncategorized).
 * @internal
 */
interface BucketSnapshot {
  readonly categories: Map<string, WatchCategoryId | undefined>;
  readonly buckets: Map<WatchCategoryId, number>;
  uncategorizedCount: number;
}

/**
 * Manages painting operations for TradingView elements.
 * Orchestrates ticker symbol + flag painting and watchlist tag badges per area.
 */
export class PaintManager implements IPaintManager {
  private bucketSnapshot: BucketSnapshot | undefined;
  private summarizeChain: Promise<void> = Promise.resolve();
  private readonly trendCheckGenerations = new Map<string, number>();

  constructor(
    private readonly domManager: IDomManager,
    private readonly categoryManager: ICategoryManager,
    private readonly recentManager: IRecentManager,
    private readonly displayManager: IDisplayManager,
    private readonly barkatManager: IBarkatManager
  ) {}

  /** @inheritdoc */
  async paint(): Promise<void> {
    await this.paintArea(TickerArea.WATCHLIST);

    if (this.domManager.isScreenerVisible()) {
      await this.paintArea(TickerArea.SCREENER);
    }

    await this.paintHeader();
  }

  /** @inheritdoc */
  async paintTickers(tickers: string[]): Promise<void> {
    if (tickers.length === 0) {
      return;
    }

    await this.paintTickersInArea(TickerArea.WATCHLIST, tickers);

    if (this.domManager.isScreenerVisible()) {
      await this.paintTickersInArea(TickerArea.SCREENER, tickers);
    }

    // Header shows the current ticker's categories
    await this.paintHeader();
  }

  /** @inheritdoc */
  async summarizeBuckets(changedTickers?: readonly string[]): Promise<BucketSummary> {
    // Serialize calls so concurrent targeted calls cannot adjust the same snapshot twice.
    const run = this.summarizeChain.then(async () => this.computeBucketSummary(changedTickers));
    this.summarizeChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  // ── Private painters ──

  /**
   * Reset all visual state (symbol color, flag color) for every
   * ticker in the given panel area back to defaults.
   */
  private resetArea(panel: TickerArea): void {
    const selector = panel.getSymbolSelector(TickerVisibility.ALL);
    const itemSelector = panel.getItemSelector();
    const flagSelector = panel.getFlagSelector();

    // Reset symbol color
    $(selector).css('color', Constants.UI.COLORS.DEFAULT);

    // Reset flag color
    $(selector).closest(itemSelector).find(flagSelector).css('color', Constants.UI.COLORS.DEFAULT);

    // Remove owned tag nodes (watchlist only; host nodes are left untouched)
    if (panel === TickerArea.WATCHLIST) {
      $(selector).siblings(TAG_CONTAINER_SELECTOR).remove();
    }
  }

  /**
   * Paint all tickers in the given area (WATCHLIST or SCREENER).
   * Resolves watch + flag categories first, then resets the area and
   * paints symbol + flag + tags for every ticker.
   */
  private async paintArea(area: TickerArea): Promise<void> {
    const tickers = [...this.domManager.getTickers(area, TickerVisibility.ALL)];
    await this.paintTickersInArea(area, tickers, true);
  }

  // ── Internal helpers ──

  /**
   * Paint a set of tickers within a single area.
   * Shared by paintArea (full reset+repaint) and paintTickers (targeted).
   * @param area Area whose tickers are painted
   * @param tickers Ticker symbols to paint
   * @param resetBeforePaint When true, the whole area is reset once the
   * required data has loaded and before the per-ticker painting loop.
   * An empty ticker list still resets the area so stale decorations are cleaned up.
   */
  private async paintTickersInArea(area: TickerArea, tickers: string[], resetBeforePaint = false): Promise<void> {
    if (tickers.length === 0) {
      if (resetBeforePaint) {
        this.resetArea(area);
      }
      return;
    }

    const context = await this.buildAreaPaintContext(area, tickers);

    // Fetch all categories in parallel (10 concurrent) before touching DOM
    const categoryMap = await this.categoryManager.getBatchCategory(tickers);

    // Reset only after category loading succeeded so a failed lookup
    // never leaves the area undecorated
    if (resetBeforePaint) {
      this.resetArea(area);
    }

    for (const ticker of tickers) {
      const $symbol = this.findSingleSymbol(area, ticker);
      if ($symbol.length === 0) {
        continue;
      }

      const categories = categoryMap.get(ticker);
      if (!categories) {
        throw new Error(`Missing category for ticker ${ticker}`);
      }
      this.resetTickerVisuals($symbol, context);
      const symbolColor = this.resolveSymbolColor(categories.watch, ticker, context);
      this.paintTickerVisuals(categories, symbolColor, context, $symbol);
      if (area === TickerArea.WATCHLIST && categories.trendCheck) {
        // Fire-and-forget: trend comparison must never block painting.
        void this.scheduleTrendCheck(area, ticker, categories.trendCheck, $symbol);
      }
    }
  }

  /** @inheritdoc */
  public async paintHeader(): Promise<void> {
    const ticker = this.domManager.getTicker();

    const $name = $(Constants.DOM.BASIC.NAME);
    const $flag = $(Constants.DOM.FLAGS.MARKING);
    const $exchange = $(Constants.DOM.BASIC.EXCHANGE);

    // Fetch categories via unified manager (flag still needed here)
    const { flag: flagCategory } = await this.categoryManager.getTickerCategory(ticker);

    // Paint name — delegate color decision to shared display manager
    const displayInfo = await this.displayManager.resolve(ticker);

    // Colors apply once known so the header never flickers to default while awaiting.
    $name.css('color', displayInfo.color);
    const flagColor = flagCategory?.color ?? Constants.UI.COLORS.DEFAULT;
    $flag.css('color', flagColor);
    $exchange.css('color', flagColor);
  }

  // ── Area context ──

  /**
   * Build painting context for an entire area, including DOM selectors
   * and screener-only data (watchlist ticker set, recent tickers).
   */
  private async buildAreaPaintContext(area: TickerArea, tickers: string[]): Promise<AreaPaintContext> {
    let watchlistTickerSet: Set<string> | undefined;
    let recentTickers: Set<string> | undefined;
    if (area === TickerArea.SCREENER) {
      watchlistTickerSet = new Set([...this.domManager.getTickers(TickerArea.WATCHLIST, TickerVisibility.ALL)]);
      const recentResults = await Promise.all(
        tickers.map(async (t) => ({ t, recent: await this.recentManager.isRecent(t, Constants.RECENT_CUTOFF_MS) }))
      );
      recentTickers = new Set(recentResults.filter((r) => r.recent).map((r) => r.t));
    }
    return {
      area,
      itemSelector: area.getItemSelector(),
      flagSelector: area.getFlagSelector(),
      watchlistTickerSet,
      recentTickers,
    };
  }

  // ── Per-ticker workflow ──

  /**
   * Resolve the symbol text color for a ticker with priority:
   * watch category color → screener watchlist fallback brown → screener recent → default.
   */
  private resolveSymbolColor(watchCat: WatchCategory | undefined, ticker: string, context: AreaPaintContext): string {
    if (watchCat) {
      return watchCat.color;
    }
    if (context.area === TickerArea.SCREENER && context.watchlistTickerSet?.has(ticker)) {
      return Constants.UI.COLORS.HEADER_DEFAULT;
    }
    if (context.area === TickerArea.SCREENER && context.recentTickers?.has(ticker)) {
      return Constants.UI.COLORS.SCREENER_RECENT;
    }
    return Constants.UI.COLORS.DEFAULT;
  }

  /**
   * Paint all visuals (symbol color, flag color, tag badges) for a
   * single ticker using the context's pre-computed selectors.
   */
  private paintTickerVisuals(
    categories: TickerCategory,
    symbolColor: string,
    context: AreaPaintContext,
    $symbol: JQuery<HTMLElement>
  ): void {
    this.paintSymbolColor($symbol, symbolColor);
    this.paintSingleFlag($symbol, context.itemSelector, context.flagSelector, categories.flag?.color);
    this.paintTickerTags($symbol, context.area, categories.tags);
  }

  // ── Summary output ──

  /**
   * Compute the bucket summary, adjusting the last full snapshot for the
   * changed tickers when possible and falling back to a full recompute otherwise.
   */
  private async computeBucketSummary(changedTickers?: readonly string[]): Promise<BucketSummary> {
    if (changedTickers !== undefined) {
      const adjusted = await this.adjustBucketSummary(changedTickers);
      if (adjusted !== undefined) {
        return adjusted;
      }
    }
    return this.computeFullBucketSummary();
  }

  /**
   * Re-resolve every watchlist ticker and rebuild the bucket snapshot.
   * The snapshot is replaced only after every ticker resolves, and the
   * returned summary does not alias snapshot state.
   */
  private async computeFullBucketSummary(): Promise<BucketSummary> {
    const tickers = [...this.domManager.getTickers(TickerArea.WATCHLIST, TickerVisibility.ALL)];
    const buckets = new Map<WatchCategoryId, number>();
    let uncategorizedCount = 0;
    const categories = new Map<string, WatchCategoryId | undefined>();

    const categoryMap = await this.categoryManager.getBatchCategory(tickers);
    for (const ticker of tickers) {
      const entry = categoryMap.get(ticker);
      if (!entry) {
        throw new Error(`Missing category for ticker ${ticker}`);
      }
      const { watch: watchCat } = entry;
      if (watchCat) {
        buckets.set(watchCat.id, (buckets.get(watchCat.id) ?? 0) + 1);
      } else {
        uncategorizedCount++;
      }
      categories.set(ticker, watchCat?.id);
    }

    this.bucketSnapshot = {
      categories,
      buckets: new Map(buckets),
      uncategorizedCount,
    };
    return { buckets, uncategorizedCount };
  }

  /**
   * Adjust snapshot counts for the changed tickers only.
   * @returns A copy of the updated summary, or undefined when the
   * incremental path cannot be used and a full recompute is needed.
   */
  private async adjustBucketSummary(changedTickers: readonly string[]): Promise<BucketSummary | undefined> {
    const snapshot = this.bucketSnapshot;
    if (!snapshot) {
      return undefined;
    }

    const tickers = this.domManager.getTickers(TickerArea.WATCHLIST, TickerVisibility.ALL);
    if (!this.matchesSnapshot(snapshot, tickers, changedTickers)) {
      return undefined;
    }

    const uniqueChanged = [...new Set(changedTickers)];
    if (uniqueChanged.length === 0) {
      return this.snapshotSummary(snapshot);
    }

    const categoryMap = await this.categoryManager.getBatchCategory(uniqueChanged);

    // Resolve every changed ticker before mutating, so a missing category leaves the snapshot untouched.
    const nextCategories = new Map<string, WatchCategoryId | undefined>();
    for (const ticker of uniqueChanged) {
      const entry = categoryMap.get(ticker);
      if (!entry) {
        throw new Error(`Missing category for ticker ${ticker}`);
      }
      nextCategories.set(ticker, entry.watch?.id);
    }

    for (const [ticker, nextId] of nextCategories) {
      const prevId = snapshot.categories.get(ticker);
      if (prevId !== nextId) {
        this.adjustSnapshotBucket(snapshot, prevId, -1);
        this.adjustSnapshotBucket(snapshot, nextId, 1);
        snapshot.categories.set(ticker, nextId);
      }
    }
    return this.snapshotSummary(snapshot);
  }

  /** Copy a snapshot's buckets into a standalone summary. */
  private snapshotSummary(snapshot: BucketSnapshot): BucketSummary {
    return { buckets: new Map(snapshot.buckets), uncategorizedCount: snapshot.uncategorizedCount };
  }

  /**
   * Whether the snapshot still describes the current watchlist (size and
   * membership) and every changed ticker belongs to that watchlist.
   */
  private matchesSnapshot(snapshot: BucketSnapshot, tickers: Set<string>, changedTickers: readonly string[]): boolean {
    if (tickers.size !== snapshot.categories.size) {
      return false;
    }
    for (const ticker of snapshot.categories.keys()) {
      if (!tickers.has(ticker)) {
        return false;
      }
    }
    return changedTickers.every((ticker) => tickers.has(ticker));
  }

  /**
   * Apply a single-ticker delta to a snapshot bucket, treating
   * `undefined` as the uncategorized count and dropping emptied buckets.
   */
  private adjustSnapshotBucket(snapshot: BucketSnapshot, categoryId: WatchCategoryId | undefined, delta: number): void {
    if (categoryId === undefined) {
      snapshot.uncategorizedCount += delta;
      return;
    }
    const next = (snapshot.buckets.get(categoryId) ?? 0) + delta;
    if (next <= 0) {
      snapshot.buckets.delete(categoryId);
    } else {
      snapshot.buckets.set(categoryId, next);
    }
  }

  // ── Single-ticker painters ──

  /**
   * Reset visual state (symbol color, flag color) for a single
   * ticker row back to defaults.
   */
  private resetTickerVisuals($symbol: JQuery<HTMLElement>, context: AreaPaintContext): void {
    // Reset symbol color
    $symbol.css('color', Constants.UI.COLORS.DEFAULT);

    // Reset flag color
    $symbol.closest(context.itemSelector).find(context.flagSelector).css('color', Constants.UI.COLORS.DEFAULT);
  }

  /**
   * Find the symbol DOM element for a ticker in the given area.
   * @returns jQuery collection (may be empty if ticker not found)
   */
  private findSingleSymbol(area: TickerArea, ticker: string): JQuery<HTMLElement> {
    return $(area.getSymbolSelector(TickerVisibility.ALL)).filter(
      (_: number, el: HTMLElement) => (el.textContent || el.innerHTML) === ticker
    );
  }

  /**
   * Paint the symbol text color for a single ticker.
   * resetArea already set all symbols to default; this only overrides if non-default.
   */
  private paintSymbolColor($symbol: JQuery<HTMLElement>, color: string): void {
    if (color !== Constants.UI.COLORS.DEFAULT) {
      $symbol.css('color', color);
    }
  }

  /**
   * Paint the flag for a single ticker, deriving the flag element from
   * the ticker row (resetArea already set default; only override if present).
   */
  private paintSingleFlag(
    $symbol: JQuery<HTMLElement>,
    itemSelector: string,
    flagSelector: string,
    flagColor?: string
  ): void {
    if (!flagColor) {
      return;
    }
    const $flags = $symbol.closest(itemSelector).find(flagSelector);
    if ($flags.length > 0) {
      $flags.css('color', flagColor);
    }
  }

  // ── Ticker tag painters ──

  /**
   * Reconcile the supplemental tag badges rendered beside a watchlist symbol.
   *
   * Badges live in an owned sibling container so the host symbol text and
   * row content are never modified. Tags apply to WATCHLIST rows only —
   * screener rows and the ticker header never receive badges. Tag semantics
   * are owned by {@link TickerTag}; this manager owns their presentation.
   */
  private paintTickerTags($symbol: JQuery<HTMLElement>, area: TickerArea, tags: readonly TickerTag[]): void {
    if (area !== TickerArea.WATCHLIST) {
      return;
    }

    const desired = new Map<TickerTag, TickerTagVisual>();
    for (const tag of tags) {
      const visual = TICKER_TAG_VISUALS[tag];
      if (visual !== undefined) {
        desired.set(tag, visual);
      }
    }
    const $owned = $symbol.siblings(TAG_CONTAINER_SELECTOR);

    // No renderable tags — drop any obsolete owned container
    if (desired.size === 0) {
      $owned.remove();
      return;
    }

    const $container = $owned.length > 0 ? $owned.first() : this.createTagContainer($symbol);
    this.reconcileTagBadges($container, desired);
  }

  /**
   * Fire-and-forget trend comparison: never blocks painting, clears any stale
   * badge first, and the generation guard drops superseded schedules.
   */
  private async scheduleTrendCheck(
    area: TickerArea,
    ticker: string,
    check: TrendCheck,
    $symbol: JQuery<HTMLElement>
  ): Promise<void> {
    const generation = (this.trendCheckGenerations.get(ticker) ?? 0) + 1;
    this.trendCheckGenerations.set(ticker, generation);

    // Drop any existing badge now so a stale color never shows while fetching.
    const $owned = $symbol.siblings(TAG_CONTAINER_SELECTOR);
    if ($owned.length > 0) {
      const $container = $owned.first();
      $container.children(`.${Constants.UI.TAGS.TREND_BADGE_CLASS}`).remove();
      if ($container.children().length === 0) {
        $container.remove();
      }
    }

    const computed = await this.fetchComputedTrend(ticker, check);

    if (this.trendCheckGenerations.get(ticker) !== generation) {
      return;
    }
    const $current = this.findSingleSymbol(area, ticker);
    if ($current.length === 0) {
      return;
    }
    if (computed === undefined) {
      this.paintTrendBadge($current, check, undefined);
    } else if (computed !== check.trend) {
      this.paintTrendBadge($current, check, computed);
    }
    // Match: do nothing — the badge was already cleared synchronously above
    // and the generation guard prevents a stale schedule from re-adding it.
  }

  /**
   * Fetch the computed trend at the check's timeframe only (no fallback);
   * failures yield undefined and a log line, never a retry.
   */
  private async fetchComputedTrend(ticker: string, check: TrendCheck): Promise<TickerTrend | undefined> {
    try {
      const analysis = await this.barkatManager.getTickerAnalysis(ticker);
      const row = analysis.timeframes.find((candidate) => candidate.timeframe === check.timeframe);
      if (row === undefined) {
        console.warn(
          `[PaintManager] Trend check unavailable for ${ticker} (${check.timeframe}): missing timeframe row for ${check.timeframe}`
        );
        return undefined;
      }
      const computed = toTickerTrend(row.trend);
      if (computed === undefined) {
        console.warn(
          `[PaintManager] Trend check unavailable for ${ticker} (${check.timeframe}): unknown trend value: ${row.trend}`
        );
        return undefined;
      }
      return computed;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[PaintManager] Trend check unavailable for ${ticker} (${check.timeframe}): ${message}`);
      return undefined;
    }
  }

  /**
   * Create and insert an owned tag container immediately after the symbol.
   */
  private createTagContainer($symbol: JQuery<HTMLElement>): JQuery<HTMLElement> {
    const $container = $('<span>').addClass(TAG_CONTAINER_CLASS);
    $symbol.after($container);
    return $container;
  }

  /**
   * Align the container's badges with the desired tags without
   * duplicating badges that are already present.
   */
  private reconcileTagBadges($container: JQuery<HTMLElement>, desired: ReadonlyMap<TickerTag, TickerTagVisual>): void {
    $container.children(TAG_BADGE_SELECTOR).each((_: number, element: HTMLElement) => {
      const tag = $(element).attr(TAG_ATTRIBUTE);
      if (tag === undefined || !desired.has(tag as TickerTag)) {
        $(element).remove();
      }
    });

    for (const [tag, visual] of desired) {
      const selector = `[${TAG_ATTRIBUTE}="${tag}"]`;
      if ($container.children(selector).length === 0) {
        $container.append(this.createTagBadge(tag, visual));
      }
    }
  }

  /**
   * Build a single owned tag badge carrying its icon and tooltip.
   */
  private createTagBadge(tag: TickerTag, visual: TickerTagVisual): JQuery<HTMLElement> {
    return $('<span>')
      .addClass(TAG_BADGE_CLASS)
      .attr(TAG_ATTRIBUTE, tag)
      .attr('title', visual.tooltip)
      .text(visual.icon);
  }

  // ── Trend comparison badges ──

  /**
   * Render a mismatch dot or an unavailable hollow ring; the badge carries no
   * TAG_ATTRIBUTE, so static tag reconciliation never removes it.
   */
  private paintTrendBadge($symbol: JQuery<HTMLElement>, check: TrendCheck, computed: TickerTrend | undefined): void {
    const savedCategory = ALL_FLAG_CATEGORIES.find((c) => (c.id as string) === (check.trend as string));
    const computedCategory =
      computed === undefined ? undefined : ALL_FLAG_CATEGORIES.find((c) => (c.id as string) === (computed as string));
    const state = computedCategory ? 'mismatch' : 'unavailable';
    const title = computedCategory
      ? `Trend Mismatch — ${check.timeframe}\nSaved: ${savedCategory?.label ?? check.trend}\nBarkat: ${computedCategory.label}`
      : `Barkat Trend Unavailable — ${check.timeframe}`;
    const color = computedCategory?.color ?? 'transparent';

    // Reuse the row's single trend badge, creating one in the owned container when absent.
    const $owned = $symbol.siblings(TAG_CONTAINER_SELECTOR);
    const $container = $owned.length > 0 ? $owned.first() : this.createTagContainer($symbol);
    const $existing = $container.children(`.${Constants.UI.TAGS.TREND_BADGE_CLASS}`);
    let $badge: JQuery<HTMLElement>;
    if ($existing.length > 0) {
      $badge = $existing.first();
    } else {
      $badge = $('<span>').addClass(Constants.UI.TAGS.TREND_BADGE_CLASS);
      $container.append($badge);
    }
    $badge
      .attr(Constants.UI.TAGS.TREND_STATE_ATTRIBUTE, state)
      .attr('title', title)
      .css('background-color', color)
      .text('');
  }
}

// ── Owned ticker tag nodes ──
/** Container rendered as a sibling of a watchlist symbol (never inside it). */
const TAG_CONTAINER_CLASS = Constants.UI.TAGS.CONTAINER_CLASS;
const TAG_CONTAINER_SELECTOR = `.${TAG_CONTAINER_CLASS}`;
/** Badge rendered inside a tag container. */
const TAG_BADGE_CLASS = Constants.UI.TAGS.BADGE_CLASS;
const TAG_BADGE_SELECTOR = `.${TAG_BADGE_CLASS}`;
/** Attribute carrying the source {@link TickerTag} value on a badge. */
const TAG_ATTRIBUTE = Constants.UI.TAGS.ATTRIBUTE;

/** Presentation metadata for a single supplemental tag. */
interface TickerTagVisual {
  readonly icon: string;
  readonly tooltip: string;
}

/** Badge metadata keyed by tag; tags without an entry are not rendered. */
const TICKER_TAG_VISUALS: Readonly<Partial<Record<TickerTag, TickerTagVisual>>> = {
  [TickerTag.TIMEFRAME_PENDING]: {
    icon: '🕒',
    tooltip: 'Timeframe Pending — YR timeframe not selected',
  },
  [TickerTag.FNO]: {
    icon: '○',
    tooltip: 'F&O — Futures & Options',
  },
};
