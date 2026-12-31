import { BaseBar, IBaseBar } from './base';
import { BarId, BarIndicatorUpdate, BarStatus } from '../../../models/presentation/bar';
import { DomainEventType } from '../../../models/barkat/domain_event';
import { TickerTimeframe, TimeframeInfo } from '../../../models/barkat/market/timeframe';
import { BarkatStatus, BarkatTimeframeAnalysis } from '../../../models/barkat/market/analysis';
import { Trend } from '../../../models/barkat/market/ticker';
import { ITimeFrameManager } from '../../../manager/barkat/market/timeframe';
import { IBarkatManager } from '../../../manager/barkat/market/barkat';
import { IDomManager } from '../../../manager/presentation/dom';
import { Notifier } from '../../../util/notify';

// ── Module Constants ──

/** Emoji prefix displayed before the timeframe chips. */
const EMOJI_TIMEFRAMES = '\u{1F9ED}';

/** Namespaced jQuery event namespace for delegated bindings on this bar. */
const EVENT_NS = 'bar-tf';

/** Severity glyph per assessed, non-`pass` verdict on a selected chip. */
const VERDICT_GLYPHS = {
  warning: '\u26A0\uFE0F',
  fail: '\u274C',
} as const;

/** Green tick for an unselected chip that Barkat assesses as `pass` (preferred). */
const PREFERRED_GLYPH = '\u2705';

/** Readable label and tooltip emoji for one analysis-policy trend. */
interface TrendPresentation {
  /** Human-readable trend name used in the tooltip. */
  readonly label: string;
  /** Emoji shown before the trend name. */
  readonly emoji: string;
}

/** Readable label and tooltip emoji for each analysis-policy trend; unknown values stay undefined. */
const TREND_PRESENTATION: Readonly<Partial<Record<Trend, TrendPresentation>>> = {
  [Trend.UPTREND]: { label: 'Uptrend', emoji: '\u{1F4C8}' },
  [Trend.SIDEWAYS]: { label: 'Consolidation', emoji: '\u27A1\uFE0F' },
  [Trend.DOWNTREND]: { label: 'Downtrend', emoji: '\u{1F4C9}' },
};

/** Emoji for one verdict, shared by the corner badge and the chip tooltip. */
function statusEmoji(status: BarkatStatus): string {
  return status === 'pass' ? PREFERRED_GLYPH : VERDICT_GLYPHS[status];
}

/** Badge policy: badges mark mismatches, except an unselected preferred frame. */
function indicatorBadge(status: BarkatStatus, isActive: boolean): string {
  if (isActive === (status === 'pass')) {
    return '';
  }
  return statusEmoji(status);
}

/** Native title lines: verdict and optional known-trend line. */
function indicatorTitle(row: BarkatTimeframeAnalysis, isActive: boolean, trend: TrendPresentation | undefined): string {
  const verdict = row.status === 'pass' && !isActive ? 'preferred' : row.status;
  const lines = [`${statusEmoji(row.status)} Barkat: ${verdict}`];
  if (trend !== undefined) {
    lines.push(`${trend.emoji} Trend: ${trend.label}`);
  }
  return lines.join('\n');
}

// ── Data contract ──

/**
 * Mandatory data for the timeframe bar: the ticker captured before the selection
 * load plus the backend selection (active codes and review exemption) for it.
 *
 * Capturing the ticker first binds any later analysis to the exact request that
 * produced the painted selection, so a late resolve or a ticker switch never
 * queries against the wrong ticker.
 */
interface TimeFrameBarData extends TimeframeInfo {
  /** Ticker captured before the selection load. */
  readonly ticker: string;
}

/**
 * Interface for the timeframe bar presentation component.
 * Renders clickable timeframe chips and handles toggle interactions.
 *
 * Preserves the existing exported type name as a type alias to {@link IBaseBar}.
 */
export type ITimeFrameHandler = IBaseBar;

/**
 * Timeframe bar below the display card.
 *
 * Shows all six possible timeframe codes as clickable chips.
 * Active chips (those in the backend ticker.timeframes) are colored;
 * inactive chips are muted. Clicking toggles the code on/off in the backend.
 *
 * Barkat analysis is a secondary, read-only overlay delivered through the shared
 * optional-indicator lifecycle: chips paint from the selection load alone (while
 * the bar is hidden during that mandatory phase), then badges and native `title`
 * hints are updated in place once the analysis resolves: every assessed chip with
 * a known trend gets a decorative, aria-hidden marker token and multi-line tooltip,
 * while the badge stays mismatch-only. The single authoritative policy table lives in
 * {@link loadIndicators}. Full analysis detail lives in
 * the side panel, so no metric-level markup is rendered here. Analysis failure is
 * quiet (no notifications) and only marks indicators unavailable through BaseBar.
 * Review-exempt ticker types skip this phase entirely (see
 * {@link shouldLoadIndicators}).
 *
 * Compact-only: does not override {@link renderDetails} so BaseBar renders
 * compact content directly without disclosure shell.
 *
 * Listens to TICKER_CHANGED (ticker switch), TICKER_TIMEFRAMES_CHANGED (toggle
 * result), and TICKER_CATEGORY_CHANGED / TICKER_METADATA_CHANGED (ticker type and
 * classification changes that alter review exemption) to re-render when state changes.
 */
export class TimeFrameBar extends BaseBar<TimeFrameBarData> implements ITimeFrameHandler {
  /** Prevents concurrent toggle operations. */
  private toggling = false;

  constructor(
    private readonly timeFrameManager: ITimeFrameManager,
    private readonly barkatManager: IBarkatManager,
    private readonly domManager: IDomManager
  ) {
    super(BarId.TIMEFRAME);
  }

  // ── Event/data contracts ──

  /** @inheritdoc */
  protected get refreshEvents(): readonly DomainEventType[] {
    return [
      DomainEventType.TICKER_CHANGED,
      DomainEventType.TICKER_TIMEFRAMES_CHANGED,
      DomainEventType.TICKER_CATEGORY_CHANGED,
      DomainEventType.TICKER_METADATA_CHANGED,
    ];
  }

  /** @inheritdoc */
  protected async loadData(): Promise<TimeFrameBarData> {
    const ticker = this.domManager.getTicker();
    const selection = await this.timeFrameManager.getTimeFrameInfo(ticker);
    return { ticker, ...selection };
  }

  /** @inheritdoc */
  protected resolveStatus(data: TimeFrameBarData): BarStatus {
    const activeCodes = data.activeCodes;
    if (activeCodes.length < 3) {
      return BarStatus.ERROR;
    }
    const hasYr = activeCodes.includes(TickerTimeframe.YR);
    return hasYr ? BarStatus.OK : BarStatus.WARN;
  }

  // ── Optional indicators (Barkat analysis overlay) ──

  /** @inheritdoc */
  protected override get supportsIndicators(): boolean {
    return true;
  }

  /**
   * Skips the Barkat analysis phase for review-exempt ticker types (INDEX/COMPOSITE):
   * those tickers have no meaningful timeframe review, so chips paint from the
   * selection alone with no marker and no analysis request.
   *
   * @inheritdoc
   */
  protected override shouldLoadIndicators(data: TimeFrameBarData): boolean {
    return !data.reviewExempt;
  }

  /**
   * Loads Barkat analysis for the captured ticker. Every assessed row with a
   * known trend gets a decorative aria-hidden marker token and verdict/trend tooltip;
   * badges remain mismatch-only. Missing/unknown trends have verdict-only titles.
   *
   * | Selected | Verdict   | Badge | Tooltip lines |
   * | -------- | --------- | ----- | ------------- |
   * | yes      | `pass`    | none  | `✅ Barkat: pass` / `📈 Trend: <Label>` |
   * | yes      | `warning` | ⚠️    | `⚠️ Barkat: warning` / `📈 Trend: <Label>` |
   * | yes      | `fail`    | ❌    | `❌ Barkat: fail` / `📈 Trend: <Label>` |
   * | no       | `pass`    | ✅    | `✅ Barkat: preferred` / `📈 Trend: <Label>` |
   * | no       | `warning` | none  | `⚠️ Barkat: warning` / `📈 Trend: <Label>` |
   * | no       | `fail`    | none  | `❌ Barkat: fail` / `📈 Trend: <Label>` |
   *
   * LF separators render as browser tooltip lines; the trend line appears only for a
   * known trend. Unassessed YR/DL get no tooltip. Every known trend sets the chip tooltip
   * and a fixed token on the decorative marker; the token drives the direction
   * styling in LESS. If trend is missing or unknown, mismatching chips retain
   * verdict-only decoration while matching chips stay untouched. The decorative marker is
   * `aria-hidden`. Verdict values are
   * backend-owned (see `models/barkat/market/analysis.ts`); the update shape and in-place
   * application contract belong to {@link BarIndicatorUpdate} / `BaseBar`. A
   * rejection propagates to BaseBar, which marks indicators unavailable quietly.
   *
   * @inheritdoc
   */
  protected override async loadIndicators(data: TimeFrameBarData): Promise<readonly BarIndicatorUpdate[]> {
    const analysis = await this.barkatManager.getTickerAnalysis(data.ticker);
    const updates: BarIndicatorUpdate[] = [];

    for (const row of analysis.timeframes) {
      const isActive = data.activeCodes.includes(row.timeframe);
      const trend = TREND_PRESENTATION[row.trend];
      const mismatched = isActive !== (row.status === 'pass');
      if (trend === undefined && !mismatched) {
        continue;
      }
      const chipSelector = `.${this.bemElement('chip')}[${this.bemDataAttr('code')}="${row.timeframe}"]`;
      updates.push({
        selector: chipSelector,
        badge: indicatorBadge(row.status, isActive),
        title: indicatorTitle(row, isActive, trend),
      });
      if (trend !== undefined) {
        updates.push({
          selector: `${chipSelector} .${this.bemElement('chip-trend')}`,
          badge: '',
          title: row.trend,
        });
      }
    }

    return updates;
  }

  // ── Rendering ──

  /** @inheritdoc */
  protected renderCompact(data: TimeFrameBarData): string {
    const activeSet = new Set(data.activeCodes);
    const chipsHtml = this.buildChipsHtml(activeSet);
    return `${EMOJI_TIMEFRAMES} ${chipsHtml}`;
  }

  // ── Post-paint hook — delegated chip bindings ──

  /** @inheritdoc */
  protected override onPaint($root: JQuery, _data: TimeFrameBarData): void {
    this.bindChipClicks($root);
  }

  // ── Binding ──

  /**
   * Binds delegated chip click handler with namespaced off/on deduplication.
   * @param $root - jQuery-wrapped bar root element
   */
  private bindChipClicks($root: JQuery): void {
    const chipSelector = `.${this.bemElement('chip')}`;
    $root.off(`click.${EVENT_NS}`, chipSelector).on(`click.${EVENT_NS}`, chipSelector, (e) => {
      e.stopPropagation();
      void this.handleChipClick($(e.currentTarget as HTMLElement));
    });
  }

  // ── Toggle Workflow ──

  /**
   * Handles click on a timeframe chip.
   * Toggles the timeframe code in the backend via TimeFrameManager,
   * then re-renders the bar on failure (successful toggle triggers
   * a domain event that also calls refresh).
   * @param $chip - The clicked chip element
   */
  private async handleChipClick($chip: JQuery): Promise<void> {
    const code = $chip.attr(this.bemDataAttr('code')) as TickerTimeframe | undefined;
    if (!code) {
      return;
    }

    if (this.toggling) {
      return;
    }
    this.toggling = true;

    // Add loading state
    $chip.addClass(this.bemElementModifier('chip', 'loading'));

    try {
      // Successful toggle publishes TICKER_TIMEFRAMES_CHANGED -> event handler calls refresh()
      await this.timeFrameManager.toggleTimeframe(code);
    } catch (error) {
      Notifier.warn(`Failed to toggle timeframe ${code}: ${(error as Error).message}`);
      // Re-render to restore actual backend state (no event published on failure)
      await this.refresh();
    } finally {
      this.toggling = false;
    }
  }

  // ── Markup Builders ──

  /**
   * Builds the inner HTML for all six timeframe chips in display order.
   * @param activeSet - Set of backend-active timeframe codes
   */
  private buildChipsHtml(activeSet: Set<TickerTimeframe>): string {
    // All timeframe codes in catalog order — enum values match static catalog order
    const allCodes = Object.values(TickerTimeframe);
    return allCodes.map((code) => this.buildChip(code, activeSet.has(code))).join('');
  }

  /**
   * Builds one chip button with an empty,
   * decorative aria-hidden trend marker whose token drives the chip colors.
   * The mismatch badge is an absolutely positioned overlay. The marker starts
   * empty until analysis resolves, when its token is written in place and the
   * chip is never replaced. Chips carry no initial tooltip; assessed chips get a
   * verdict/trend tooltip after analysis resolves (see {@link loadIndicators}),
   * while YR/DL never get one.
   * @param code - Timeframe code (YR, SMN, etc.)
   * @param isActive - Whether this chip is currently active in the backend
   */
  private buildChip(code: TickerTimeframe, isActive: boolean): string {
    const chipClass = this.bemElement('chip');
    const stateClass = isActive
      ? this.bemElementModifier('chip', 'active')
      : this.bemElementModifier('chip', 'inactive');
    const codeAttr = this.bemDataAttr('code');

    const trendMarker = `<span class="${this.bemElement('chip-trend')}" aria-hidden="true"></span>`;
    return [
      `<button type="button" class="${chipClass} ${stateClass}" ${codeAttr}="${code}" `,
      `aria-pressed="${isActive ? 'true' : 'false'}">`,
      `${trendMarker}${code}</button>`,
    ].join('');
  }
}
