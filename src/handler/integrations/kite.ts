import { IKiteManager } from '../../manager/integrations/kite';
import { IDomManager } from '../../manager/presentation/dom';
import { IWaitUtil } from '../../util/wait';
import { Constants } from '../../models/shared/constant';
import { Order, GttApiResponse } from '../../models/integrations/kite';
import { GttCreateEvent, GttRefreshEvent, GttDeleteEvent } from '../../models/barkat/gtt';
import { Notifier } from '../../util/notify';
import { ITradingViewManager } from '../../manager/presentation/tv';
import { IUIUtil } from '../../util/ui';
import { IDomainEventConsumer, ISubscriber } from '../../manager/core/event_bus';
import { DomainEventType } from '../../models/barkat/domain_event';

/**
 * Configuration for order button display
 */
interface ButtonConfig {
  text: string;
  color: string;
}

/**
 * Interface for managing Kite platform operations and UI interactions
 */
export interface IKiteHandler extends IDomainEventConsumer {
  /**
   * Initializes Kite event handlers and listeners
   */
  setUpListners(): void;

  /**
   * Processes GTT delete events from listener
   * @param event GTT deletion event to process
   */
  handleGttDeleteEvent(event: GttDeleteEvent): void;

  /**
   * Processes GTT order creation requests
   * @param request The GTT request parameters
   */
  handleGttCreateRequest(request: GttCreateEvent): Promise<void>;

  /**
   * Handles GTT order button click events
   */
  handleGttOrderButton(): Promise<void>;

  /**
   * Handles delete order button click events
   * @param $button The button element that was clicked
   */
  handleDeleteOrderButton($button: JQuery): void;

  /**
   * Generates a summary of GTT orders in the Info Area
   * @param gttOrderMap Object containing GTT orders
   */
  setupGttRefreshListener(): void;
}

/**
 * Handles Kite platform events and UI interactions
 * @class KiteHandler
 */
export class KiteHandler implements IKiteHandler {
  /**
   * GTT tab selector
   * @private
   */
  private readonly gttSelector = '.router-link-exact-active';

  /**
   * @param kiteManager - Manager for Kite operations
   * @param symbolManager - Manager for symbol operations
   * @param waitUtil - Utility for waiting operations
   * @param domManager - Manager for ticker operations
   * @param tvManager - Manager for TradingView operations
   * @param uiUtil - Utility for UI operations
   */
  constructor(
    private readonly kiteManager: IKiteManager,
    private readonly waitUtil: IWaitUtil,
    private readonly domManager: IDomManager,
    private readonly tvManager: ITradingViewManager,
    private readonly uiUtil: IUIUtil
  ) {}

  /** @inheritdoc */
  registerEvents(subscriber: ISubscriber): void {
    subscriber.subscribe(DomainEventType.TICKER_CHANGED, async () => {
      await this.refreshGttOrders();
    });
  }

  /** @inheritdoc */
  public setupGttRefreshListener(): void {
    GM_addValueChangeListener(
      Constants.STORAGE.EVENTS.GTT_REFERSH,
      (_keyName: string, _oldValue: unknown, _newValue: unknown) => {
        // Update order summary when GTT refresh event is received
        void this.refreshGttOrders();
      }
    );
  }

  /** @inheritdoc */
  setUpListners(): void {
    this.setupGttTabListener();
    this.setupGttCreateListener();
    this.setupGttDeleteListener();
  }

  /** @inheritdoc */
  async handleGttCreateRequest(request: GttCreateEvent): Promise<void> {
    try {
      await this.kiteManager.createOrder(request);
      Notifier.success(`GTT Order Created: ${request.symb}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      Notifier.warn(`Failed to create GTT order: ${message}`);
    }
  }

  /** @inheritdoc */
  async handleGttOrderButton(): Promise<void> {
    const order = this.readOrderPanel();

    // Build request object in expected format
    const tvTicker = this.domManager.getTicker();
    const kiteSymbol = this.kiteManager.tvToKite(tvTicker);
    const event = new GttCreateEvent(
      kiteSymbol,
      order.qty,
      this.tvManager.getLastTradedPrice(),
      order.sl,
      order.ent,
      order.tp
    );

    if (this.validateOrder(event)) {
      this.displayOrderMessage(event);
      await this.kiteManager.createGttOrderEvent(event);
      this.closeOrderPanel();
    } else {
      alert('Invalid GTT Input');
    }
  }

  /** @inheritdoc */
  handleDeleteOrderButton($button: JQuery): void {
    const orderId = $button.data('order-id') as string;
    const symbol = this.domManager.getTicker();
    void this.kiteManager.createGttDeleteEvent(orderId, symbol);
    Notifier.red(`GTT Delete: ${orderId}`);
  }

  /** @inheritdoc */
  handleGttDeleteEvent(event: GttDeleteEvent): void {
    void this.kiteManager.deleteOrder(event.orderId);
    Notifier.red(`GTT Deleted: ${event.symbol}`);
  }

  /** @inheritdoc */
  async refreshGttOrders(): Promise<void> {
    const currentTicker = this.domManager.getTicker();
    const gttData = await this.kiteManager.getGttRefereshEvent();
    const ordersForTicker = gttData.getOrdersForTicker(currentTicker);

    const $ordersContainer = $(`#${Constants.UI.IDS.AREAS.ORDERS}`);
    $ordersContainer.empty();

    if (ordersForTicker.length === 0) {
      return;
    }

    ordersForTicker.reverse().forEach((order) => {
      const buttonConfig = this.getOrderButtonConfig(order);
      const $button = this.createOrderButton(buttonConfig).data('order-id', order.id);
      $button.appendTo($ordersContainer);
    });
  }

  /**
   * Generates a map of GTT orders based on the response from the GTT API
   * Generates GTT Order Event in GM Cache
   * @private
   * @param gttResponse - The response object from the GTT API
   */
  /**
   * Processes GTT API response and generates refresh event
   * @private
   * @param gttResponse API response containing GTT orders
   */
  private async saveGttMap(gttResponse: GttApiResponse): Promise<void> {
    // Only process if we have valid data
    if (!gttResponse?.data) {
      throw new Error(`Invalid GTT Response: ${JSON.stringify(gttResponse)}`);
    }

    const refreshEvent = new GttRefreshEvent();

    // Process active GTT orders
    gttResponse.data
      .filter((gtt) => gtt.status === 'active' && gtt.orders?.length > 0)
      .forEach((gtt) => {
        const firstOrder = gtt.orders?.at(0);
        if (!firstOrder) {
          return;
        }
        const symbol = this.kiteManager.kiteToTv(firstOrder.tradingsymbol);
        const order = new Order(symbol, firstOrder.quantity, gtt.type, gtt.id, gtt.condition.trigger_values);
        refreshEvent.addOrder(symbol, order);
      });

    // Store and notify based on order count
    const length = refreshEvent.getCount();
    await this.kiteManager.createGttRefreshEvent(refreshEvent);
    Notifier.success(`GTT Map Built. Count: ${length}`);
  }

  /**
   * Sets up GTT order change listener
   * @private
   */
  private setupGttCreateListener(): void {
    GM_addValueChangeListener(
      Constants.STORAGE.EVENTS.GTT_CREATE,
      (_keyName: string, _oldValue: unknown, newValue: unknown) => {
        // Convert string to GttCreateEvent before passing to handler
        const event = GttCreateEvent.fromString(newValue as string);
        void this.handleGttCreateRequest(event);
      }
    );
  }

  private setupGttDeleteListener(): void {
    GM_addValueChangeListener(
      Constants.STORAGE.EVENTS.GTT_DELETE,
      (_keyName: string, _oldValue: unknown, newValue: unknown) => {
        // Convert string to GttDeleteEvent before passing to handler
        const event = GttDeleteEvent.fromString(newValue as string);
        void this.handleGttDeleteEvent(event);
      }
    );
  }

  /**
   * Sets up GTT tab refresh listener
   * Triggers order refresh when GTT tab is activated
   * @private
   */
  private setupGttTabListener(): void {
    this.waitUtil.waitJEE(this.gttSelector, ($element) => {
      $element.on('click', () => void this.reloadGttOrders());
    });
  }

  /**
   * Loads and processes GTT orders after delay
   * Delay allows UI to update after tab change
   */
  private async reloadGttOrders(): Promise<void> {
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
    try {
      const response = await this.kiteManager.loadOrders();
      await this.saveGttMap(response);
    } catch (error) {
      Notifier.warn(`Failed to refresh GTT orders: ${(error as Error).message}`);
    }
  }

  /**
   * Reads order parameters from panel
   * @private
   * @returns Order parameters
   */
  private readOrderPanel(): { qty: number; sl: number; ent: number; tp: number } {
    const ent = parseFloat($(Constants.DOM.ORDER_PANEL.INPUTS.ENTRY_PRICE).val() as string);
    const tp = parseFloat($(Constants.DOM.ORDER_PANEL.INPUTS.PROFIT_PRICE).val() as string);
    const sl = parseFloat($(Constants.DOM.ORDER_PANEL.INPUTS.STOP_PRICE).val() as string);

    const compute = this.calculateQuantity(ent, sl);

    const confirmedQty = prompt(
      `Qty (2X): ${compute.qty} (${compute.doubleQty}) RiskLimit: ${Constants.TRADING.ORDER.RISK_LIMIT} TradeRisk: ${compute.risk}`,
      compute.qty.toString()
    );

    return {
      qty: parseInt(confirmedQty || '0'),
      sl,
      ent,
      tp,
    };
  }

  /**
   * Calculates the quantity based on entry price, stop price, and risk limit.
   * @param ent Entry price
   * @param sl Stop price
   * @returns Calculated quantity
   */
  public calculateQuantity(ent: number, sl: number): { risk: number; qty: number; doubleQty: number } {
    const risk = parseFloat((ent - sl).toFixed(2));
    const qty = Math.round(Constants.TRADING.ORDER.RISK_LIMIT / risk);
    const doubleQty = Math.round((Constants.TRADING.ORDER.RISK_LIMIT * 2) / risk);
    return { risk, qty, doubleQty };
  }

  /**
   * Validates order parameters
   * @private
   * @param order - Order parameters
   * @returns True if valid
   */
  private validateOrder(order: GttCreateEvent): boolean {
    return !!(
      order.qty &&
      order.qty > 0 &&
      order.sl &&
      order.sl > 0 &&
      order.ent &&
      order.ent > 0 &&
      order.tp &&
      order.tp > 0
    );
  }

  /**
   * Closes the order panel
   * @private
   */
  private closeOrderPanel(): void {
    $(Constants.DOM.ORDER_PANEL.CLOSE).trigger('click');
  }

  /**
   * Displays order message
   * @private
   * @param order - Order details
   */
  private displayOrderMessage(order: GttCreateEvent): void {
    Notifier.yellow(
      `🚀 ${order.symb} (${order.ltp}), Qty ${order.qty}, SL:ENT:TP: ${order.sl} - ${order.ent} - ${order.tp}`
    );
  }

  /**
   * Gets button configuration for order display
   * @private
   * @param order - Order details
   * @returns Button configuration
   */
  private getOrderButtonConfig(order: Order): ButtonConfig {
    const orderTypeShort = order.type.includes('single') ? 'B' : 'SL';
    //Extract Buy Price for Single order and Target for Two Legged
    const triggerPrice = order.type.includes('single') ? order.prices.at(0) : order.prices.at(1);
    if (triggerPrice === undefined) {
      throw new Error(`Missing trigger price for order ${order.id}`);
    }
    const lastTradedPrice = this.tvManager.getLastTradedPrice();
    const priceDifferencePercent = Math.abs(triggerPrice - lastTradedPrice) / lastTradedPrice;
    // Color Code far Trigger to yellow (if difference is more than 20%)
    const buttonColor = priceDifferencePercent > 0.2 ? 'yellow' : 'lime';
    return {
      text: `${orderTypeShort}-${order.qty} (${triggerPrice})`,
      color: buttonColor,
    };
  }

  /**
   * Creates an order button with given configuration
   * @private
   * @param config - Button configuration
   * @returns Button element
   */
  private createOrderButton(config: ButtonConfig): JQuery {
    const $button = this.uiUtil
      .buildButton('', config.text, () => {
        this.handleDeleteOrderButton($button);
      })
      .css('color', config.color);
    return $button;
  }
}
