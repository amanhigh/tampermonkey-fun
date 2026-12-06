import { KeyConfig, IKeyConfig } from '../../src/handler/core/key_config';
import { ITimeFrameManager } from '../../src/manager/barkat/market/timeframe';
import { IWatchListHandler } from '../../src/handler/barkat/market/watchlist';
import { IFlagHandler } from '../../src/handler/barkat/market/flag';
import { IStyleManager } from '../../src/manager/presentation/style';
import { IJournalHandler } from '../../src/handler/barkat/workflow/journal';
import { IKiteHandler } from '../../src/handler/integrations/kite';
import { IAlertHandler } from '../../src/handler/barkat/alert/alert';

describe('KeyConfig', () => {
  let keyConfig: IKeyConfig;
  let mockWatchlistHandler: jest.Mocked<IWatchListHandler>;
  let alertHandler: Pick<jest.Mocked<IAlertHandler>, 'createAlertAtCursor' | 'deleteAlertAtCursor'>;

  const directEvent = (code: string): KeyboardEvent =>
    ({
      code,
      preventDefault: jest.fn(),
      stopImmediatePropagation: jest.fn(),
    }) as unknown as KeyboardEvent;

  beforeEach(() => {
    jest.clearAllMocks();

    mockWatchlistHandler = {
      registerEvents: jest.fn(),
      onWatchListChange: jest.fn(),
      markCategorySelectedTickers: jest.fn(),
      toggleReadyCurrentTicker: jest.fn(),
    } as unknown as jest.Mocked<IWatchListHandler>;

    const mockTimeFrameManager = {} as unknown as jest.Mocked<ITimeFrameManager>;
    const mockFlagHandler = { recordSelectedTicker: jest.fn() } as unknown as jest.Mocked<IFlagHandler>;
    const mockStyleManager = {} as unknown as jest.Mocked<IStyleManager>;
    const mockJournalHandler = {} as unknown as jest.Mocked<IJournalHandler>;
    const mockKiteHandler = {} as unknown as jest.Mocked<IKiteHandler>;
    alertHandler = { createAlertAtCursor: jest.fn(), deleteAlertAtCursor: jest.fn() };

    keyConfig = new KeyConfig(
      mockTimeFrameManager,
      mockWatchlistHandler,
      mockFlagHandler,
      mockStyleManager,
      mockJournalHandler,
      mockKiteHandler,
      alertHandler
    );
  });

  describe('executeDirectAction', () => {
    it.each([
      { code: 'KeyS', action: 'createAlertAtCursor' as const, description: 'Create Alert' },
      { code: 'KeyX', action: 'deleteAlertAtCursor' as const, description: 'Delete Alert' },
    ])('routes $code and suppresses the event', ({ code, action, description }) => {
      const event = directEvent(code);

      expect(keyConfig.executeDirectAction(event)).toBe(true);
      expect(alertHandler[action]).toHaveBeenCalledTimes(1);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
      expect(keyConfig.getDescription(code)).toBe(description);
    });

    it('passes through unknown physical codes untouched', () => {
      const event = directEvent('KeyQ');

      expect(keyConfig.executeDirectAction(event)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
    });
  });

  describe('executeOrderAction', () => {
    it('should execute F2 as Toggle Ready', () => {
      const result = keyConfig.executeOrderAction('F2');

      expect(result).toBe(true);
      expect(mockWatchlistHandler.toggleReadyCurrentTicker).toHaveBeenCalledTimes(1);
    });

    it('should return false for unmapped order key', () => {
      const result = keyConfig.executeOrderAction('F3');

      expect(result).toBe(false);
      expect(mockWatchlistHandler.toggleReadyCurrentTicker).not.toHaveBeenCalled();
    });
  });
});
