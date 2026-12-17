import { BaseBar, IBaseBar } from './base';
import { BarId, BarStatus } from '../../../models/presentation/bar';
import { BucketSummary, ALL_WATCH_CATEGORIES, WatchCategoryId } from '../../../models/barkat/market/watch';
import { IPaintManager } from '../../../manager/presentation/paint';
import { IFilterManager } from '../../../manager/presentation/filter';
import { DomainEvent, DomainEventType } from '../../../models/barkat/domain_event';

/** jQuery `event.which` code for the primary (left) mouse button. */
const LEFT_MOUSE_BUTTON = 1;
/** jQuery `event.which` code for the middle mouse button. */
const MIDDLE_MOUSE_BUTTON = 2;

/** jQuery `event.which` code for the primary (left) mouse button. */
const LEFT_MOUSE_BUTTON = 1;
/** jQuery `event.which` code for the middle mouse button. */
const MIDDLE_MOUSE_BUTTON = 2;

/**
 * Compact watchlist bar displaying category filter chips.
 *
 * Renders {@link ALL_WATCH_CATEGORIES} as clickable color chips.
 * Left-click applies a symbol filter (category selection), middle-click applies
 * a direct/global flag filter, and right-click/contextmenu applies a flag filter
 * (narrowing an active category selection, or showing a global flag view).
 *
 * WatchlistBar subscribes directly to its domain refresh events.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- intentionally empty marker interface; identity only, no members
export interface IWatchlistBar extends IBaseBar {}

/**
 * Compact watchlist bar displaying category filter chips.
 *
 * Each chip shows the category count, with the category label in metadata. Left-click delegates
 * symbol filtering to {@link IFilterManager.applySymbolFilter} (ctrl adds a color additively),
 * middle-click delegates a direct/global flag filter to
 * {@link IFilterManager.applyGlobalFlagFilter}, and contextmenu delegates flag filtering to
 * {@link IFilterManager.applyFlagFilter} — narrowing the active category selection when one
 * exists, otherwise showing a global flag view.
 *
 * The compact row is rendered inside BaseBar's disclosure toggle; details contain Blacklisted.
 *
 * @see {@link IWatchlistBar} for the public contract.
 */
export class WatchlistBar extends BaseBar<BucketSummary> implements IWatchlistBar {
  /** jQuery event namespace for delegated handlers on the chip selector. */
  private readonly chipEventNs = 'bar-watchlist';

  /**
   * Tickers targeted by the in-flight event refresh: set by {@link loadDataForEvent}, cleared by
   * {@link loadData} on the full path and after consumption in {@link onPaint}. Race-safe because the
   * revision-gated paint runs synchronously after the load resolves, so stale refreshes return before
   * paint and never consume a newer refresh's pending tickers.
   */
  private pendingFilterTickers: readonly string[] | undefined;

  /**
   * @param paintManager Provides bucket summary data via {@link IPaintManager.summarizeBuckets}.
   * @param filterManager Receives symbol and flag filter operations.
   */
  constructor(
    private readonly paintManager: IPaintManager,
    private readonly filterManager: IFilterManager
  ) {
    super(BarId.WATCHLIST);
  }

  /** The bar owns direct domain-event refresh subscriptions. */
  protected get refreshEvents(): readonly DomainEventType[] {
    return [
      DomainEventType.FIRST_LOAD,
      DomainEventType.WATCHLIST_CHANGED,
      DomainEventType.TICKER_CHANGED,
      DomainEventType.TICKER_TRACKING_STARTED,
      DomainEventType.TICKER_TRACKING_STOPPED,
      DomainEventType.TICKER_METADATA_CHANGED,
      DomainEventType.TICKER_CATEGORY_CHANGED,
      DomainEventType.TICKER_TIMEFRAMES_CHANGED,
    ];
  }

  /** Retain the chip bar content while bucket data refreshes. */
  protected override get retainContentOnRefresh(): boolean {
    return true;
  }

  /** @inheritdoc */
  protected async loadData(): Promise<BucketSummary> {
    this.pendingFilterTickers = undefined;
    return this.paintManager.summarizeBuckets();
  }

  /** Targeted loads for single-ticker-ish events; all other events fall back to {@link loadData}. */
  protected override async loadDataForEvent(event: DomainEvent): Promise<BucketSummary> {
    const tickers =
      event.type === DomainEventType.TICKER_CATEGORY_CHANGED
        ? event.tickers
        : event.type === DomainEventType.TICKER_TIMEFRAMES_CHANGED ||
            event.type === DomainEventType.TICKER_METADATA_CHANGED
          ? [event.ticker]
          : undefined;
    if (tickers === undefined) {
      return this.loadData();
    }
    this.pendingFilterTickers = tickers;
    return this.paintManager.summarizeBuckets(tickers);
  }

  /**
   * Render compact chips for all non-blacklisted watch categories in canonical order.
   * Each chip is a lightweight span with data-color, title, aria-label, and count.
   * DEFAULT_DAILY display count includes uncategorizedCount.
   */
  protected renderCompact(data: BucketSummary): string {
    const chips = ALL_WATCH_CATEGORIES.filter((category) => category.id !== WatchCategoryId.BLACKLISTED)
      .map((category) => {
        const count = data.buckets.get(category.id) ?? 0;
        const displayCount = category.id === WatchCategoryId.DEFAULT_DAILY ? count + data.uncategorizedCount : count;
        return this.renderCategoryChip(category.label, category.color, displayCount);
      })
      .join('');

    return `<span class="${this.bemElement('row')}">${chips}<span class="${this.bemElement(
      'chevron'
    )}" aria-hidden="true">›</span></span>`;
  }

  /** Render the sole expanded detail row for the blacklisted category. */
  protected override renderDetails(data: BucketSummary): string {
    const category = ALL_WATCH_CATEGORIES.find((item) => item.id === WatchCategoryId.BLACKLISTED);
    if (!category) {
      return '';
    }

    const count = data.buckets.get(category.id) ?? 0;
    return `<div class="${this.bemElement('details-row')}"><span class="${this.bemElement(
      'details-label'
    )}">${category.label}: </span>${this.renderCategoryChip(category.label, category.color, count)}</div>`;
  }

  /**
   * Resolve bar status from bucket counts.
   *
   * - SET_JOURNAL count 0 → {@link BarStatus.ERROR} (wins when both are zero).
   * - RUNNING count 0 → {@link BarStatus.WARN}.
   * - Otherwise → {@link BarStatus.OK}.
   */
  protected resolveStatus(data: BucketSummary): BarStatus {
    const setJournalCount = data.buckets.get(WatchCategoryId.SET_JOURNAL) ?? 0;
    const runningCount = data.buckets.get(WatchCategoryId.RUNNING) ?? 0;

    if (setJournalCount === 0) {
      return BarStatus.ERROR;
    }
    if (runningCount === 0) {
      return BarStatus.WARN;
    }
    return BarStatus.OK;
  }

  /** Ignore clicks originating from a filter chip; other clicks toggle details. */
  protected override onLeftClick(event: JQuery.ClickEvent): void {
    const target = event.target as
      | {
          closest?: (selector: string) => unknown;
          matches?: (selector: string) => boolean;
        }
      | undefined;

    if (target?.closest?.('span[data-color]') || target?.matches?.('span[data-color]')) {
      return;
    }

    super.onLeftClick(event);
  }

  /**
   * Bind delegated mousedown and contextmenu handlers on the chip selector,
   * then reapply filters (targeted when pending tickers are present, full otherwise)
   * so the active filter chain survives summary repaint.
   *
   * Left mousedown → {@link IFilterManager.applySymbolFilter} (ctrl adds additively).
   * Middle mousedown → {@link IFilterManager.applyGlobalFlagFilter} (direct/global flag filter).
   * Right mousedown is ignored; contextmenu → {@link IFilterManager.applyFlagFilter}
   * (narrows active category selection or shows global flag view) with
   * preventDefault/stopPropagation.
   */
  protected override onPaint($root: JQuery, _data: BucketSummary): void {
    const chipSelector = 'span[data-color]';

    $root
      .off(`mousedown.${this.chipEventNs}`, chipSelector)
      .on(`mousedown.${this.chipEventNs}`, chipSelector, (event: JQuery.MouseDownEvent) => {
        event.stopPropagation();

        const color = $(event.target).data('color') as string | undefined;
        if (!color) {
          return;
        }

        if (event.which === MIDDLE_MOUSE_BUTTON) {
          this.filterManager.applyGlobalFlagFilter(color);
          return;
        }

        if (event.which === LEFT_MOUSE_BUTTON) {
          this.filterManager.applySymbolFilter(color, event.originalEvent?.ctrlKey ?? false);
        }
      });

    $root
      .off(`contextmenu.${this.chipEventNs}`, chipSelector)
      .on(`contextmenu.${this.chipEventNs}`, chipSelector, (event: JQuery.ContextMenuEvent) => {
        event.preventDefault();
        event.stopPropagation();

        const color = $(event.target).data('color') as string | undefined;
        if (!color) {
          return;
        }

        this.filterManager.applyFlagFilter(color);
      });

    this.filterManager.reapplyFilters(this.pendingFilterTickers);
    this.pendingFilterTickers = undefined;
  }

  /** Render a category label/count chip shared by compact and detail output. */
  private renderCategoryChip(label: string, color: string, count: number): string {
    return `<span class="${this.bemElement('chip')}" data-color="${color}" title="${label}: ${count}" aria-label="${label}: ${count}">${count}</span>`;
  }
}
