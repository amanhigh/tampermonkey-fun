import { Constants } from '../../models/shared/constant';
import { TickerArea, TickerVisibility } from '../../models/presentation/dom';

/** Kind of filter step applied to watchlist rows. */
type FilterKind = 'symbol' | 'flag';

/**
 * Filter options for watchlist manipulation
 */
interface WatchlistFilter {
  kind: FilterKind;
  color: string;
  /** Additive steps append to the chain instead of replacing it. */
  additive: boolean;
}

/**
 * Interface for managing watchlist filter-chain UI behavior.
 * All DOM and symbol/flag filter application are scoped here.
 * Pure UI — no ticker state, persistence, or domain events.
 */
export interface IFilterManager {
  /**
   * Apply a symbol-based filter to the watchlist.
   * Without ctrl the chain is replaced by a fresh category selection and any
   * flag narrowing is cleared; with ctrl the color is appended additively.
   * @param color - CSS color string to match against ticker symbols.
   * @param ctrl  - When true the filter is appended to the existing chain.
   */
  applySymbolFilter(color: string, ctrl: boolean): void;

  /**
   * Apply a flag-based filter to the watchlist.
   * Within an active category selection the chain is narrowed to rows matching
   * the flag (replacing any previous narrowing); otherwise the chain is
   * replaced by a global flag filter.
   * @param color - CSS color string to match against ticker flags.
   */
  applyFlagFilter(color: string): void;

  /**
   * Replace the chain with a global flag filter and clear category selection
   * and narrowing, ignoring any active category selection.
   * @param color - CSS color string to match against ticker flags.
   */
  applyGlobalFlagFilter(color: string): void;

  /**
   * Re-apply the current filter chain without modifying it.
   * Useful after a summary repaint.
   * When `tickers` is omitted or empty, every row is re-evaluated (full
   * reapply). When `tickers` is provided, only rows belonging to those
   * tickers (in both areas) are shown or hidden per the current chain and
   * flag narrowing, leaving all other rows untouched; the result for those
   * rows is identical to a full reapply.
   * @param tickers - Tickers whose rows to re-evaluate; omit for a full reapply.
   */
  reapplyFilters(tickers?: readonly string[]): void;
}

/**
 * Manages watchlist filter-chain UI behavior.
 * All DOM and symbol/flag filter application live here.
 * Pure UI — no ticker state, persistence, or domain events.
 */
export class FilterManager implements IFilterManager {
  /** Filter chain for watchlist operations */
  private filterChain: WatchlistFilter[] = [];

  /** True while an explicit category (color) selection is active. */
  private hasCategorySelection = false;

  /** Flag color narrowing the active category selection, when set. */
  private narrowFlagColor?: string;

  constructor() {
    // Seed default white symbol filter with no category selection or narrowing
    this.filterChain = [{ kind: 'symbol', color: Constants.UI.COLORS.DEFAULT, additive: false }];
    this.applyFilters();
  }

  /**
   * Reset watchlist layout and visibility. Does NOT reset visual decals
   * (colors, flags, tag badges) — those are handled by PaintManager.paint().
   */
  private resetWatchList(): void {
    // Increase Widget Height to prevent Line Filtering
    $(TickerArea.WATCHLIST.mainSelector).css('height', '20000px');

    // Show All Items
    $(TickerArea.WATCHLIST.line).show();
    $(TickerArea.SCREENER.line).show();

    // Disable List Transformation
    $(TickerArea.WATCHLIST.line).css('position', '');
    $(TickerArea.WATCHLIST.containerSelector).css('overflow', '');
  }

  /** @inheritdoc */
  applySymbolFilter(color: string, ctrl: boolean): void {
    if (ctrl) {
      // Additive symbol filter widens the active selection without resetting the chain
      this.filterChain.push({ kind: 'symbol', color, additive: true });
    } else {
      // Plain left-click starts a fresh category selection and clears narrowing
      this.filterChain = [{ kind: 'symbol', color, additive: false }];
      delete this.narrowFlagColor;
    }
    this.hasCategorySelection = true;
    this.applyFilters();
  }

  /** @inheritdoc */
  applyFlagFilter(color: string): void {
    if (this.hasCategorySelection) {
      // Narrow the active category selection, replacing any previous narrowing
      this.narrowFlagColor = color;
      this.applyFilters();
      return;
    }
    this.applyGlobalFlagFilter(color);
  }

  /** @inheritdoc */
  applyGlobalFlagFilter(color: string): void {
    this.filterChain = [{ kind: 'flag', color, additive: false }];
    this.hasCategorySelection = false;
    delete this.narrowFlagColor;
    this.applyFilters();
  }

  /** @inheritdoc */
  reapplyFilters(tickers?: readonly string[]): void {
    if (!tickers || tickers.length === 0) {
      this.applyFilters();
      return;
    }
    this.reapplyFiltersForTickers(tickers);
  }

  /**
   * Re-evaluate only the given tickers' rows against the current chain,
   * leaving every other row untouched.
   * @param tickers - Tickers whose rows to show or hide.
   */
  private reapplyFiltersForTickers(tickers: readonly string[]): void {
    const targeted = new Set(tickers);
    for (const area of [TickerArea.WATCHLIST, TickerArea.SCREENER]) {
      $(area.getSymbolSelector(TickerVisibility.ALL))
        .filter((_: number, el: HTMLElement) => targeted.has(el.textContent || el.innerHTML))
        .each((_: number, el: HTMLElement) => {
          const $row = $(el).closest(area.line);
          if (this.rowMatchesFilters(area, el, $row)) {
            $row.show();
          } else {
            $row.hide();
          }
        });
    }
  }

  /**
   * Whether one ticker row stays visible under the current chain and narrowing.
   * @param area - Ticker area the row belongs to.
   * @param symbolEl - Symbol element of the row.
   * @param $row - jQuery collection for the row element.
   */
  private rowMatchesFilters(area: TickerArea, symbolEl: HTMLElement, $row: JQuery<HTMLElement>): boolean {
    // Constructible chains are replacement-first then additive appends, so visibility is the union of matches.
    const symbolStyle = symbolEl.getAttribute('style') || '';
    const chainMatches = this.filterChain.some((filter) =>
      filter.kind === 'symbol'
        ? symbolStyle.includes(`color: ${filter.color}`)
        : $row.find(this.flagSelector(area, filter.color)).length > 0
    );
    if (!chainMatches) {
      return false;
    }
    return this.narrowFlagColor === undefined || $row.find(this.flagSelector(area, this.narrowFlagColor)).length > 0;
  }

  /**
   * Apply all filters in the current chain, then apply any active narrowing last.
   */
  private applyFilters(): void {
    this.resetWatchList();
    this.filterChain.forEach((filter) => this.filterWatchList(filter));
    if (this.narrowFlagColor !== undefined) {
      this.narrowByFlag(this.narrowFlagColor);
    }
  }

  /**
   * Helper method to hide all watchlist and screener items
   */
  private hideAllItems(): void {
    $(TickerArea.WATCHLIST.line).hide();
    $(TickerArea.SCREENER.line).hide();
  }

  /**
   * Build the colored flag selector for a ticker area.
   * @param area - Ticker area providing the flag selector.
   * @param color - Target flag color.
   */
  private flagSelector(area: TickerArea, color: string): string {
    return `${area.getFlagSelector()}[style*='color: ${color}']`;
  }

  /**
   * Show hidden watchlist and screener rows containing a matching selector.
   * @param watchlistSelector - Inner selector matched within watchlist rows.
   * @param screenerSelector  - Inner selector matched within screener rows.
   */
  private showHiddenMatches(watchlistSelector: string, screenerSelector: string): void {
    $(TickerArea.WATCHLIST.line + ':hidden')
      .has(watchlistSelector)
      .show();
    $(TickerArea.SCREENER.line + ':hidden')
      .has(screenerSelector)
      .show();
  }

  /**
   * Applies symbol-based filtering to watchlist and screener
   * @param color - Target color for filtering
   */
  private filterBySymbol(color: string): void {
    const symbolSelector = `${TickerArea.WATCHLIST.getSymbolSelector(TickerVisibility.ALL)}[style*='color: ${color}']`;
    const screenerSymbolSelector = `${TickerArea.SCREENER.getSymbolSelector(TickerVisibility.ALL)}[style*='color: ${color}']`;

    this.showHiddenMatches(symbolSelector, screenerSymbolSelector);
  }

  /**
   * Applies flag-based filtering to watchlist and screener
   * @param color - Target flag color for filtering
   */
  private filterByFlag(color: string): void {
    const watchlistFlag = this.flagSelector(TickerArea.WATCHLIST, color);
    const screenerFlag = this.flagSelector(TickerArea.SCREENER, color);

    this.showHiddenMatches(watchlistFlag, screenerFlag);
  }

  /**
   * Narrow the visible selection by hiding rows without a matching flag.
   * @param color - Target flag color rows must carry to stay visible.
   */
  private narrowByFlag(color: string): void {
    $(TickerArea.WATCHLIST.line)
      .not(`:has(${this.flagSelector(TickerArea.WATCHLIST, color)})`)
      .hide();
    $(TickerArea.SCREENER.line)
      .not(`:has(${this.flagSelector(TickerArea.SCREENER, color)})`)
      .hide();
  }

  /**
   * Filters the watchlist symbols based on the provided filter parameters
   */
  private filterWatchList(filter: WatchlistFilter): void {
    // Replacement steps hide all items before revealing what they match
    if (!filter.additive) {
      this.hideAllItems();
    }

    switch (filter.kind) {
      case 'symbol':
        this.filterBySymbol(filter.color);
        break;
      case 'flag':
        this.filterByFlag(filter.color);
        break;
    }
  }
}
