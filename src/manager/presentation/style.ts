import { Constants } from '../../models/shared/constant';
import { WaitUtil } from '../../util/wait';
import { IObserveUtil } from '../../util/observer';
import { ITimeFrameManager } from '../barkat/market/timeframe';

// Caps one Templates attempt so a broken menu cannot keep observers attached.
const TEMPLATE_EXPIRY_MS = 1000;
// One open covers the hotkey; the second covers the drawing toolbar switching to the selected drawing.
const TEMPLATE_MENU_OPENS = 2;
const TEMPLATE_TRACE = '[Barkat:Templates]';

/**
 * Interface for managing TradingView styles and toolbar operations
 */
export interface IStyleManager {
  /**
   * Selects a toolbar item by index
   * @param index - The toolbar index (0-based)
   * @returns True if selection was successful
   */
  selectToolbar(index: number): void;

  /**
   * Applies zone style based on timeframe and zone type
   * @param zoneType Zone type constants from TRADING.ZONES
   * @returns True if style was applied
   */
  applyZoneStyle(zoneType: string): void;

  /**
   * Applies named style using trading view selectors
   * @param styleName Name of style to apply
   * @returns True if style was applied
   */
  applyStyle(styleName: string): void;

  /**
   * Function to clear all items.
   */
  clearAll(): void;
}

/**
 * Manages TradingView style and toolbar operations
 */
export class StyleManager implements IStyleManager {
  private templates: ITemplateMenuAttempt | undefined;

  /**
   * @param waitUtil Manager for DOM operations
   * @param timeFrameManager Timeframe operations manager
   * @param observeUtil Observer for the drawing toolbar and template menu
   */
  constructor(
    private readonly waitUtil: WaitUtil,
    private readonly timeFrameManager: ITimeFrameManager,
    private readonly observeUtil: IObserveUtil
  ) {}

  /** @inheritdoc */
  selectToolbar(index: number): void {
    // Validate index range
    if (index < 0 || index > 10) {
      throw new Error(`Invalid toolbar index: ${index}`);
    }

    const toolbar = $(`${Constants.DOM.TOOLBARS.MAIN}:nth(${index})`);
    if (toolbar.length === 0) {
      throw new Error(`Toolbar with index ${index} not found`);
    }

    toolbar.trigger('click');
  }

  /** @inheritdoc */
  applyZoneStyle(zoneType: string): void {
    const currentTimeFrame = this.timeFrameManager.getCurrentConfig();

    // Get style ID (e.g. 'I', 'H', 'VH') from timeframe config
    const styleId = currentTimeFrame.style;

    // Combine style with zone (e.g. 'IDZ', 'HDZ', 'VHDZ')
    const styleName = styleId + zoneType;

    return this.applyStyle(styleName);
  }

  /** @inheritdoc */
  applyStyle(styleName: string): void {
    // A newer hotkey supersedes the earlier attempt, so a menu it left open is closed rather than reused.
    this.templates?.cancel();
    this.templates = new TemplateMenuAttempt(styleName, this.observeUtil);
    this.templates.start();
  }

  /** @inheritdoc */
  clearAll(): void {
    this.waitUtil.waitJClick(Constants.DOM.SIDEBAR.DELETE_ARROW, () => {
      this.waitUtil.waitJClick(Constants.DOM.SIDEBAR.DELETE_DRAWING);
    });
  }
}

/**
 * Interface for one Templates attempt
 */
interface ITemplateMenuAttempt {
  /**
   * Opens the menu and applies the template once its row is on screen
   */
  start(): void;

  /**
   * Releases the attempt, closing the menu it opened
   */
  cancel(): void;
}

/**
 * Applies one template from the drawing toolbar's Templates menu.
 *
 * TradingView switches the floating toolbar to the selected drawing a moment after the selection changes, so the
 * first menu can still list the previous drawing's templates and never re-renders. A populated menu without the
 * template is therefore closed and reopened once when the toolbar changes. A menu that was already open when the
 * attempt started belongs to the user and is never closed.
 */
class TemplateMenuAttempt implements ITemplateMenuAttempt {
  private readonly startedAt = performance.now();
  private readonly observers: MutationObserver[] = [];
  private readonly ownsMenu = document.querySelector(Constants.DOM.TOOLBARS.STYLE_MENU) === null;
  private opens = 0;
  private retrying = false;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private released = false;

  /**
   * @param styleName Template name to apply
   * @param observeUtil Observer for the drawing toolbar and template menu
   */
  constructor(
    private readonly styleName: string,
    private readonly observeUtil: IObserveUtil
  ) {}

  /** @inheritdoc */
  start(): void {
    const options: MutationObserverInit = { childList: true, subtree: true };
    const toolbar = document.querySelector(Constants.DOM.TOOLBARS.STYLE_TOOLBAR);
    const portal = document.querySelector(Constants.DOM.TOOLBARS.STYLE_PORTAL);
    if (toolbar) {
      this.observers.push(this.observeUtil.nodeObserver(toolbar, () => this.onToolbarChange(), options));
    }
    if (portal) {
      this.observers.push(this.observeUtil.nodeObserver(portal, () => this.evaluate(), options));
    }
    if (this.ownsMenu) {
      // Our own menu can only be read once it has rendered, so the portal observer inspects it.
      this.open();
    } else {
      this.evaluate();
    }
    if (!this.released) {
      this.expiry = setTimeout(() => this.expire(), TEMPLATE_EXPIRY_MS);
    }
  }

  /** @inheritdoc */
  cancel(): void {
    if (this.released) {
      return;
    }
    this.released = true;
    clearTimeout(this.expiry);
    this.observers.forEach((observer) => observer.disconnect());
    this.dismiss();
  }

  /**
   * Applies the template when its row is on screen.
   * A menu that is open but lacks the row belongs to the previous drawing, because the toolbar switches to the
   * selected drawing a moment after the selection does; it is closed so the toolbar switch can reopen it.
   */
  private evaluate(): void {
    const menu = document.querySelector<HTMLElement>(Constants.DOM.TOOLBARS.STYLE_MENU);
    if (!menu) {
      return;
    }

    const labels = Array.from(menu.querySelectorAll<HTMLElement>(Constants.DOM.TOOLBARS.STYLE_ITEM));
    if (labels.length === 0) {
      return;
    }
    const row = labels
      .find((label) => label.textContent?.trim() === this.styleName)
      ?.closest<HTMLElement>(Constants.DOM.TOOLBARS.STYLE_ROW);
    if (row) {
      row.click();
      this.finish(`applied in ${Math.round(performance.now() - this.startedAt)} ms`);
      return;
    }

    if (this.ownsMenu && !this.retrying) {
      this.retrying = true;
      this.dismiss();
    }
  }

  /**
   * Opens the menu when the toolbar only just appeared, and reopens it after the switch to the selected drawing.
   * Nothing is inspected here: the menu is only readable from the portal observer.
   */
  private onToolbarChange(): void {
    if (this.opens === 0) {
      this.open();
      return;
    }
    if (!this.retrying) {
      return;
    }
    this.retrying = false;
    this.open();
  }

  /**
   * Opens the Templates menu from its button, at most twice per attempt.
   * The keyboard path is used because a plain click is ignored while the floating toolbar is animating in.
   */
  private open(): void {
    const opener = document.querySelector<HTMLElement>(Constants.DOM.TOOLBARS.STYLE);
    if (!opener || this.opens >= TEMPLATE_MENU_OPENS) {
      return;
    }
    this.opens += 1;
    // ArrowDown is a no-op when the menu is already open, so resending it cannot toggle the menu shut.
    opener.dispatchEvent(templateKey('ArrowDown', 40));
  }

  /** Closes the menu Barkat opened, while it is still on screen. */
  private dismiss(): void {
    const opener = document.querySelector<HTMLElement>(Constants.DOM.TOOLBARS.STYLE);
    if (this.ownsMenu && opener && document.querySelector(Constants.DOM.TOOLBARS.STYLE_MENU)) {
      opener.dispatchEvent(templateKey('Escape', 27));
    }
  }

  /** Reports the template as missing, with the stage the attempt stopped at. */
  private expire(): void {
    const menu = document.querySelector<HTMLElement>(Constants.DOM.TOOLBARS.STYLE_MENU);
    const rows = menu?.querySelectorAll(Constants.DOM.TOOLBARS.STYLE_ITEM).length ?? 0;
    let stage = 'no drawing toolbar';
    if (this.retrying || rows > 0) {
      stage = 'menu has no matching row';
    } else if (menu) {
      stage = 'menu without template rows';
    } else if (document.querySelector(Constants.DOM.TOOLBARS.STYLE)) {
      stage = 'toolbar without menu';
    }
    console.warn(`${TEMPLATE_TRACE} Template not found: ${this.styleName} (${stage})`);
    this.finish(`missing after ${Math.round(performance.now() - this.startedAt)} ms`);
  }

  /**
   * Releases the attempt and traces its outcome.
   * @param outcome Short trace suffix
   */
  private finish(outcome: string): void {
    this.cancel();
    console.debug(`${TEMPLATE_TRACE} ${this.styleName} ${outcome}`);
  }
}

/**
 * Builds one keyboard event for the Templates button.
 * `keyCode`/`which` are set because TradingView's handler reads the legacy fields.
 * @param key DOM key value
 * @param keyCode Legacy key code
 */
const templateKey = (key: string, keyCode: number): KeyboardEvent =>
  new KeyboardEvent('keydown', { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true });
