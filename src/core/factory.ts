/* eslint-disable max-lines -- single DI registry for all layers; splitting it would fragment wiring */
import { InvestingClient, IInvestingClient } from '../client/integrations/investing';
import { ImdbHandler, IImdbHandler } from '../handler/integrations/imdb';
import { ISeerHandler, SeerHandler } from '../handler/integrations/seer';
import { ISearchHandler, SearchHandler } from '../handler/integrations/search';
import { KiteClient, IKiteClient } from '../client/integrations/kite';
import { JournalClient, IJournalClient } from '../client/kohan/journal';
import { OsClient, IOsClient } from '../client/kohan/os';
import { TickerClient, ITickerClient } from '../client/kohan/ticker';
import { AlertTickerClient, IAlertTickerClient } from '../client/kohan/alert_ticker';
import { IPriceAlertClient, PriceAlertClient } from '../client/kohan/price_alert';
import { IAuditClient, AuditClient } from '../client/kohan/audit';
import { InstrumentClient, IInstrumentClient } from '../client/integrations/instrument';
import { IBarkatClient, BarkatClient } from '../client/barkat';
import { ISeerClient, SeerClient } from '../client/integrations/seer';
import { IBarkatManager, BarkatManager } from '../manager/barkat/market/barkat';
import { UIUtil, IUIUtil } from '../util/ui';
import { ObserveUtil, IObserveUtil } from '../util/observer';
import { SyncUtil, ISyncUtil } from '../util/sync';
import { KeyUtil, IKeyUtil } from '../util/key';
import { SmartPrompt, ISmartPrompt } from '../util/smart';
import { WaitUtil, IWaitUtil } from '../util/wait';
import { ImdbApp } from './imdb';
import { Barkat } from './barkat';
import { SeerApp } from './seer';

// Repository Imports

// Manager Layer Imports
import { ITimeFrameManager, TimeFrameManager } from '../manager/barkat/market/timeframe';
import { IJournalManager, JournalManager } from '../manager/barkat/workflow/journal';
import { IAlertManager, AlertManager } from '../manager/barkat/alert/alert';
import { ITradingViewWatchlistManager, TradingViewWatchlistManager } from '../manager/presentation/watchlist';
import { IFilterManager, FilterManager } from '../manager/presentation/filter';

import { IPaintManager, PaintManager } from '../manager/presentation/paint';
import { IDomManager, DomManager } from '../manager/presentation/dom';
import { ITickerManager, TickerManager } from '../manager/barkat/market/ticker';
import { ILifecycleManager, LifecycleManager } from '../manager/barkat/workflow/lifecycle';
import { ITradingViewManager, TradingViewManager } from '../manager/presentation/tv';
import { IAlertTickerManager, AlertTickerManager } from '../manager/barkat/alert/alert_ticker';
import { IInvestingManager, InvestingManager } from '../manager/integrations/investing';

// Handler Imports
import { IAlertHandler, AlertHandler } from '../handler/barkat/alert/alert';
import { IAlertSummaryBar, AlertSummaryBar } from '../handler/presentation/bar/alert_summary';
import { AuditHandler, IAuditHandler } from '../handler/barkat/audit/audit';
import { JournalHandler, IJournalHandler } from '../handler/barkat/workflow/journal';
import { JournalSyncHandler, IJournalSyncHandler } from '../handler/barkat/workflow/journal_sync';
import { HotkeyHandler, IHotkeyHandler } from '../handler/core/hotkey';
import { KeyConfig } from '../handler/core/key_config';
import { IModifierKeyConfig, ModifierKeyConfig } from '../handler/core/modifier_config';

import { IDashboardSyncHandler, DashboardSyncHandler } from '../handler/core/dashboard_sync';
import { IAlertBar, AlertBar } from '../handler/presentation/bar/alert';
import { ITimeFrameHandler, TimeFrameBar } from '../handler/presentation/bar/timeframe';
import { IKiteHandler, KiteHandler } from '../handler/integrations/kite';
import { IKiteManager, KiteManager } from '../manager/integrations/kite';
import { IStyleManager, StyleManager } from '../manager/presentation/style';
import { ICategoryManager, CategoryManager } from '../manager/barkat/market/category';
import { IRecentManager, RecentManager } from '../manager/barkat/market/recent';
import { IDashboardSyncManager, DashboardSyncManager } from '../manager/core/dashboard_sync';
import { IDisplayManager, DisplayManager } from '../manager/presentation/display';
import { IWatchListHandler, WatchListHandler } from '../handler/barkat/market/watchlist';
import { IWatchlistBar, WatchlistBar } from '../handler/presentation/bar/watchlist';
import { IOnLoadHandler, OnLoadHandler } from '../handler/core/onload';
import { IFlagHandler, FlagHandler } from '../handler/barkat/market/flag';
import { IKiteRepo, KiteRepo } from '../repo/kite';
import { IAlertTickerHandler, AlertTickerHandler } from '../handler/barkat/alert/alert_ticker';
import { ITickerHandler, TickerHandler } from '../handler/barkat/market/ticker';
import { ITickerChangeHandler, TickerChangeHandler } from '../handler/barkat/market/ticker_change';

import { ICommandInputHandler, CommandInputHandler } from '../handler/core/command';
import { AlertFeedHandler, IAlertFeedHandler } from '../handler/barkat/alert/alertfeed';
import { IGlobalErrorHandler, GlobalErrorHandler } from '../handler/core/error';
import { IAlertFeedManager, AlertFeedManager } from '../manager/barkat/alert/alertfeed';
import { ISeerManager, SeerManager } from '../manager/integrations/seer';
import { ISearchManager, SearchManager } from '../manager/integrations/search';
import { IPublisher, ISubscriber, IEventBus, EventBus, IDomainEventConsumer } from '../manager/core/event_bus';
import { TimerManager } from '../manager/core/timer';
import { IImdbManager, ImdbManager } from '../manager/integrations/imdb';
import { IPanelHandler, PanelHandler } from '../handler/presentation/panel';
import { IPicassoHandler, PicassoHandler } from '../handler/integrations/picasso';
import { PicassoApp } from './picasso';
import { AuditSectionRegistry } from '../util/audit_registry';
import { AlertsPlugin } from '../manager/barkat/audit/alerts_plugin';
import { GttPlugin } from '../manager/barkat/audit/gtt_plugin';

import { TradeRiskPlugin } from '../manager/barkat/audit/trade_risk_plugin';
import { AlertsAuditSection } from '../handler/barkat/audit/alerts_section';
import { GttAuditSection } from '../handler/barkat/audit/gtt_section';

import { TradeRiskSection } from '../handler/barkat/audit/trade_risk_section';
import { StaleReviewPlugin } from '../manager/barkat/audit/stale_review_plugin';
import { StaleReviewSection } from '../handler/barkat/audit/stale_review_section';
import { IToolbarHandler, ToolbarHandler } from '../handler/presentation/toolbar';

/**
 * Project Architecture Overview
 * ----------------------------
 * Greasemonkey Script Architecture
 * Note: Due to Greasemonkey script constraints, ES6 modules (import/export) are not supported.
 * All code must be in global scope with proper namespacing through classes and factory pattern.
 */
export class Factory {
  /**
   * Instance cache for singletons
   * @private
   */
  private static instances: Record<string, unknown> = {};

  /**
   * Application Layer
   * Core application functionality
   */
  public static app = {
    barkat: (): Barkat =>
      Factory.getInstance(
        'barkat',
        () =>
          new Barkat(
            Factory.handler.global(),
            Factory.util.ui(),
            Factory.handler.toolbar(),
            Factory.handler.onload(),
            Factory.handler.journal(),
            Factory.handler.journalSync(),
            Factory.handler.command(),
            Factory.handler.kite(),
            Factory.handler.alertFeed(),
            Factory.handler.dashboardSync()
          )
      ),

    imdb: (): ImdbApp =>
      Factory.getInstance(
        'imdbApp',
        () => new ImdbApp(Factory.handler.imdb(), Factory.manager.imdb(), Factory.handler.global())
      ),
    picasso: (): PicassoApp =>
      Factory.getInstance('picassoApp', () => new PicassoApp(Factory.handler.global(), Factory.handler.picasso())),
    seer: (): SeerApp =>
      Factory.getInstance('seerApp', () => new SeerApp(Factory.handler.seer(), Factory.handler.search())),
  };

  /**
   * Client Layer
   * Handles external API interactions
   */
  public static client = {
    investing: (): IInvestingClient => Factory.getInstance('investingClient', () => new InvestingClient()),
    kite: (): IKiteClient => Factory.getInstance('kiteClient', () => new KiteClient()),
    journal: (): IJournalClient => Factory.getInstance('journalClient', () => new JournalClient()),
    os: (): IOsClient => Factory.getInstance('osClient', () => new OsClient()),
    ticker: (): ITickerClient => Factory.getInstance('tickerClient', () => new TickerClient()),
    tickerAlert: (): IAlertTickerClient => Factory.getInstance('tickerAlertClient', () => new AlertTickerClient()),
    priceAlert: (): IPriceAlertClient => Factory.getInstance('priceAlertClient', () => new PriceAlertClient()),
    audit: (): IAuditClient => Factory.getInstance('auditClient', () => new AuditClient()),
    instrument: (): IInstrumentClient => Factory.getInstance('instrumentClient', () => new InstrumentClient()),
    barkat: (): IBarkatClient => Factory.getInstance('barkatClient', () => new BarkatClient()),
    seer: (): ISeerClient => Factory.getInstance('seerClient', () => new SeerClient()),
  };

  /**
   * Utility Layer
   * Handles utility operations and management
   */
  public static util = {
    wait: (): IWaitUtil => Factory.getInstance('waitUtil', () => new WaitUtil()),
    observer: (): IObserveUtil => Factory.getInstance('observeUtil', () => new ObserveUtil()),
    sync: (): ISyncUtil => Factory.getInstance('syncUtil', () => new SyncUtil()),
    key: (): IKeyUtil => Factory.getInstance('keyUtil', () => new KeyUtil(Factory.util.sync())),
    smart: (): ISmartPrompt => Factory.getInstance('smartPrompt', () => new SmartPrompt()),
    ui: (): IUIUtil => Factory.getInstance('uiUtil', () => new UIUtil()),
  };

  /**
   * Repository Layer
   * Handles data persistence for various entities
   */
  public static repo = {
    kite: (): IKiteRepo => Factory.getInstance('kiteRepo', () => new KiteRepo()),
  };

  /**
   * Manager Layer
   * Handles business logic and orchestration
   */
  public static manager = {
    timer: (): IDomainEventConsumer =>
      Factory.getInstance('timerManager', () => new TimerManager(Factory.manager.eventPublisher())),

    timeFrame: (): ITimeFrameManager =>
      Factory.getInstance(
        'timeframeManager',
        () => new TimeFrameManager(Factory.manager.ticker(), Factory.manager.dom(), Factory.manager.eventPublisher())
      ),

    barkat: (): IBarkatManager =>
      Factory.getInstance(
        'barkatManager',
        () => new BarkatManager(Factory.client.barkat(), Factory.manager.ticker(), Factory.manager.dom())
      ),

    alert: (): IAlertManager =>
      Factory.getInstance(
        'alertManager',
        () =>
          new AlertManager(
            Factory.client.priceAlert(),
            Factory.manager.alertTicker(),
            Factory.manager.dom(),
            Factory.client.investing(),
            Factory.manager.tv(),
            Factory.manager.eventPublisher()
          )
      ),

    imdb: (): IImdbManager => Factory.getInstance('imdbManager', () => new ImdbManager()),

    watchlist: (): ITradingViewWatchlistManager =>
      Factory.getInstance(
        'watchlistManager',
        () =>
          new TradingViewWatchlistManager(
            Factory.manager.paint(),
            Factory.manager.category(),
            Factory.manager.dom(),
            Factory.manager.eventPublisher()
          )
      ),

    filter: (): IFilterManager => Factory.getInstance('filterManager', () => new FilterManager()),

    category: (): ICategoryManager =>
      Factory.getInstance(
        'categoryManager',
        () => new CategoryManager(Factory.manager.ticker(), Factory.manager.journal(), Factory.manager.eventPublisher())
      ),

    paint: (): IPaintManager =>
      Factory.getInstance(
        'paintManager',
        () =>
          new PaintManager(
            Factory.manager.dom(),
            Factory.manager.category(),
            Factory.manager.recent(),
            Factory.manager.display(),
            Factory.manager.barkat()
          )
      ),

    dom: (): IDomManager =>
      Factory.getInstance('domManager', () => new DomManager(Factory.util.wait(), Factory.manager.ticker())),

    kite: (): IKiteManager =>
      Factory.getInstance('kiteManager', () => new KiteManager(Factory.client.kite(), Factory.repo.kite())),

    ticker: (): ITickerManager =>
      Factory.getInstance(
        'tickerManager',
        () => new TickerManager(Factory.client.ticker(), Factory.manager.eventPublisher())
      ),

    lifecycle: (): ILifecycleManager =>
      Factory.getInstance(
        'lifecycleManager',
        () =>
          new LifecycleManager(
            Factory.client.ticker(),
            Factory.manager.category(),
            Factory.manager.alertTicker(),
            Factory.manager.eventPublisher(),
            Factory.manager.alert(),
            Factory.client.priceAlert(),
            Factory.client.investing()
          )
      ),

    tv: (): ITradingViewManager =>
      Factory.getInstance('tvManager', () => new TradingViewManager(Factory.util.wait(), Factory.manager.timeFrame())),

    alertTicker: (): IAlertTickerManager =>
      Factory.getInstance(
        'alertTickerManager',
        () => new AlertTickerManager(Factory.client.tickerAlert(), Factory.manager.eventPublisher())
      ),

    investing: (): IInvestingManager =>
      Factory.getInstance('investingManager', () => new InvestingManager(Factory.client.instrument())),

    style: (): IStyleManager =>
      Factory.getInstance(
        'styleManager',
        () => new StyleManager(Factory.util.wait(), Factory.manager.timeFrame(), Factory.util.observer())
      ),

    recent: (): IRecentManager =>
      Factory.getInstance(
        'recentManager',
        () => new RecentManager(Factory.client.ticker(), Factory.manager.eventPublisher())
      ),

    eventBus: (): IEventBus => Factory.getInstance('eventBus', () => new EventBus()),
    eventPublisher: (): IPublisher => Factory.manager.eventBus(),
    eventSubscriber: (): ISubscriber => Factory.manager.eventBus(),

    dashboardSync: (): IDashboardSyncManager =>
      Factory.getInstance('dashboardSyncManager', () => new DashboardSyncManager()),

    journal: (): IJournalManager =>
      Factory.getInstance(
        'journalManager',
        () => new JournalManager(Factory.client.journal(), Factory.client.os(), Factory.manager.timeFrame())
      ),
    display: (): IDisplayManager =>
      Factory.getInstance(
        'displayManager',
        () => new DisplayManager(Factory.manager.category(), Factory.manager.recent(), Factory.manager.ticker())
      ),
    alertFeed: (): IAlertFeedManager =>
      Factory.getInstance(
        'alertFeedManager',
        () => new AlertFeedManager(Factory.manager.display(), Factory.manager.category(), Factory.manager.alertTicker())
      ),
    seer: (): ISeerManager => Factory.getInstance('seerManager', () => new SeerManager(Factory.client.seer())),
    search: (): ISearchManager => Factory.getInstance('searchManager', () => new SearchManager(Factory.client.seer())),
  };

  /**
   * Audit Layer
   * Each plugin is exposed as a separate field
   * Each section is created and registered in the registry
   * Registry is constructed at the end
   *
   * Architecture:
   * - Plugins are created first (business logic)
   * - Sections are created next (receive plugins via injection)
   * - Registry stores sections (primary) and plugins (temporary)
   */
  public static audit = {
    // ===== PLUGIN CREATION =====
    // Return a singleton AlertsPlugin instance (backend adapter via IAuditClient)
    alerts: () => Factory.getInstance('auditPlugin_alerts', () => new AlertsPlugin(Factory.client.audit())),

    // Return a singleton GttPlugin instance
    gttUnwatched: () =>
      Factory.getInstance(
        'auditPlugin_gttUnwatched',
        () => new GttPlugin(Factory.repo.kite(), Factory.manager.category())
      ),

    // OrphanFlagsPlugin and TickerCollisionPlugin retired per PRD audit.md §4.2.2

    // Return a singleton TradeRiskPlugin instance
    tradeRisk: () => Factory.getInstance('auditPlugin_tradeRisk', () => new TradeRiskPlugin(Factory.repo.kite())),

    // Return a singleton StaleReviewPlugin instance (backend adapter via IAuditClient)
    staleReview: () =>
      Factory.getInstance('auditPlugin_staleReview', () => new StaleReviewPlugin(Factory.client.audit())),

    // ===== SECTION CREATION =====
    // Alerts Audit Section - receives plugin via direct injection
    alertsSection: () =>
      Factory.getInstance(
        'alertsSection',
        () => new AlertsAuditSection(Factory.audit.alerts(), Factory.handler.ticker())
      ),

    // GTT Audit Section - receives plugin via direct injection
    // Pilot pattern: Follow this structure for other sections
    gttSection: () =>
      Factory.getInstance(
        'gttSection',
        () =>
          new GttAuditSection(
            Factory.audit.gttUnwatched(), // ✅ Direct plugin injection
            Factory.handler.ticker(),
            Factory.manager.kite(), // ✅ KiteManager for GTT order deletion
            Factory.util.ui()
          )
      ),

    // Trade Risk Audit Section (FR-017)
    tradeRiskSection: () =>
      Factory.getInstance(
        'tradeRiskSection',
        () => new TradeRiskSection(Factory.audit.tradeRisk(), Factory.handler.ticker(), Factory.manager.kite())
      ),

    // Stale Review Audit Section (FR-016)
    staleReviewSection: () =>
      Factory.getInstance(
        'staleReviewSection',
        () => new StaleReviewSection(Factory.audit.staleReview(), Factory.handler.ticker())
      ),

    // ===== REGISTRY =====
    // Build registry by registering all sections
    // GET /v1/api/audits instead of hardcoding each section here.
    registry: () =>
      Factory.getInstance('auditRegistry', () => {
        const reg = new AuditSectionRegistry();

        // Register all sections
        reg.registerSection(Factory.audit.alertsSection());
        reg.registerSection(Factory.audit.gttSection());
        reg.registerSection(Factory.audit.tradeRiskSection());
        reg.registerSection(Factory.audit.staleReviewSection());

        return reg;
      }),
  } as const;

  /**
   * Handler Layer
   * Handles specific operations and user interactions
   */
  public static handler = {
    global: (): IGlobalErrorHandler => Factory.getInstance('globalErrorHandler', () => new GlobalErrorHandler()),
    alert: (): IAlertHandler =>
      Factory.getInstance(
        'alertHandler',
        () =>
          new AlertHandler(
            Factory.manager.alert(),
            Factory.manager.tv(),
            Factory.manager.dom(),
            Factory.manager.ticker(),
            Factory.manager.alertTicker(),
            Factory.handler.ticker(),
            Factory.handler.alertTicker()
          )
      ),
    alertSummaryBar: (): IAlertSummaryBar =>
      Factory.getInstance(
        'alertSummaryBar',
        () =>
          new AlertSummaryBar(
            Factory.manager.alert(),
            Factory.manager.category(),
            Factory.manager.tv(),
            Factory.manager.dom()
          )
      ),
    audit: (): IAuditHandler =>
      Factory.getInstance('auditHandler', () => {
        // Handler receives registry which now contains sections
        // Sections are registered in Factory.audit.registry()
        return new AuditHandler(
          Factory.audit.registry(),
          Factory.util.ui(),
          Factory.handler.alertTicker(),
          Factory.manager.dom()
        );
      }),
    onload: (): IOnLoadHandler =>
      Factory.getInstance(
        'onloadHandler',
        () =>
          new OnLoadHandler(
            Factory.util.wait(),
            Factory.util.observer(),
            Factory.handler.watchlist(),
            Factory.handler.hotkey(),
            Factory.handler.alert(),
            Factory.handler.tickerChange(),
            Factory.manager.paint(),
            Factory.manager.dom(),
            Factory.handler.journalSync(),
            Factory.manager.eventPublisher(),
            [
              Factory.handler.alertFeed(),
              Factory.handler.timeFrameBar(),
              Factory.handler.alertBar(),
              Factory.handler.kite(),
              Factory.handler.alertSummaryBar(),
              Factory.handler.watchlistBar(),
              Factory.handler.audit(),
              Factory.handler.watchlist(),
              Factory.handler.tickerChange(),
              Factory.handler.dashboardSync(),
              Factory.manager.barkat(),
              Factory.manager.timer(),
            ],
            Factory.manager.eventSubscriber(),
            Factory.manager.tv()
          )
      ),
    hotkey: (): IHotkeyHandler =>
      Factory.getInstance(
        'hotkeyHandler',
        () =>
          new HotkeyHandler(
            Factory.util.key(),
            Factory.handler.keyConfig(),
            Factory.handler.modifierKeyConfig(),
            Factory.manager.tv(),
            Factory.handler.command()
          )
      ),
    kite: (): IKiteHandler =>
      Factory.getInstance(
        'kiteHandler',
        () =>
          new KiteHandler(
            Factory.manager.kite(),
            Factory.util.wait(),
            Factory.manager.dom(),
            Factory.manager.tv(),
            Factory.util.ui()
          )
      ),
    ticker: (): ITickerHandler =>
      Factory.getInstance(
        'tickerHandler',
        () =>
          new TickerHandler(
            Factory.manager.dom(),
            Factory.manager.style(),
            Factory.manager.ticker(),
            Factory.manager.lifecycle(),
            Factory.handler.alertTicker()
          )
      ),
    alertTicker: (): IAlertTickerHandler =>
      Factory.getInstance(
        'alertTickerHandler',
        () =>
          new AlertTickerHandler(
            Factory.manager.investing(),
            Factory.manager.alertTicker(),
            Factory.util.smart(),
            Factory.manager.dom()
          )
      ),

    tickerChange: (): ITickerChangeHandler =>
      Factory.getInstance(
        'tickerChangeHandler',
        () => new TickerChangeHandler(Factory.manager.dom(), Factory.manager.recent(), Factory.util.sync())
      ),
    // TickerChangeHandler must be registered as domain consumer for FIRST_LOAD

    dashboardSync: (): IDashboardSyncHandler =>
      Factory.getInstance('dashboardSyncHandler', () => new DashboardSyncHandler(Factory.manager.dashboardSync())),

    keyConfig: (): KeyConfig =>
      Factory.getInstance(
        'keyConfig',
        () =>
          new KeyConfig(
            Factory.manager.timeFrame(),
            Factory.handler.watchlist(),
            Factory.handler.flag(),
            Factory.manager.style(),
            Factory.handler.journal(),
            Factory.handler.kite(),
            Factory.handler.alert()
          )
      ),
    modifierKeyConfig: (): IModifierKeyConfig =>
      Factory.getInstance(
        'modifierKeyConfig',
        () => new ModifierKeyConfig(Factory.manager.dom(), Factory.manager.style(), Factory.handler.alert())
      ),
    watchlist: (): IWatchListHandler =>
      Factory.getInstance(
        'watchlistHandler',
        () =>
          new WatchListHandler(
            Factory.manager.watchlist(),
            Factory.util.sync(),
            Factory.manager.category(),
            Factory.manager.dom()
          )
      ),
    flag: (): IFlagHandler =>
      Factory.getInstance('flagHandler', () => new FlagHandler(Factory.manager.category(), Factory.manager.dom())),
    alertBar: (): IAlertBar =>
      Factory.getInstance(
        'alertBar',
        () =>
          new AlertBar(
            Factory.manager.dom(),
            Factory.manager.alertTicker(),
            Factory.manager.ticker(),
            Factory.util.ui()
          )
      ),
    timeFrameBar: (): ITimeFrameHandler =>
      Factory.getInstance(
        'timeFrameBar',
        () => new TimeFrameBar(Factory.manager.timeFrame(), Factory.manager.barkat(), Factory.manager.dom())
      ),
    watchlistBar: (): IWatchlistBar =>
      Factory.getInstance('watchlistBar', () => new WatchlistBar(Factory.manager.paint(), Factory.manager.filter())),
    journal: (): IJournalHandler =>
      Factory.getInstance(
        'journalHandler',
        () =>
          new JournalHandler(
            Factory.manager.dom() as DomManager,
            Factory.manager.journal(),
            Factory.util.smart(),
            Factory.util.ui(),
            Factory.manager.tv(),
            Factory.manager.style(),
            Factory.manager.category(),
            Factory.manager.timeFrame(),
            Factory.handler.journalSync()
          )
      ),
    journalSync: (): IJournalSyncHandler =>
      Factory.getInstance(
        'journalSyncHandler',
        () => new JournalSyncHandler(Factory.manager.journal(), Factory.manager.dom())
      ),
    imdb: (): IImdbHandler => Factory.getInstance('imdbHandler', () => new ImdbHandler()),

    command: (): ICommandInputHandler =>
      Factory.getInstance(
        'commandHandler',
        () => new CommandInputHandler(Factory.handler.ticker(), Factory.handler.alert())
      ),
    alertFeed: (): IAlertFeedHandler =>
      Factory.getInstance(
        'alertFeedHandler',
        () =>
          new AlertFeedHandler(
            Factory.util.ui(),
            Factory.manager.display(),
            Factory.manager.alert(),
            Factory.manager.alertFeed(),
            Factory.manager.alertTicker(),
            Factory.manager.investing()
          )
      ),
    panel: (): IPanelHandler =>
      Factory.getInstance(
        'panelHandler',
        () => new PanelHandler(Factory.util.smart(), Factory.handler.ticker(), Factory.manager.dom())
      ),
    toolbar: (): IToolbarHandler =>
      Factory.getInstance(
        'toolbarHandler',
        () =>
          new ToolbarHandler(
            Factory.util.ui(),
            Factory.handler.ticker(),
            Factory.handler.alert(),
            Factory.handler.panel(),
            Factory.handler.journal(),
            Factory.manager.dom()
          )
      ),
    picasso: (): IPicassoHandler =>
      Factory.getInstance(
        'picassoHandler',
        () => new PicassoHandler(Factory.util.wait(), Factory.util.key(), Factory.util.smart())
      ),
    seer: (): ISeerHandler =>
      Factory.getInstance('seerHandler', () => new SeerHandler(Factory.manager.seer(), Factory.manager.search())),
    search: (): ISearchHandler =>
      Factory.getInstance('searchHandler', () => new SearchHandler(Factory.manager.search(), Factory.util.observer())),
  };

  /**
   * Creates or retrieves a singleton instance
   * @private
   * @param key - Instance identifier
   * @param creator - Factory function
   * @returns Instance of type T
   */
  private static getInstance<T>(key: string, creator: () => T): T {
    if (!this.instances[key]) {
      try {
        this.instances[key] = creator();
      } catch (error) {
        console.error(`Error creating instance for ${key}:`, error);
        throw error;
      }
    }
    return this.instances[key] as T;
  }
}
