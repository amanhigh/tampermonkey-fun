import { ITickerHandler } from '../barkat/market/ticker';
import { IAlertHandler } from '../barkat/alert/alert';
import { Constants } from '../../models/shared/constant';
import { Notifier } from '../../util/notify';

/**
 * Interface for managing command input operations
 */
export interface ICommandInputHandler {
  /**
   * Unified handler for all input changes/submissions:
   * - Price list for alerts (e.g "100.5 102.3")
   * - Command format (e.g "E=NSE")
   * @param e Input event (keyboard/change)
   */
  handleInput(e: JQuery.TriggeredEvent): Promise<void>;

  /**
   * Focus the command input field
   */
  focusCommandInput(): void;
}

type InputType = 'PRICES' | 'COMMAND' | 'UNKNOWN';

interface InputProcessor {
  type: InputType;
  value: string;
}

/**
 * Handles all input-related events and validations
 */
export class CommandInputHandler implements ICommandInputHandler {
  private readonly ENTER_KEY_CODE = 13;

  constructor(
    private readonly tickerHandler: ITickerHandler,
    private readonly alertHandler: IAlertHandler
  ) {}

  /** @inheritdoc */
  public async handleInput(e: JQuery.TriggeredEvent): Promise<void> {
    const input = $(e.target).val() as string;
    if (typeof input !== 'string') {
      return;
    }

    const processor = this.determineInputType(input);

    const keyEvent = e as JQuery.KeyDownEvent;
    if (!this.isEnterKey(keyEvent)) {
      return;
    }
    switch (processor.type) {
      case 'PRICES':
        await this.processPriceInput(processor.value);
        break;
      case 'COMMAND':
        const [action, value] = processor.value.split('=');
        this.processCommandInput(action, value);
        break;
      case 'UNKNOWN':
        this.displayHelpMessage();
    }
  }

  private processCommandInput(action: string, value: string) {
    void this.tickerHandler.processCommand(action, value);
    this.clearInputField();
  }

  private determineInputType(value: string): InputProcessor {
    // Check for command format (action=value)
    if (value.includes('=')) {
      return {
        type: 'COMMAND',
        value,
      };
    }

    // Check for space separated numbers (prices)
    if (this.isPriceList(value)) {
      return {
        type: 'PRICES',
        value,
      };
    }

    return {
      type: 'UNKNOWN',
      value,
    };
  }

  private async processPriceInput(input: string): Promise<void> {
    await this.alertHandler.createAlertsFromTextBox(input);
  }

  private isPriceList(value: string): boolean {
    return value.split(' ').every((item) => !isNaN(parseFloat(item)));
  }

  private clearInputField(): void {
    $(`#${Constants.UI.IDS.INPUTS.COMMAND}`).val('');
  }

  private isEnterKey(e: JQuery.KeyDownEvent): boolean {
    return e.keyCode === this.ENTER_KEY_CODE;
  }

  /** @inheritdoc */
  public focusCommandInput(): void {
    $(`#${Constants.UI.IDS.INPUTS.COMMAND}`).focus();
  }

  private formatHelpMessage(): string {
    const styles = {
      container: 'font-family: monospace; line-height: 1.5;',
      section: 'color: #FFA500; font-weight: bold; margin: 8px 0;', // Orange headers
      list: 'margin: 4px 0 8px 12px;',
      item: 'color: #FFFFFF;', // White items
      subItem: 'margin-left: 16px; color: #CCCCCC;', // Gray sub-items
    };

    return `
        <div style="${styles.container}">
            <div style="${styles.section}">Quick Commands:</div>
            <div style="${styles.list}">
                <div style="${styles.item}">• 100.5 102.3 - Create Price Alerts</div>
            </div>

            <div style="${styles.section}">Exchange Commands:</div>
            <div style="${styles.list}">
                <div style="${styles.item}">• E=NSE - Set Exchange</div>
            </div>

            <div style="${styles.section}">Alert Commands:</div>
            <div style="${styles.list}">
                <div style="${styles.item}">• P=SearchQuery - Map Pair (Symbol/Name etc) </div>
            </div>


        </div>
    `;
  }

  private displayHelpMessage(): void {
    Notifier.info(this.formatHelpMessage());
  }
}
