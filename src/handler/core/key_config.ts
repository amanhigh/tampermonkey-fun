import { Constants } from '../../models/shared/constant';
import { ITimeFrameManager } from '../../manager/barkat/market/timeframe';
import { IStyleManager } from '../../manager/presentation/style';
import { IWatchListHandler } from '../barkat/market/watchlist';
import { IFlagHandler } from '../barkat/market/flag';
import { IJournalHandler } from '../barkat/workflow/journal';
import { IKiteHandler } from '../integrations/kite';
import { FlagCategoryId } from '../../models/barkat/market/flag';
import { WatchCategoryId } from '../../models/barkat/market/watch';
import { IAlertHandler } from '../barkat/alert/alert';

/**
 * Type definitions for key bindings and actions
 */
type KeyBinding = {
  description: string;
  action: () => void;
};

type KeyMap = Map<string, KeyBinding>;

/**
 * Manages hotkey configuration and actions
 */
/**
 * Interface for managing hotkey configurations and actions
 */
export interface IKeyConfig {
  /**
   * Execute toolbar key action if defined
   * @param key Key pressed
   * @returns True if action was executed
   */
  executeToolbarAction(key: string): boolean;

  /**
   * Execute timeframe key action if defined
   * @param key Key pressed
   * @returns True if action was executed
   */
  executeTimeframeAction(key: string): boolean;

  /**
   * Execute order key action if defined
   * @param key Key pressed
   * @returns True if action was executed
   */
  executeOrderAction(key: string): boolean;

  /**
   * Execute flag key action if defined
   * @param key Key pressed
   * @returns True if action was executed
   */
  executeFlagAction(key: string): boolean;

  /**
   * Execute utility key action if defined
   * @param key Key pressed
   * @returns True if action was executed
   */
  executeUtilityAction(key: string): boolean;

  /**
   * Execute a direct physical-code action and suppress matched events.
   * @param event Keyboard event whose physical code identifies the action
   * @returns True when a direct action was executed
   */
  executeDirectAction(event: KeyboardEvent): boolean;

  /**
   * Get description for given key if bound
   * @param key Key to get description for
   * @returns Description string if found
   */
  getDescription(key: string): string | undefined;
}

export class KeyConfig implements IKeyConfig {
  private readonly toolbarKeys: KeyMap;
  private readonly timeframeKeys: KeyMap;
  private readonly orderKeys: KeyMap;
  private readonly flagKeys: KeyMap;
  private readonly utilityKeys: KeyMap;
  private readonly directKeys: KeyMap;

  /**
   * @param timeFrameManager Timeframe operations manager
   * @param watchlistHandler Watchlist handler
   * @param flagHandler Flag handler
   * @param styleManager Style operations manager
   * @param journalHandler Journal handler
   * @param kiteHandler Kite handler
   * @param alertHandler Alert handler for direct physical-code actions
   */
  // eslint-disable-next-line max-lines-per-function, max-params -- key-registry constructor wires all injected handlers in one place
  constructor(
    private readonly timeFrameManager: ITimeFrameManager,
    private readonly watchlistHandler: IWatchListHandler,
    private readonly flagHandler: IFlagHandler,
    private readonly styleManager: IStyleManager,
    private readonly journalHandler: IJournalHandler,
    private readonly kiteHandler: IKiteHandler,
    private readonly alertHandler: Pick<IAlertHandler, 'createAlertAtCursor' | 'deleteAlertAtCursor'>
  ) {
    this.toolbarKeys = new Map([
      [
        ',',
        {
          description: 'TrendLine',
          action: () => this.styleManager.selectToolbar(1),
        },
      ],
      [
        'e',
        {
          description: 'FibZone',
          action: () => this.styleManager.selectToolbar(2),
        },
      ],
      [
        '.',
        {
          description: 'Rectangle',
          action: () => this.styleManager.selectToolbar(3),
        },
      ],
      [
        'k',
        {
          description: 'Text with Reason',
          action: () => {
            void this.journalHandler.handleJournalReasonPrompt();
          },
        },
      ],
      [
        'j',
        {
          description: 'Demand Zone',
          action: () => this.styleManager.applyZoneStyle(Constants.TRADING.ZONES.DEMAND),
        },
      ],
      [
        'u',
        {
          description: 'Supply Zone',
          action: () => this.styleManager.applyZoneStyle(Constants.TRADING.ZONES.SUPPLY),
        },
      ],
      [
        'p',
        {
          description: 'Clear All',
          action: () => this.styleManager.clearAll(),
        },
      ],
      [
        't',
        {
          description: 'Trade',
          action: () => void this.kiteHandler.handleGttOrderButton(),
        },
      ],
    ]);

    this.timeframeKeys = new Map([
      [
        '1',
        {
          description: 'VHTF (Very High Timeframe)',
          action: () => void this.timeFrameManager.apply(0),
        },
      ],
      [
        '2',
        {
          description: 'HTF (High Timeframe)',
          action: () => void this.timeFrameManager.apply(1),
        },
      ],
      [
        '3',
        {
          description: 'ITF (Intermediate Timeframe)',
          action: () => void this.timeFrameManager.apply(2),
        },
      ],
      [
        '4',
        {
          description: 'TTF (Trading Timeframe)',
          action: () => void this.timeFrameManager.apply(3),
        },
      ],
    ]);

    this.orderKeys = new Map([
      [
        'F2',
        {
          description: 'Toggle Ready',
          action: () => this.watchlistHandler.toggleReadyCurrentTicker(),
        },
      ],
    ]);

    this.flagKeys = new Map([
      [
        'F6',
        {
          description: 'Orange Consolidation Flag - SIDEWAYS',
          action: () => this.flagHandler.recordSelectedTicker(FlagCategoryId.SIDEWAYS),
        },
      ],
      [
        'F7',
        {
          description: 'Red Shorts Flag - DOWNTREND',
          action: () => this.flagHandler.recordSelectedTicker(FlagCategoryId.DOWNTREND),
        },
      ],
      [
        'F8',
        {
          description: 'Green Longs Flag - UPTREND',
          action: () => this.flagHandler.recordSelectedTicker(FlagCategoryId.UPTREND),
        },
      ],
      [
        'F9',
        {
          description: 'INDEX',
          action: () => this.watchlistHandler.markCategorySelectedTickers(WatchCategoryId.INDEX),
        },
      ],
      [
        'F10',
        {
          description: 'COMPOSITE',
          action: () => this.watchlistHandler.markCategorySelectedTickers(WatchCategoryId.COMPOSITE),
        },
      ],
      [
        'F11',
        {
          description: 'BLACKLISTED',
          action: () => this.watchlistHandler.markCategorySelectedTickers(WatchCategoryId.BLACKLISTED),
        },
      ],
      [
        'F12',
        {
          description: 'Blue Crypto Flag - CRYPTO',
          action: () => this.flagHandler.recordSelectedTicker(FlagCategoryId.CRYPTO),
        },
      ],
    ]);

    this.utilityKeys = new Map([
      [
        "'",
        {
          description: 'Undo',
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- no standard replacement for undo; execCommand is the only way to trigger native undo
          action: () => document.execCommand('undo', false),
        },
      ],
    ]);

    this.directKeys = new Map([
      ['KeyS', { description: 'Create Alert', action: () => void this.alertHandler.createAlertAtCursor() }],
      ['KeyX', { description: 'Delete Alert', action: () => void this.alertHandler.deleteAlertAtCursor() }],
    ]);
  }

  /**
   * Execute toolbar key action if defined
   */
  executeToolbarAction(key: string): boolean {
    return this._executeAction(this.toolbarKeys, key);
  }

  /**
   * Execute timeframe key action if defined
   */
  executeTimeframeAction(key: string): boolean {
    return this._executeAction(this.timeframeKeys, key);
  }

  /**
   * Execute order key action if defined
   */
  executeOrderAction(key: string): boolean {
    return this._executeAction(this.orderKeys, key);
  }

  /**
   * Execute flag key action if defined
   */
  executeFlagAction(key: string): boolean {
    return this._executeAction(this.flagKeys, key);
  }

  /**
   * Execute utility key action if defined
   */
  executeUtilityAction(key: string): boolean {
    return this._executeAction(this.utilityKeys, key);
  }

  executeDirectAction(event: KeyboardEvent): boolean {
    const binding = this.directKeys.get(event.code);
    if (!binding) {
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    binding.action();
    return true;
  }

  /**
   * Get description for given key if bound
   */
  getDescription(key: string): string | undefined {
    const binding =
      this.toolbarKeys.get(key) ||
      this.timeframeKeys.get(key) ||
      this.orderKeys.get(key) ||
      this.flagKeys.get(key) ||
      this.utilityKeys.get(key) ||
      this.directKeys.get(key);
    return binding?.description;
  }

  /**
   * Execute action from map if found
   * @private
   */
  private _executeAction(map: KeyMap, key: string): boolean {
    const binding = map.get(key);
    if (binding) {
      binding.action();
      return true;
    }
    return false;
  }
}
