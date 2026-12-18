/**
 * Application-wide constants organized by domain and functionality
 */

/** Kohan backend port configuration */
const KOHAN_PORTS = {
  DEV: 9091,
  PROD: 9010,
} as const;
export const Constants = Object.freeze({
  // Audit Configuration
  AUDIT: {
    CLASSES: {
      SECTION: 'aman-audit-section', // Main audit section container
      STATUS_PASS: 'audit-status-pass', // When no issues found
      STATUS_WARN: 'audit-status-warn', // When issues found
      SECTION_HEADER: 'audit-section-header', // Section header
      SECTION_BODY: 'audit-section-body', // Section body with results
      SECTION_REFRESH: 'audit-section-refresh', // Refresh button in section
      HEADER_ICON: 'header-icon', // Expand/collapse icon
      HEADER_TEXT: 'header-text', // Header text with timestamp
    },
    PLUGINS: Object.freeze({
      /** Alert Coverage audit plugin - delegates to Kohan backend alert-coverage plugin */
      ALERT_COVERAGE: 'alert-coverage',

      /** GTT unwatched audit plugin & section - identifies and displays unwatched GTT orders */
      GTT_UNWATCHED: 'gtt-unwatched',

      /** Trade risk multiple audit plugin - identifies trades with non-standard risk multiples */
      TRADE_RISK: 'trade-risk',

      /** Stale review audit plugin - identifies tickers not opened within configurable review window */
      STALE_REVIEW: 'stale-review',
    }),
    /** Default page size for backend audit result pagination (10). */
    DEFAULT_SECTION_LIMIT: 10,
  },

  // UI element colors and styles
  UI: {
    POSITIONS: {
      MAIN_LEFT: '64%',
      MAIN_TOP: '6%',
      WRAPPER_WIDTH: '255px',
    },

    COLORS: {
      DEFAULT: 'white',
      HEADER_DEFAULT: 'brown', // Brown fallback for uncategorized ticker in watchlist (header/screener)
      SCREENER_RECENT: 'red', // Recent ticker highlight in screener
      // Severity colors for audit results
      SEVERITY: {
        LOW: 'darkgray', // Low severity - informational
        MEDIUM: 'darkorange', // Medium severity - needs attention
        HIGH: 'darkred', // High severity - critical issues
      } as const,
    },

    // Watchlist ticker tag badge classes/attributes (CSS contract in _ticker_tag.less)
    TAGS: {
      CONTAINER_CLASS: 'aman-ticker-tag',
      BADGE_CLASS: 'aman-ticker-tag__badge',
      TREND_BADGE_CLASS: 'aman-ticker-tag__trend',
      ATTRIBUTE: 'data-ticker-tag',
      TREND_STATE_ATTRIBUTE: 'data-trend-state',
    },

    // UI Component IDs
    IDS: {
      AREAS: {
        MAIN: 'aman-area', // Old Name: areaId

        TOP: 'aman-top', // Old Name: topId
        MID: 'aman-mid', // Old Name: midId
        AUDIT: 'aman-audit', // Old Name: auditId
        ORDERS: 'aman-orders', // Old Name: ordersId
        JOURNAL: 'aman-journal', // Old Name: journalId
      },

      INPUTS: {
        COMMAND: 'aman-input', // Old Name: inputId
      },
      BUTTONS: {
        SEQUENCE: 'aman-seq', // Old Name: seqId
        REFRESH: 'aman-refresh', // Old Name: refreshBtnId
        ALERT_CREATE: 'aman-alert-create', // Old Name: altCreateBtnId
        JOURNAL: 'aman-journal-btn', // Old Name: journalBtnId
        JOURNAL_REJECTED: 'aman-journal-rejected',
        JOURNAL_RESULT: 'aman-journal-result',
        JOURNAL_SET: 'aman-journal-set',
        HOOK: 'aman-hook', // Add this line
        AUDIT_GLOBAL_REFRESH: 'aman-audit-global-refresh', // Global refresh button for all audits
        AUDIT_STOP_TRACKING: 'aman-audit-stop-tracking', // Stop tracking button in audit toolbar
        AUDIT_MAP_ALERT: 'aman-audit-map-alert', // Map alert button in audit toolbar
      },
      CHECKBOXES: {
        SWIFT: 'aman-swift', // Old Name: swiftId
      },
      SEER: {
        PANEL: 'seerr-sidekick-panel',
        XSTREAM_BUTTON: 'seerr-sidekick-xstream',
        BINGE_BUTTON: 'seerr-sidekick-binge',
        YOUTUBE_BUTTON: 'seerr-sidekick-youtube',
        DELETE_BUTTON: 'seerr-sidekick-delete',
      },
    },
  },

  // DOM Selectors for TradingView components
  DOM: {
    BASIC: {
      NAME: 'div[class*=mainTitle][class*=withAction]', // For main title element (company name only, excludes EMA/Aman labels)
      TICKER: '#header-toolbar-symbol-search span[class^="value"]', // For ticker display (changed from > div to span[class^="value"])
      EXCHANGE: 'div[class*=exchangeTitle]', // For exchange name
    },
    HEADER: {
      MAIN: '#header-toolbar-symbol-search', // Old name: headerSelector
      SAVE: '#header-toolbar-save-load', // Old name: saveSelector
      SYMBOL_FLAG: 'div[class*=flagWrapper]', // Old name: symbolFlagSelector
      TIMEFRAME: '#header-toolbar-intervals > div[class*=group] > button', // Old name: timeframeSelector
    },
    POPUPS: {
      SEARCH: 'input[class^=search]', // Old name: searchPopupSelector
      CLOSE_TEXTBOX: 'button:contains("Ok")', // Old name: closeTextboxSelector
    },
    ORDER_PANEL: {
      CLOSE: 'button[data-name="close"]', // Old name: orderPanelCloseSelector
      INPUTS: {
        ENTRY_PRICE: 'input[data-property-id*="EntryPrice"]',
        PROFIT_PRICE: 'input[data-property-id*="ProfitLevelPrice"]',
        STOP_PRICE: 'input[data-property-id*="StopLevelPrice"]',
      },
    },
    FLAGS: {
      SYMBOL: 'div[class^=uiMarker]', // Old Name: symbolFlagSelector
      MARKING: 'div[class^=uiMarker] > svg > path:nth(0)', // Old Name: flagMarkingSelector
    },
    TOOLBARS: {
      MAIN: 'span.tv-favorited-drawings-toolbar__widget', // Old Name: toolbarSelector
      STYLE: 'div[data-name="drawing-toolbar"] button[data-name="templates"]', // Old Name: styleSelector
      STYLE_MENU: '[data-qa-id="templates-menu"]', // Old Name: styleMenuSelector
      STYLE_ROW: '[data-role="menuitem"]', // Old Name: styleRowSelector
      STYLE_ITEM: '[data-qa-id="templates-menu"] [data-role="menuitem"] [data-label="true"]', // Old Name: styleItemSelector
      STYLE_TOOLBAR: 'div[data-name="drawing-toolbar"]', // Old Name: styleToolbarSelector
      STYLE_PORTAL: '#overlap-manager-root', // Old Name: stylePortalSelector
      TEXT: 4, // Toolbar index for text input
    },
    ALERT_FEED: {
      WRAPPER: 'div.alertWrapper',
      FLOATING_WRAPPER: 'div.floatingAlertWrapper',
      ALERT_DATA: 'div.alertNotifData > a',
      ALERT_TITLE: '.alertDataTitle',
    },
    SIDEBAR: {
      DELETE_ARROW: 'div [data-name="removeAllDrawingTools"] button[class^=arrow]', // Old Name: deleteArrowSelector
      DELETE_DRAWING: 'div [data-name="remove-drawing-tools"]', // Old Name: deleteDrawingSelector
    },
  },

  // Trading and analysis related configuration
  TRADING: {
    ORDER: {
      RISK_LIMIT: 6400, // Old name: orderRiskLimit
      RISK_TOLERANCE: 0.01, // ±1% rounding tolerance for risk multiple validation
    },
    PROMPT: {
      REASONS: [
        'dep',
        'ooa',
        'tiz',
        'oe',
        'tto',
        'nca',
        'tested',
        'zn',
        'rsi',
        'resp',
        'max',
        'base',
        'er',
        'nzn',
        'nsprt',
        'MISS', // Missed It.
        'SWITCH', // Switched Timeframe for Trade.
        'REC', // Recording Done
        'WOW', // Waiting WoW
      ], // Old name: reasons
      OVERRIDES: ['egf', 'int', 'lc', 'loc', 'doji', 'big', 'pn', 'tc', 'cfl', 'acm', 'adv'], // Old name: overrides
      OVERRIDE_GROUP_ID: 'reason-override',
      TOP_TIMEFRAME_GROUP_ID: 'journal-sequence',
      TOP_TIMEFRAME_CHOICES: ['YR', 'SMN', 'TMN'],
      TRADE_INFO: `Trends
HTF - Up
MTF - Up
TTF - Up

Plan: Longs @ TTF DZ

Obstacles:
-

Support:
-`,
    },
    ZONES: {
      // Old name: ZoneType - Moved from EXCHANGE as suggested
      DEMAND: 'DZ',
      SUPPLY: 'SZ',
    },
  },

  // Storage keys for persistent data
  STORAGE: {
    SILOS: {
      WATCHLIST: 'watchlistSilo', // Current TradingView watchlist ticker snapshot
    },
    EVENTS: {
      ALERT_FEED_UPDATE: 'alertFeedEvent', // Old Name: tvWatchChangeEvent
      ALERT_CLICKED: 'alertClickedEvent', // Old Name: alertClickedEvent
      JOURNAL_OPEN: 'journalOpenEvent',
      JOURNAL_OPENED: 'journalOpenedEvent',
      TICKER_CHANGED: 'tickerChangedEvent',
      GTT_REFERSH: 'gttRefereshEvent', // Old Name: gttOrderEvent
      GTT_CREATE: 'gttCreateEvent', // Old Name: gttRequest
      GTT_DELETE: 'gttDeleteEvent',
    },
  },

  // SyncUtil debounce coordination IDs (not GM storage events)
  DOM_EVENTS: {
    WATCHLIST_CHANGE: 'watchListChangeEvent',
    TICKER_CHANGE: 'tickerChange',
  },

  MISC: {
    RESET_FEED: 'Reset',
  },

  // External service endpoints
  KOHAN: {
    PORTS: KOHAN_PORTS,
    BASE_URL: `http://localhost:${KOHAN_PORTS.PROD}/v1/api`,
    PAGE_LIMIT: 100,
    /** Backend-enforced price-alert page size (10). */
    PRICE_ALERT_PAGE_LIMIT: 10,
  },

  /** Barkat analysis + warm-up API (contract owned by the Barkat backend) */
  // FIXME: Extract Barkat configs (BASE_URL, webpack match/connect/grant) into a YAML file.
  BARKAT: {
    BASE_URL: 'http://barkat.app.lan/v1/api',
  },

  /** Seerr media server API consumed by the Seer userscript; provider search data lives in models/search.ts */
  SEER: {
    BASE_URL: 'http://seerr.media.lan/api/v1',
  },

  /** Cache configuration for manager lookups */
  CACHE: {
    CATEGORY: {
      /** Maximum number of entries in the category LRU cache (1000). */
      MAX: 1000,
      /** Time-to-live for cached category entries in ms (5 minutes). */
      TTL_MS: 5 * 60 * 1000,
    },
  },

  // Recent ticker configuration
  RECENT_CUTOFF_MS: 7 * 24 * 60 * 60 * 1000, // 7 days — default "recent" window,

  // Exchange and market related constants
  EXCHANGE: {
    TYPES: {
      NSE: 'NSE', // Old Name: NSE_EXCHANGE
    },
  },
  FLAGS: {
    /** Substrings that identify a composite ticker as gold-index related */
    GOLD_INDEX_TOKENS: ['XAUUSD', 'GOLDSILVER'],
    /** Ticker types that classify as "Index / Markets" (INDEX flag category) */
    INDEX_TICKER_TYPES: ['INDEX', 'COMMODITY', 'FX', 'BOND'],
  },
});

/**
 * Type for audit plugin IDs - ensures only valid IDs can be used
 */
export type AuditId = (typeof Constants.AUDIT.PLUGINS)[keyof typeof Constants.AUDIT.PLUGINS];
