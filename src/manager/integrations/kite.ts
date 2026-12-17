import { IKiteClient } from '../../client/integrations/kite';
import { CreateGttRequest, GttApiResponse } from '../../models/integrations/kite';
import { GttCreateEvent, GttRefreshEvent, GttDeleteEvent } from '../../models/barkat/gtt';
import { IKiteRepo } from '../../repo/kite';

/**
 * Interface for managing Kite trading platform operations
 */
export interface IKiteManager {
  /**
   * Creates a GTT order from the event
   * @param event GTT order creation event
   */
  createOrder(event: GttCreateEvent): Promise<void>;

  /**
   * Creates GTT delete event and stores in repo
   * @param orderId Order ID to delete
   * @param symbol Trading symbol for the order
   */
  createGttDeleteEvent(orderId: string, symbol: string): Promise<void>;

  /**
   * Deletes a GTT order by ID
   * @param gttId The GTT order ID to delete
   */
  deleteOrder(gttId: string): Promise<void>;

  /**
   * Loads GTT orders
   * @returns Loaded GTT orders response
   * @throws Error when fetching GTT orders fails
   */
  loadOrders(): Promise<GttApiResponse>;

  createGttOrderEvent(event: GttCreateEvent): Promise<void>;
  createGttRefreshEvent(event: GttRefreshEvent): Promise<void>;
  getGttRefereshEvent(): Promise<GttRefreshEvent>;

  /**
   * Maps a Kite symbol to TradingView symbol
   * @param kiteSymbol Symbol in Kite format (e.g., "M_M")
   * @returns TradingView formatted symbol (e.g., "M&M")
   */
  kiteToTv(kiteSymbol: string): string;

  /**
   * Maps a TradingView symbol to Kite symbol
   * @param tvSymbol Symbol in TradingView format (e.g., "M&M")
   * @returns Kite formatted symbol (e.g., "M_M")
   */
  tvToKite(tvSymbol: string): string;
}

/**
 * Manages Kite trading platform operations
 */
export class KiteManager implements IKiteManager {
  async getGttRefereshEvent(): Promise<GttRefreshEvent> {
    return this.kiteRepo.getGttRefereshEvent();
  }

  public async createGttDeleteEvent(orderId: string, symbol: string): Promise<void> {
    const deleteEvent = new GttDeleteEvent(orderId, symbol);
    await this.kiteRepo.createGttDeleteEvent(deleteEvent);
  }

  /**
   * Trading price margin
   * @private
   */
  private readonly margin = 0.005;

  /**
   * NSE Cash Segment tick size configuration (April 15, 2025)
   * @private
   */
  private readonly CASH_SEGMENT_TICK_CONFIG = [
    { priceThreshold: 250, tickSize: 0.01 },
    { priceThreshold: 1000, tickSize: 0.05 },
    { priceThreshold: 5000, tickSize: 0.1 },
    { priceThreshold: 10000, tickSize: 0.5 },
    { priceThreshold: 20000, tickSize: 1.0 },
    { priceThreshold: Infinity, tickSize: 5.0 },
  ] as const;

  /**
   * Kite to TradingView symbol mapping
   * @private
   */
  private readonly kiteToTvSymbolMap: Readonly<Record<string, string>> = Object.freeze({
    M_M: 'M&M',
    M_MFIN: 'M&MFIN',
  });

  /**
   * TradingView to Kite symbol mapping (auto-generated reverse map)
   * @private
   */
  private readonly tvToKiteSymbolMap: Readonly<Record<string, string>>;

  /**
   * @param kiteClient Client for Kite API operations
   * @param kiteRepo Repository for Kite data persistence
   */
  constructor(
    private readonly kiteClient: IKiteClient,
    private readonly kiteRepo: IKiteRepo
  ) {
    this.tvToKiteSymbolMap = this.generateTvToKiteSymbolMap();
    Object.freeze(this.tvToKiteSymbolMap);
  }

  /** @inheritdoc */
  async createOrder(evt: GttCreateEvent): Promise<void> {
    if (!evt.isValid()) {
      throw new Error('Invalid GTT event parameters');
    }

    const exp = this.generateExpiryDate();
    if (!evt.symb) {
      throw new Error('Missing symbol in GTT event');
    }
    const pair = encodeURIComponent(this.tvToKite(evt.symb));

    const buyRequest = this.buildBuyOrderRequest(pair, evt, exp);
    const ocoRequest = this.buildOcoOrderRequest(pair, evt, exp);

    await this.kiteClient.createGTT(ocoRequest);
    // Create Sell Orders before Buy
    try {
      await this.kiteClient.createGTT(buyRequest);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(
        `Sell GTT created for ${evt.symb} (Qty: ${evt.qty}, ` +
          `SL/TP: ${ocoRequest.condition.trigger_values.join('/')}). ` +
          `Buy not confirmed: ${message}. Check Kite before retrying.`
      );
    }
  }

  /** @inheritdoc */
  async deleteOrder(gttId: string): Promise<void> {
    await this.kiteClient.deleteGTT(gttId);
  }

  /** @inheritdoc */
  async loadOrders(): Promise<GttApiResponse> {
    return new Promise<GttApiResponse>((resolve, reject) => {
      void this.kiteClient.loadGTT(resolve).catch(reject);
    });
  }

  async createGttOrderEvent(event: GttCreateEvent): Promise<void> {
    await this.kiteRepo.createGttOrderEvent(event);
  }

  async createGttRefreshEvent(event: GttRefreshEvent): Promise<void> {
    await this.kiteRepo.createGttRefreshEvent(event);
  }

  /**
   * Builds buy order request
   * @private
   */
  private buildBuyOrderRequest(pair: string, event: GttCreateEvent, expiry: string): CreateGttRequest {
    if (!event.ent || !event.qty || !event.ltp) {
      throw new Error('Invalid event parameters for buy order');
    }

    const price = this.generateTick(event.ent + this.margin * event.ent);

    return new CreateGttRequest(
      pair,
      [event.ent],
      event.ltp,
      [
        {
          exchange: 'NSE',
          tradingsymbol: pair,
          transaction_type: 'BUY',
          quantity: event.qty,
          price: parseFloat(price),
          order_type: 'LIMIT',
          product: 'CNC',
        },
      ],
      'single',
      expiry
    );
  }

  /**
   * Builds OCO (one-cancels-other) order request
   * @private
   */
  private buildOcoOrderRequest(pair: string, event: GttCreateEvent, expiry: string): CreateGttRequest {
    if (!event.sl || !event.tp || !event.qty || !event.ltp) {
      throw new Error('Invalid event parameters for OCO order');
    }

    const ltpTrigger = this.generateTick(event.ltp + 0.03 * event.ltp);
    // Choose LTP Trigger If Price to close to TP
    const tpTrigger = event.tp < parseFloat(ltpTrigger) ? ltpTrigger : event.tp.toString();

    const sl = this.generateTick(event.sl - this.margin * event.sl);
    const tp = this.generateTick(parseFloat(tpTrigger) - this.margin * parseFloat(tpTrigger));

    return new CreateGttRequest(
      pair,
      [event.sl, parseFloat(tpTrigger)],
      event.ltp,
      [
        {
          exchange: 'NSE',
          tradingsymbol: pair,
          transaction_type: 'SELL',
          quantity: event.qty,
          price: parseFloat(sl),
          order_type: 'LIMIT',
          product: 'CNC',
        },
        {
          exchange: 'NSE',
          tradingsymbol: pair,
          transaction_type: 'SELL',
          quantity: event.qty,
          price: parseFloat(tp),
          order_type: 'LIMIT',
          product: 'CNC',
        },
      ],
      'two-leg',
      expiry
    );
  }

  /**
   * Generates tick value compliant with NSE Cash Segment regulations (April 15, 2025)
   *
   * Price ranges and corresponding tick sizes:
   * - Below ₹250: 0.01 tick
   * - ₹250-₹1000: 0.05 tick
   * - ₹1000-₹5000: 0.10 tick
   * - ₹5000-₹10000: 0.50 tick
   * - ₹10000-₹20000: 1.00 tick
   * - Above ₹20000: 5.00 tick
   *
   * @param price Current price to apply tick size to
   * @private
   * @returns Tick-adjusted price with appropriate decimal places
   * @throws Error if price is not a valid number
   */
  private generateTick(price: number): string {
    if (typeof price !== 'number' || isNaN(price)) {
      throw new Error(`Invalid price for tick calculation: ${price}`);
    }

    const tickSize = this.getCashSegmentTickSize(price);
    const multiplier = 1 / tickSize;
    const tickedPrice = Math.ceil(price * multiplier) / multiplier;

    // Recalculate decimal places based on the final price's tick size
    // This handles cases where rounding crosses price range boundaries
    const finalTickSize = this.getCashSegmentTickSize(tickedPrice);
    const decimalPlaces = this.getDecimalPlaces(finalTickSize);

    return tickedPrice.toFixed(decimalPlaces);
  }

  /**
   * Determines tick size based on price level for Cash Segment per NSE regulations
   * @param price Current price to evaluate
   * @private
   * @returns Appropriate tick size for the given price range
   */
  private getCashSegmentTickSize(price: number): number {
    const config = this.CASH_SEGMENT_TICK_CONFIG.find((range) => price < range.priceThreshold);
    if (config) {
      return config.tickSize;
    }
    const lastConfig = this.CASH_SEGMENT_TICK_CONFIG.at(-1);
    if (!lastConfig) {
      throw new Error('Cash segment tick config is empty');
    }
    return lastConfig.tickSize;
  }

  /**
   * Determines appropriate decimal places for price formatting based on tick size
   *
   * Formatting rules:
   * - Tick ≥ 1.00: No decimals (e.g., "15001")
   * - Tick ≥ 0.10: One decimal (e.g., "1500.1")
   * - Tick < 0.10: Two decimals (e.g., "250.05")
   *
   * @param tickSize The tick size value
   * @private
   * @returns Number of decimal places for formatting
   */
  private getDecimalPlaces(tickSize: number): number {
    if (tickSize >= 1) {
      return 0;
    }
    if (tickSize >= 0.1) {
      return 1;
    }
    return 2;
  }

  /**
   * Generates expiry date one year from now
   * @private
   * @returns Formatted expiry date
   */
  private generateExpiryDate(): string {
    const date = new Date();
    const year = date.getFullYear() + 1;
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day} 00:00:00`;
  }

  /** @inheritdoc */
  kiteToTv(kiteSymbol: string): string {
    return this.kiteToTvSymbolMap[kiteSymbol] || kiteSymbol;
  }

  /** @inheritdoc */
  tvToKite(tvSymbol: string): string {
    return this.tvToKiteSymbolMap[tvSymbol] || tvSymbol;
  }

  /**
   * Generates TradingView to Kite symbol mapping from kite to tv map
   * @private
   * @returns TradingView to Kite symbol map
   */
  private generateTvToKiteSymbolMap(): Record<string, string> {
    return Object.entries(this.kiteToTvSymbolMap).reduce(
      (reverseMap, [kiteSymbol, tvSymbol]) => {
        reverseMap[tvSymbol] = kiteSymbol;
        return reverseMap;
      },
      {} as Record<string, string>
    );
  }
}
