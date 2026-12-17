/**
 * Interface and implementations for journal handling operations
 */

import { IJournalManager } from '../../../manager/barkat/workflow/journal';
import { ISmartPrompt, SmartChoiceGroup, SmartPromptResponseType } from '../../../util/smart';
import { IUIUtil } from '../../../util/ui';
import { Constants } from '../../../models/shared/constant';
import { JournalActionType } from '../../../models/barkat/journal';
import { DomManager } from '../../../manager/presentation/dom';
import { Notifier } from '../../../util/notify';
import { ITradingViewManager } from '../../../manager/presentation/tv';
import { IStyleManager } from '../../../manager/presentation/style';
import { ICategoryManager } from '../../../manager/barkat/market/category';
import { ITimeFrameManager } from '../../../manager/barkat/market/timeframe';
import { CreateJournalNoteRequest, JournalResultStatus, JournalTopTimeframe } from '../../../models/barkat/journal';
import { ScreenshotResponse } from '../../../models/integrations/os';
import { TickerTimeframe } from '../../../models/barkat/market/timeframe';
import { IJournalSyncHandler } from './journal_sync';

/**
 * Interface for managing journal entry operations at UI/Event level
 */
export interface IJournalHandler {
  // ── Journal Operations ──

  /**
   * Handles click on Journal Button in UI
   * Toggles visibility of journal area in UI
   */
  handleJournalButton(): void;

  /**
   * Builds the journal action toolbar (RJ/RS/ST) inside the mounted `#aman-journal` wrapper.
   * Must be called after the journal wrapper is appended to the DOM.
   */
  renderToolbar(): void;

  /**
   * Handles Journal Creation operation
   * Shows reason prompt modal and creates journal entry
   * @param type Journal entry type (REJECTED, RESULT, SET)
   */
  handleRecordJournal(type: JournalActionType): Promise<void>;

  /**
   * Handles journal reason prompt operation
   * Shows reason prompt modal and copies formatted text to clipboard
   */
  handleJournalReasonPrompt(): Promise<void>;
}

/**
 * Handles journal operations and user interactions
 */
export class JournalHandler implements IJournalHandler {
  // eslint-disable-next-line max-params -- Factory-injected collaborators; grouping would hide dependencies
  constructor(
    private readonly domManager: DomManager,
    private readonly journalManager: IJournalManager,
    private readonly smartPrompt: ISmartPrompt,
    private readonly uiUtil: IUIUtil,
    private readonly tvManager: ITradingViewManager,
    private readonly styleManager: IStyleManager,
    private readonly categoryManager: ICategoryManager,
    private readonly timeframeManager: ITimeFrameManager,
    private readonly journalSyncHandler: IJournalSyncHandler
  ) {}

  // ── Journal Operations ──

  /** @inheritdoc */
  public handleJournalButton(): void {
    this.uiUtil.toggleUI(`#${Constants.UI.IDS.AREAS.JOURNAL}`);
  }

  /** @inheritdoc */
  public renderToolbar(): void {
    // TODO 3.2: Journal toolbar is bespoke; combine with journal left-click toolbar and build via shared util with short emoji labels to save space
    this.uiUtil
      .buildWrapper(`${Constants.UI.IDS.AREAS.JOURNAL}-type`)
      .appendTo(`#${Constants.UI.IDS.AREAS.JOURNAL}`)
      .append(
        this.uiUtil.buildButton(Constants.UI.IDS.BUTTONS.JOURNAL_REJECTED, 'RJ', () => {
          void this.handleRecordJournal(JournalActionType.REJECTED);
        })
      )
      .append(
        this.uiUtil.buildButton(Constants.UI.IDS.BUTTONS.JOURNAL_RESULT, 'RS', () => {
          void this.handleRecordJournal(JournalActionType.RESULT);
        })
      )
      .append(
        this.uiUtil.buildButton(Constants.UI.IDS.BUTTONS.JOURNAL_SET, 'ST', () => {
          void this.handleRecordJournal(JournalActionType.SET);
        })
      );
  }

  /** @inheritdoc */
  public async handleRecordJournal(type: JournalActionType): Promise<void> {
    if (type === JournalActionType.SET) {
      const ticker = this.domManager.getTicker();
      await this.handleSetupJournal(ticker, type);
      return;
    }

    if (type === JournalActionType.RESULT) {
      const ticker = this.domManager.getTicker();
      await this.handleResultJournal(ticker);
      return;
    }

    const { reason, timeframe } = await this.showReasonModal(true);

    if (reason === null) {
      return;
    }

    if (type === JournalActionType.REJECTED && reason === '') {
      Notifier.warn('Rejected entries require a reason. Please provide a reason or cancel.');
      return;
    }

    const ticker = this.domManager.getTicker();

    if (type === JournalActionType.REJECTED) {
      await this.handleRejectedJournal(ticker, reason, timeframe, type);
      return;
    }
  }

  /** @inheritdoc */
  public async handleJournalReasonPrompt(): Promise<void> {
    const { reason } = await this.showReasonModal();

    if (!reason) {
      return;
    }

    const text = this.journalManager.createReasonText(reason);
    this.tvManager.clipboardCopy(text);
    this.styleManager.selectToolbar(Constants.DOM.TOOLBARS.TEXT);
  }

  private async handleRejectedJournal(
    ticker: string,
    reason: string,
    timeframe: JournalTopTimeframe,
    type: JournalActionType
  ): Promise<void> {
    const screenshots = await this.takeJournalScreenshots(ticker, type, timeframe);
    const journal = await this.journalManager
      .createJournal({
        ticker,
        reason,
        screenshots,
        type: 'REJECTED',
        status: 'FAIL',
        topTimeframe: timeframe,
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to record journal entry: ${message}`);
      });

    await this.journalSyncHandler.publishTvJournalRecorded(journal.id);
  }

  private async handleSetupJournal(ticker: string, type: JournalActionType): Promise<void> {
    // Step 1: Collect mandatory setup note
    const note = await this.showSetupNoteModal();

    if (note === null) {
      return;
    }

    if (note.trim() === '') {
      Notifier.warn('Setup entries require a note. Please provide a note or cancel.');
      return;
    }

    // Step 2: Capture checklist region screenshot
    let checklistScreenshot = null;
    try {
      checklistScreenshot = await this.journalManager.captureRegionScreenshot(ticker, type);
    } catch (error) {
      // API returns 409 when user aborts the region selection
      if ((error as Error).message.includes('409')) {
        Notifier.warn('Checklist screenshot was cancelled, aborting journal creation.');
        return;
      }
      throw new Error(`Failed to capture checklist screenshot: ${(error as Error).message}`);
    }

    // Step 3: Show reason prompt with timeframe selection after checklist screenshot
    const { reason, timeframe } = await this.showReasonModal(true);

    if (reason === null) {
      return;
    }

    // Step 4: Take normal timeframe screenshots
    const timeframeScreenshots = await this.takeJournalScreenshots(ticker, type, timeframe);

    // Step 5: Create journal
    await this.createTakenJournal(ticker, reason, [checklistScreenshot, ...timeframeScreenshots], note, timeframe);
  }

  private createSetupNotes(note: string): CreateJournalNoteRequest[] {
    return [
      {
        status: 'SET',
        content: note,
        format: 'MARKDOWN',
      },
    ];
  }

  private async takeJournalScreenshots(
    ticker: string,
    type: JournalActionType,
    timeframe: TickerTimeframe
  ): Promise<Awaited<ReturnType<IJournalManager['screenshotTicker']>>> {
    return this.journalManager.screenshotTicker(ticker, type, timeframe).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to take screenshot journal entry: ${message}`);
    });
  }

  private async createTakenJournal(
    ticker: string,
    reason: string,
    screenshots: ScreenshotResponse[],
    note: string,
    timeframe: JournalTopTimeframe
  ): Promise<void> {
    const journal = await this.journalManager
      .createJournal({
        ticker,
        reason,
        screenshots,
        type: 'TAKEN',
        status: 'SET',
        topTimeframe: timeframe,
        notes: this.createSetupNotes(note),
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to record journal entry: ${message}`);
      });

    await this.categoryManager.publishCategoryChanged([ticker]);
    await this.journalSyncHandler.publishTvJournalRecorded(journal.id);
  }

  private async handleResultJournal(ticker: string): Promise<void> {
    // Step 1: Find running journal
    let runningJournal = null;
    try {
      runningJournal = await this.journalManager.findRunningJournal(ticker);
    } catch (error) {
      Notifier.warn(`Failed to find running journal: ${(error as Error).message}`);
      return;
    }

    if (!runningJournal) {
      Notifier.warn(`No running journal found for ${ticker}. Result cannot be captured.`);
      return;
    }

    // Step 2: Ask for result status
    const status = await this.showResultStatusModal();

    if (status === null) {
      return;
    }

    // Step 3: Ask for reason
    const { reason } = await this.showReasonModal();

    if (reason === null) {
      return;
    }

    // Step 4: Use the stored journal top timeframe for result screenshots
    const screenshotTimeframe = runningJournal.top_timeframe;

    // Step 5: Take result screenshots
    const screenshots = await this.takeJournalScreenshots(ticker, JournalActionType.RESULT, screenshotTimeframe);

    // Step 6: Add images, tags, and update status
    await this.journalManager.addJournalImages(runningJournal.id, screenshots);

    if (reason) {
      await this.journalManager.addReasonTags(runningJournal.id, reason);
    }

    await this.journalManager.updateJournalStatus(runningJournal.id, status);
    await this.categoryManager.publishCategoryChanged([ticker]);
    await this.journalSyncHandler.publishTvJournalRecorded(runningJournal.id);
  }

  /**
   * Shows reason selection modal with Swift keys disabled.
   * Disables Swift keys while modal is open to prevent keyboard interference.
   * Re-enables them after modal closes.
   *
   * When {@link includeTopTimeframe} is true, also shows a Timeframe group
   * and returns both the reason and selected journal top timeframe. The
   * default top timeframe is derived from the active screenshot tuple: TMN
   * when the tuple includes DL, SMN otherwise. The timeframe is non-null
   * for this overload and null when the group is not shown.
   *
   * @param includeTopTimeframe - When true, shows the Timeframe group and returns a non-null top timeframe;
   *                              when false or omitted, returns `timeframe: null`.
   * @returns For `true`, `{ reason: string | null; timeframe: JournalTopTimeframe }`.
   *          For `false` or omitted, `{ reason: string | null; timeframe: null }`.
   * @private
   */
  private showReasonModal(
    includeTopTimeframe: true
  ): Promise<{ reason: string | null; timeframe: JournalTopTimeframe }>;
  private showReasonModal(includeTopTimeframe?: false): Promise<{ reason: string | null; timeframe: null }>;
  private async showReasonModal(
    includeTopTimeframe = false
  ): Promise<{ reason: string | null; timeframe: JournalTopTimeframe | null }> {
    try {
      await this.tvManager.setSwiftKeysState(false);
      const groups: SmartChoiceGroup[] = [
        {
          id: Constants.TRADING.PROMPT.OVERRIDE_GROUP_ID,
          label: 'Override',
          choices: Constants.TRADING.PROMPT.OVERRIDES,
        },
      ];

      let defaultTimeframe: JournalTopTimeframe = TickerTimeframe.SMN;
      if (includeTopTimeframe) {
        defaultTimeframe = await this.resolveDefaultTopTimeframe();
        groups.push({
          id: Constants.TRADING.PROMPT.TOP_TIMEFRAME_GROUP_ID,
          label: 'Timeframe',
          choices: Constants.TRADING.PROMPT.TOP_TIMEFRAME_CHOICES,
          defaultChoice: defaultTimeframe,
        });
      }

      // TODO: Build REASONS from journal tag frequency analysis instead of hardcoded list.
      const response = await this.smartPrompt.showModal(Constants.TRADING.PROMPT.REASONS, groups);
      if (response.type === SmartPromptResponseType.CANCEL) {
        return { reason: null, timeframe: includeTopTimeframe ? defaultTimeframe : null };
      }

      const override = response.answers[Constants.TRADING.PROMPT.OVERRIDE_GROUP_ID];
      const reason =
        response.type === SmartPromptResponseType.NONE
          ? ''
          : override
            ? `${response.primarySelection}-${override}`
            : response.primarySelection;
      if (includeTopTimeframe) {
        const selectedTimeframe =
          (response.answers[Constants.TRADING.PROMPT.TOP_TIMEFRAME_GROUP_ID] as JournalTopTimeframe) ??
          defaultTimeframe;
        return { reason, timeframe: selectedTimeframe };
      }
      return { reason, timeframe: null };
    } catch (error) {
      throw new Error(`Failed to show reason modal: ${(error as Error).message}`);
    } finally {
      await this.tvManager.setSwiftKeysState(true);
    }
  }

  /**
   * Resolves the default journal top timeframe from the active screenshot tuple:
   * TMN when the tuple includes DL, SMN otherwise.
   * @returns Default journal top timeframe for the reason prompt Timeframe group
   * @private
   */
  private async resolveDefaultTopTimeframe(): Promise<JournalTopTimeframe> {
    const sequence = await this.timeframeManager.getSequence();
    return sequence.includes(TickerTimeframe.DL) ? TickerTimeframe.TMN : TickerTimeframe.SMN;
  }

  private async showSetupNoteModal(): Promise<string | null> {
    try {
      await this.tvManager.setSwiftKeysState(false);

      return await this.smartPrompt.showTextareaModal(
        'Trade Setup Note',
        Constants.TRADING.PROMPT.TRADE_INFO,
        'Save Note'
      );
    } catch (error) {
      throw new Error(`Failed to show setup note modal: ${(error as Error).message}`);
    } finally {
      await this.tvManager.setSwiftKeysState(true);
    }
  }

  private async showResultStatusModal(): Promise<JournalResultStatus | null> {
    try {
      await this.tvManager.setSwiftKeysState(false);

      const response = await this.smartPrompt.showModal(['SUCCESS', 'FAIL', 'MISSED']);

      if (response.type === SmartPromptResponseType.CANCEL) {
        return null;
      }

      if (response.type === SmartPromptResponseType.NONE) {
        return null;
      }

      return response.primarySelection as JournalResultStatus;
    } catch (error) {
      throw new Error(`Failed to show result status modal: ${(error as Error).message}`);
    } finally {
      await this.tvManager.setSwiftKeysState(true);
    }
  }
}
