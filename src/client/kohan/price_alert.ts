import { KohanClient, IKohanClient } from './kohan';
import { wrapClientError } from '../base';
import { KohanEnvelope } from '../../models/shared/api';
import { Constants } from '../../models/shared/constant';
import {
  PendingPriceAlertRequest,
  PriceAlert,
  PriceAlertInput,
  PriceAlertListResponse,
  PriceAlertQueryParams,
  PriceAlertReplaceRequest,
  PriceAlertReplaceResult,
} from '../../models/barkat/alert/price_alert';

/**
 * PriceAlertClient handles price alert replacement, pending creation, deletion,
 * and listing against the Kohan backend. Covers Section 2.2.3 from the PRD.
 */
export interface IPriceAlertClient extends IKohanClient {
  /**
   * Replace backend price alerts for all pair IDs included in the request.
   * @param data - Complete refreshed alert rows for included pair IDs
   * @returns Promise resolving with replacement counts
   */
  replacePriceAlerts(data: PriceAlertReplaceRequest): Promise<PriceAlertReplaceResult>;

  /**
   * Create one pending price alert for a primary ticker.
   * @param ticker - Parent primary ticker identity
   * @param data - Pending alert trigger price payload
   * @returns Promise resolving with created pending price alert
   */
  createPendingPriceAlert(ticker: string, data: PendingPriceAlertRequest): Promise<PriceAlert>;

  /**
   * Delete one price alert by canonical alert ID.
   * @param alertId - Investing.com alert identifier
   */
  deletePriceAlert(alertId: string): Promise<void>;

  /**
   * Fetch one page of price alerts matching the supplied query params.
   * Caller is responsible for pagination via offset/limit.
   * @param params - Query parameters forwarded as-is (ticker, sort-by, sort-order, offset, limit)
   * @returns Promise resolving with the page envelope (alerts + metadata)
   */
  listPriceAlerts(params: PriceAlertQueryParams): Promise<PriceAlertListResponse>;
}

/**
 * PriceAlertClient handles price alert APIs against the Kohan backend.
 */
export class PriceAlertClient extends KohanClient implements IPriceAlertClient {
  private static readonly replaceBatchLimit = 100;

  /**
   * Creates an instance of PriceAlertClient.
   * @param baseUrl - Base URL for Kohan API (defaults to Constants.KOHAN.BASE_URL)
   */
  constructor(baseUrl: string = Constants.KOHAN.BASE_URL) {
    super(baseUrl);
  }

  /** @inheritdoc */
  async replacePriceAlerts(data: PriceAlertReplaceRequest): Promise<PriceAlertReplaceResult> {
    let totalReplaced = 0;
    let totalCreated = 0;

    try {
      const batches = PriceAlertClient.buildReplaceBatches(data.alerts);
      for (const batch of batches) {
        const response = await this.makeRequest<KohanEnvelope<PriceAlertReplaceResult>>('/alerts', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ alerts: batch }),
        });
        totalReplaced += response.data.pairs_replaced;
        totalCreated += response.data.alerts_created;
      }
      return { pairs_replaced: totalReplaced, alerts_created: totalCreated };
    } catch (error) {
      throw wrapClientError(error, 'Failed to replace price alerts');
    }
  }

  /** @inheritdoc */
  async createPendingPriceAlert(ticker: string, data: PendingPriceAlertRequest): Promise<PriceAlert> {
    try {
      const response = await this.makeRequest<KohanEnvelope<PriceAlert>>(
        `/tickers/${encodeURIComponent(ticker)}/alerts`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          data: JSON.stringify(data),
        }
      );
      return response.data;
    } catch (error) {
      throw wrapClientError(error, 'Failed to create pending price alert');
    }
  }

  /** @inheritdoc */
  async deletePriceAlert(alertId: string): Promise<void> {
    try {
      await this.makeRequest<void>(`/alerts/${encodeURIComponent(alertId)}`, {
        method: 'DELETE',
      });
    } catch (error) {
      throw wrapClientError(error, 'Failed to delete price alert');
    }
  }

  /** @inheritdoc */
  async listPriceAlerts(params: PriceAlertQueryParams): Promise<PriceAlertListResponse> {
    try {
      const entries: Array<[string, string | number | boolean | undefined]> = [
        ['ticker', params.ticker],
        ['sort-by', params['sort-by']],
        ['sort-order', params['sort-order']],
        ['offset', params.offset],
        ['limit', params.limit],
      ];
      const query = this.buildQuery(entries);
      const response = await this.makeRequest<KohanEnvelope<PriceAlertListResponse>>(
        this.appendQuery('/alerts', query)
      );
      return response.data;
    } catch (error) {
      throw wrapClientError(error, 'Failed to list price alerts');
    }
  }

  /**
   * Group alerts by pair_id so that alerts for the same pair_id are never split across requests.
   */
  private static groupAlertsByPairID(alerts: PriceAlertInput[]): Map<string, PriceAlertInput[]> {
    const byPairID = new Map<string, PriceAlertInput[]>();
    for (const alert of alerts) {
      const group = byPairID.get(alert.pair_id) ?? [];
      group.push(alert);
      byPairID.set(alert.pair_id, group);
    }
    return byPairID;
  }

  /**
   * Group alerts by pair_id and pack into batches of at most `replaceBatchLimit`.
   * Alerts for the same pair_id are never split across requests.
   * Sorted pair IDs provide deterministic request ordering.
   * @throws if a single pair_id exceeds `replaceBatchLimit`
   */
  private static buildReplaceBatches(alerts: PriceAlertInput[]): PriceAlertInput[][] {
    if (alerts.length === 0) {
      return [[]];
    }

    const byPairID = PriceAlertClient.groupAlertsByPairID(alerts);
    const sortedEntries = Array.from(byPairID.entries()).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0
    );
    const batches: PriceAlertInput[][] = [];
    let current: PriceAlertInput[] = [];

    for (const [pairID, group] of sortedEntries) {
      if (group.length > PriceAlertClient.replaceBatchLimit) {
        throw new Error(
          `Pair ${pairID} has ${group.length} alerts, which exceeds the maximum batch size of ${PriceAlertClient.replaceBatchLimit}`
        );
      }

      if (current.length > 0 && current.length + group.length > PriceAlertClient.replaceBatchLimit) {
        batches.push(current);
        current = [];
      }
      current.push(...group);
    }

    if (current.length > 0) {
      batches.push(current);
    }

    return batches;
  }
}
