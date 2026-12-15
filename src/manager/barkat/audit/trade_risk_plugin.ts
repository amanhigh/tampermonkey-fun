import { AuditResult } from '../../../models/barkat/audit/audit';
import { BaseAuditPlugin } from './audit_plugin_base';
import { IKiteRepo } from '../../../repo/kite';
import { Constants } from '../../../models/shared/constant';
import { Order, OrderType } from '../../../models/integrations/kite';

/**
 * Trade Risk Multiple Audit plugin: identifies GTT orders with non-standard risk multiples.
 * Checks that per-trade risk (abs(entry - stop) × quantity) aligns with the approved
 * risk ladder: full risk limit (RISK_LIMIT) or half (RISK_LIMIT / 2).
 * Allows ±1% rounding tolerance.
 * Pairs each two-leg (OCO) order with its single-leg buy order by ticker and quantity;
 * duplicate candidates for the same quantity are flagged as AMBIGUOUS_GTT_PAIR for
 * manual review instead of being guessed or auto-deleted.
 * Emits FAIL results only for trades outside the approved ladder.
 */
export class TradeRiskPlugin extends BaseAuditPlugin {
  public readonly id = Constants.AUDIT.PLUGINS.TRADE_RISK;
  public readonly title = 'Trade Risk Multiple';

  private readonly TOLERANCE = Constants.TRADING.ORDER.RISK_TOLERANCE;

  constructor(private readonly kiteRepo: IKiteRepo) {
    super();
  }

  /**
   * Runs trade risk audit by checking all GTT orders for risk multiple compliance.
   * Audits entire repository - targets parameter not supported.
   * @throws Error if targets array is provided
   * @returns Promise resolving to array of audit results for non-compliant trades
   */
  async run(targets?: string[]): Promise<AuditResult[]> {
    if (targets) {
      throw new Error('Trade risk audit does not support targeted mode');
    }

    const riskLimit = Constants.TRADING.ORDER.RISK_LIMIT;
    const halfRisk = riskLimit / 2;

    const gttData = await this.kiteRepo.getGttRefereshEvent();
    const results: AuditResult[] = [];

    Object.entries(gttData.orders).forEach(([tvTicker, orders]) => {
      this.processOrdersForTicker(tvTicker, orders, riskLimit, halfRisk, results);
    });

    return results;
  }

  /**
   * Processes all orders for a single ticker and adds violations to results
   */
  private processOrdersForTicker(
    tvTicker: string,
    orders: Order[],
    riskLimit: number,
    halfRisk: number,
    results: AuditResult[]
  ): void {
    const groups = this.groupOrdersByQuantity(orders);

    groups.forEach(({ singles, twoLegs }, qty) => {
      if (twoLegs.length === 0 || singles.length === 0) {
        return;
      }
      if (singles.length > 1 || twoLegs.length > 1) {
        results.push({
          code: 'AMBIGUOUS_GTT_PAIR',
          target: tvTicker,
          severity: 'MEDIUM',
          data: {
            tvTicker,
            quantity: qty,
            buyOrderIds: singles.map((o) => o.id),
            sellOrderIds: twoLegs.map((o) => o.id),
          },
        });
        return;
      }

      const riskResult = this.checkRiskPair(tvTicker, singles[0], twoLegs[0], riskLimit, halfRisk);
      if (riskResult) {
        results.push(riskResult);
      }
    });
  }

  /**
   * Groups eligible single-leg and two-leg orders by quantity so each setup pairs by ticker + quantity.
   * For single-leg buy orders: prices[0] = entry trigger.
   * For two-leg OCO orders: prices[0] = stop, prices[1] = target.
   */
  private groupOrdersByQuantity(orders: Order[]): Map<number, { singles: Order[]; twoLegs: Order[] }> {
    const groups = new Map<number, { singles: Order[]; twoLegs: Order[] }>();
    orders.forEach((order) => {
      const isSingle = order.type === OrderType.SINGLE && order.prices.length >= 1;
      const isTwoLeg = order.type === OrderType.TWO_LEG && order.prices.length >= 2;
      if (!isSingle && !isTwoLeg) {
        return;
      }

      const group = groups.get(order.qty) ?? { singles: [], twoLegs: [] };
      (isSingle ? group.singles : group.twoLegs).push(order);
      groups.set(order.qty, group);
    });
    return groups;
  }

  /**
   * Computes the risk multiple for one paired setup and returns a violation result if non-compliant.
   */
  private checkRiskPair(
    tvTicker: string,
    buyOrder: Order,
    ocoOrder: Order,
    riskLimit: number,
    halfRisk: number
  ): AuditResult | null {
    const stop = ocoOrder.prices[0];
    const entry = buyOrder.prices[0];
    const risk = Math.abs(entry - stop) * ocoOrder.qty;

    if (this.isValidRiskMultiple(risk, riskLimit, halfRisk)) {
      return null;
    }
    return {
      code: 'INVALID_RISK_MULTIPLE',
      target: tvTicker,
      severity: 'HIGH',
      data: {
        tvTicker,
        orderId: ocoOrder.id,
        entry,
        stop,
        quantity: ocoOrder.qty,
        computedRisk: risk,
        expectedMultiples: [halfRisk, riskLimit],
      },
    };
  }

  /**
   * Checks if a risk value matches the approved ladder within tolerance
   * @param risk Computed risk value
   * @param fullRisk Full risk limit
   * @param halfRisk Half risk limit
   * @returns True if risk is within tolerance of an approved multiple
   */
  private isValidRiskMultiple(risk: number, fullRisk: number, halfRisk: number): boolean {
    const isFullRisk = Math.abs(risk - fullRisk) / fullRisk <= this.TOLERANCE;
    const isHalfRisk = Math.abs(risk - halfRisk) / halfRisk <= this.TOLERANCE;
    return isFullRisk || isHalfRisk;
  }
}
