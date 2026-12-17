import { IDomManager } from '../../manager/presentation/dom';
import { Constants } from '../../models/shared/constant';
import { IUIUtil } from '../../util/ui';
import { IAlertHandler } from '../barkat/alert/alert';
import { IJournalHandler } from '../barkat/workflow/journal';
import { IPanelHandler } from './panel';
import { ITickerHandler } from '../barkat/market/ticker';

/** Concise left/right click descriptions shown as the native hover tooltip. */
interface ToolbarButtonTooltip {
  /** Left-click action. */
  left: string;
  /** Right-click (context menu) action. */
  right: string;
  /** Optional modifier+left-click action, shown as `Ctrl+Left: …`. */
  modifier?: string;
}

export interface IToolbarHandler {
  /**
   * Builds the TradingView top action toolbar into the mounted `#aman-area` root.
   * Must be invoked after the main area is appended to the DOM.
   */
  render(): void;
}

/**
 * Builds the TradingView top action toolbar and wires its user interactions.
 */
export class ToolbarHandler implements IToolbarHandler {
  constructor(
    private readonly uiUtil: IUIUtil,
    private readonly tickerHandler: ITickerHandler,
    private readonly alertHandler: IAlertHandler,
    private readonly panelHandler: IPanelHandler,
    private readonly journalHandler: IJournalHandler,
    private readonly domManager: IDomManager
  ) {}

  /** @inheritdoc */
  public render(): void {
    const $area = $(`#${Constants.UI.IDS.AREAS.MAIN}`);
    const $topWrapper = this.uiUtil
      .buildWrapper(Constants.UI.IDS.AREAS.TOP, Constants.UI.POSITIONS.WRAPPER_WIDTH)
      .appendTo($area);

    $topWrapper
      .append(this.buildSwiftCheckbox())
      .append(this.buildSequenceButton())
      .append(this.buildAlertButton())
      .append(this.buildRefreshButton())
      .append(this.buildJournalButton());
  }

  private buildSwiftCheckbox(): JQuery {
    return this.uiUtil.buildCheckBox(Constants.UI.IDS.CHECKBOXES.SWIFT, false);
  }

  /**
   * Builds a toolbar button with its mandatory hover tooltip.
   * The tooltip lists the left-click action, the right-click action and,
   * when declared, the Ctrl+left-click action, one per line.
   */
  private buildToolbarButton(id: string, label: string, tooltip: ToolbarButtonTooltip, handler?: () => void): JQuery {
    const lines = [`Left: ${tooltip.left}`, `Right: ${tooltip.right}`];
    if (tooltip.modifier) {
      lines.push(`Ctrl+Left: ${tooltip.modifier}`);
    }
    const $button = handler ? this.uiUtil.buildButton(id, label, handler) : this.uiUtil.buildButton(id, label);
    return $button.attr('title', lines.join('\n'));
  }

  private buildSequenceButton(): JQuery {
    return this.buildToolbarButton(
      Constants.UI.IDS.BUTTONS.SEQUENCE,
      'S',
      { left: 'Start Tracking', right: 'Stop Tracking' },
      () => {
        void this.tickerHandler.startTracking();
      }
    ).on('contextmenu', (e) => {
      e.preventDefault();
      void this.tickerHandler.stopTracking(this.domManager.getTicker());
    });
  }

  private buildAlertButton(): JQuery {
    return this.buildToolbarButton(Constants.UI.IDS.BUTTONS.ALERT_CREATE, 'A', {
      left: 'Create Alert (+20%)',
      right: 'Link Investing Ticker',
      modifier: 'Map Exchange',
    })
      .on('click', (e) => this.alertHandler.handleAlertButton(e.originalEvent as MouseEvent))
      .on('contextmenu', (e) => {
        this.alertHandler.handleAlertContextMenu(e.originalEvent as MouseEvent);
      });
  }

  private buildRefreshButton(): JQuery {
    return this.buildToolbarButton(
      Constants.UI.IDS.BUTTONS.REFRESH,
      'R',
      { left: 'Refresh Alerts', right: 'Open Actions Panel' },
      () => this.alertHandler.handleRefreshButton()
    ).on('contextmenu', (e) => {
      e.preventDefault();
      void this.panelHandler.showPanel();
    });
  }

  private buildJournalButton(): JQuery {
    return this.buildToolbarButton(
      Constants.UI.IDS.BUTTONS.JOURNAL,
      'J',
      { left: 'Toggle Journal', right: 'Toggle Audit' },
      () => {
        this.journalHandler.handleJournalButton();
      }
    ).on('contextmenu', (e: JQuery.ContextMenuEvent) => {
      e.preventDefault();
      const auditAreaId = `#${Constants.UI.IDS.AREAS.AUDIT}`;
      // Toggle audit area visibility (audit data loaded via FIRST_LOAD event)
      this.uiUtil.toggleUI(auditAreaId);
    });
  }
}
