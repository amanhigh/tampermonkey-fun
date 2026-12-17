import { JournalManager, IJournalManager } from '../../src/manager/barkat/workflow/journal';
import { ITimeFrameManager } from '../../src/manager/barkat/market/timeframe';
import { IJournalClient } from '../../src/client/kohan/journal';
import { IOsClient } from '../../src/client/kohan/os';
import {
  CreateJournalInput,
  JournalRecord,
  JournalTimeframe,
  JournalResultStatus,
} from '../../src/models/barkat/journal';
import { TickerTimeframe, TMN_SEQUENCE, SMN_SEQUENCE, YR_SEQUENCE } from '../../src/models/barkat/market/timeframe';
import { ScreenshotResponse } from '../../src/models/integrations/os';
import { JournalOpenEvent } from '../../src/models/shared/events';
import { Notifier } from '../../src/util/notify';

// Mock Notifier
jest.mock('../../src/util/notify', () => ({
  Notifier: {
    success: jest.fn(),
    warn: jest.fn(),
    red: jest.fn(),
  },
}));

// Mock GM
(global as any).GM = {
  setValue: jest.fn(),
};

describe('JournalManager', () => {
  let journalManager: IJournalManager;
  let mockJournalClient: jest.Mocked<IJournalClient>;
  let mockOsClient: jest.Mocked<IOsClient>;
  let mockTimeFrameManager: jest.Mocked<ITimeFrameManager>;

  const createMockJournalRecord = (overrides: Partial<JournalRecord> = {}): JournalRecord => ({
    id: 'ext-1',
    ticker: 'AAPL',
    top_timeframe: TickerTimeframe.TMN,
    type: 'TAKEN',
    status: 'RUNNING',
    created_at: '2024-01-01T00:00:00Z',
    ...overrides,
  });

  const createDefaultScreenshots = (): ScreenshotResponse[] => [
    { file_name: 'ss1.png', full_path: '/ss1.png', timeframe: 'TMN' as JournalTimeframe },
    { file_name: 'ss2.png', full_path: '/ss2.png', timeframe: 'MN' as JournalTimeframe },
    { file_name: 'ss3.png', full_path: '/ss3.png', timeframe: 'WK' as JournalTimeframe },
    { file_name: 'ss4.png', full_path: '/ss4.png', timeframe: 'DL' as JournalTimeframe },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock JournalClient
    mockJournalClient = {
      createJournal: jest.fn().mockResolvedValue(createMockJournalRecord()),
      getJournal: jest.fn(),
      listJournals: jest.fn(),
      addJournalImage: jest.fn(),
      addJournalTag: jest.fn(),
      updateJournalStatus: jest.fn(),
    } as unknown as jest.Mocked<IJournalClient>;

    // Mock OsClient
    mockOsClient = {
      screenshot: jest.fn(),
      screenshotRegion: jest.fn(),
    } as unknown as jest.Mocked<IOsClient>;

    // Mock TimeFrameManager
    mockTimeFrameManager = {
      getTimeFrameInfo: jest.fn(),
      toggleTimeframe: jest.fn(),
      getSequence: jest.fn().mockImplementation((tf: TickerTimeframe) => {
        if (tf === TickerTimeframe.YR) return Promise.resolve(YR_SEQUENCE);
        if (tf === TickerTimeframe.SMN) return Promise.resolve(SMN_SEQUENCE);
        return Promise.resolve(TMN_SEQUENCE);
      }),
      apply: jest.fn().mockResolvedValue(true),
      applyTimeframe: jest.fn().mockReturnValue(true),
      getCurrentConfig: jest.fn().mockReturnValue({ code: TickerTimeframe.TMN, label: '3M', rank: 2, toolbar: 5, style: 'T' }),
      resolveInterval: jest.fn(),
    } as jest.Mocked<ITimeFrameManager>;

    journalManager = new JournalManager(mockJournalClient, mockOsClient, mockTimeFrameManager);
  });

  describe('Constructor', () => {
    it('should create instance with journal, OS, and timeframe dependencies', () => {
      expect(journalManager).toBeInstanceOf(JournalManager);
    });
  });

  describe('publishJournalOpenEvent', () => {
    it('should persist journal open event with journal id', async () => {
      await journalManager.publishJournalOpenEvent('ext-1');

      expect(GM.setValue).toHaveBeenCalledWith(
        expect.stringContaining('journalOpenEvent'),
        expect.stringContaining('ext-1')
      );
    });
  });

  describe('publishJournalOpenedEvent', () => {
    it('should persist the journal id and timestamp for TradingView synchronization', async () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1700000000000);

      await journalManager.publishJournalOpenedEvent('AAPL');

      expect(GM.setValue).toHaveBeenCalledWith(
        'journalOpenedEvent',
        new JournalOpenEvent('AAPL', 1700000000000).stringify()
      );

      nowSpy.mockRestore();
    });

    it('should produce different payloads for successive publishes', async () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000);

      await journalManager.publishJournalOpenedEvent('AAPL');
      await journalManager.publishJournalOpenedEvent('AAPL');

      expect(GM.setValue).toHaveBeenNthCalledWith(
        1,
        'journalOpenedEvent',
        new JournalOpenEvent('AAPL', 1000).stringify()
      );
      expect(GM.setValue).toHaveBeenNthCalledWith(
        2,
        'journalOpenedEvent',
        new JournalOpenEvent('AAPL', 2000).stringify()
      );

      nowSpy.mockRestore();
    });
  });

  describe('createJournal', () => {
    it('should forward TMN top timeframe from input to request', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          ticker: 'AAPL',
          top_timeframe: 'TMN',
        })
      );
    });

    it('should forward YR top timeframe from input even when screenshots contain DL', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.YR,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          top_timeframe: 'YR',
        })
      );
    });

    it('should forward SMN top timeframe from input', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.SMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          top_timeframe: 'SMN',
        })
      );
    });

    it('should never send legacy sequence field in creation payload', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.not.objectContaining({ sequence: expect.any(String) })
      );
    });

    it('should map screenshots to API timeframes', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          images: [
            { timeframe: 'TMN' as JournalTimeframe, file_name: 'ss1.png' },
            { timeframe: 'MN' as JournalTimeframe, file_name: 'ss2.png' },
            { timeframe: 'WK' as JournalTimeframe, file_name: 'ss3.png' },
            { timeframe: 'DL' as JournalTimeframe, file_name: 'ss4.png' },
          ],
        })
      );
    });

    it('should parse reason tags with override', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: 'HGS - oe',
        topTimeframe: TickerTimeframe.TMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          tags: [{ tag: 'HGS ', type: 'REASON', override: ' oe' }],
        })
      );
    });

    it('should handle screenshots without reason', async () => {
      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      await journalManager.createJournal(input);

      expect(mockJournalClient.createJournal).toHaveBeenCalledWith(
        expect.objectContaining({
          tags: undefined,
        })
      );
    });

    it('should return created journal record', async () => {
      const expectedRecord = createMockJournalRecord({ id: 'ext-2' });
      mockJournalClient.createJournal.mockResolvedValue(expectedRecord);

      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      const result = await journalManager.createJournal(input);

      expect(result).toEqual(expectedRecord);
    });

    it('should propagate client errors', async () => {
      mockJournalClient.createJournal.mockRejectedValue(new Error('API Error'));

      const input: CreateJournalInput = {
        ticker: 'AAPL',
        type: 'TAKEN',
        status: 'RUNNING',
        screenshots: createDefaultScreenshots(),
        reason: '',
        topTimeframe: TickerTimeframe.TMN,
      };

      await expect(journalManager.createJournal(input)).rejects.toThrow('API Error');
    });
  });

  describe('getJournal', () => {
    it('should delegate to the journal client and return the journal', async () => {
      const expectedJournal = createMockJournalRecord({ id: 'jrn_abc123', ticker: 'NSE:KLAC' });
      mockJournalClient.getJournal.mockResolvedValue(expectedJournal);

      const result = await journalManager.getJournal('jrn_abc123');

      expect(mockJournalClient.getJournal).toHaveBeenCalledWith('jrn_abc123');
      expect(result).toEqual(expectedJournal);
    });

    it('should propagate client errors', async () => {
      mockJournalClient.getJournal.mockRejectedValue(new Error('API down'));

      await expect(journalManager.getJournal('jrn_abc123')).rejects.toThrow('API down');
    });
  });

  describe('screenshot ticker flow', () => {
    beforeEach(() => {
      mockOsClient.screenshot = jest.fn().mockImplementation(({ file_name }) =>
        Promise.resolve({ file_name, full_path: `/tmp/${file_name}`, timeframe: undefined })
      );
    });

    it('should capture screenshots for applied tuple TMN, MN, WK, DL', async () => {
      const screenshots = await journalManager.screenshotTicker('AAPL', 'set', TickerTimeframe.TMN);

      expect(mockTimeFrameManager.getSequence).toHaveBeenCalledWith(TickerTimeframe.TMN);
      expect(screenshots).toHaveLength(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenCalledTimes(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(1, TickerTimeframe.TMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(2, TickerTimeframe.MN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(3, TickerTimeframe.WK);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(4, TickerTimeframe.DL);
      expect(screenshots[0].file_name).toContain('_1_tmn_set.png');
      expect(screenshots[1].file_name).toContain('_2_mn_set.png');
      expect(screenshots[2].file_name).toContain('_3_wk_set.png');
      expect(screenshots[3].file_name).toContain('_4_dl_set.png');
    });

    it('should capture screenshots for applied tuple SMN, TMN, MN, WK', async () => {
      const screenshots = await journalManager.screenshotTicker('AAPL', 'set', TickerTimeframe.SMN);

      expect(mockTimeFrameManager.getSequence).toHaveBeenCalledWith(TickerTimeframe.SMN);
      expect(screenshots).toHaveLength(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenCalledTimes(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(1, TickerTimeframe.SMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(2, TickerTimeframe.TMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(3, TickerTimeframe.MN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(4, TickerTimeframe.WK);
      expect(screenshots[0].file_name).toContain('_1_smn_set.png');
      expect(screenshots[1].file_name).toContain('_2_tmn_set.png');
      expect(screenshots[2].file_name).toContain('_3_mn_set.png');
      expect(screenshots[3].file_name).toContain('_4_wk_set.png');
    });

    it('should capture screenshots for applied tuple YR, SMN, TMN, MN', async () => {
      const screenshots = await journalManager.screenshotTicker('AAPL', 'set', TickerTimeframe.YR);

      expect(mockTimeFrameManager.getSequence).toHaveBeenCalledWith(TickerTimeframe.YR);
      expect(screenshots).toHaveLength(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenCalledTimes(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(1, TickerTimeframe.YR);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(2, TickerTimeframe.SMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(3, TickerTimeframe.TMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(4, TickerTimeframe.MN);
      expect(screenshots[0].file_name).toContain('_1_yr_set.png');
      expect(screenshots[0].timeframe).toBe('YR');
      expect(screenshots[1].file_name).toContain('_2_smn_set.png');
      expect(screenshots[1].timeframe).toBe('SMN');
      expect(screenshots[2].file_name).toContain('_3_tmn_set.png');
      expect(screenshots[2].timeframe).toBe('TMN');
      expect(screenshots[3].file_name).toContain('_4_mn_set.png');
      expect(screenshots[3].timeframe).toBe('MN');
    });

    it('should abort when screenshot fails', async () => {
      mockOsClient.screenshot = jest
        .fn()
        .mockResolvedValueOnce({ file_name: 'ok.png', full_path: '/ok.png', timeframe: 'TMN' as JournalTimeframe })
        .mockRejectedValue(new Error('Screenshot failed'));

      await expect(journalManager.screenshotTicker('AAPL', 'error', TickerTimeframe.TMN)).rejects.toThrow('Screenshot failed');
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenCalledTimes(2);
    });

    it('should skip screenshot when apply returns false and warn user', async () => {
      mockTimeFrameManager.applyTimeframe
        .mockReturnValueOnce(true)   // TMN
        .mockReturnValueOnce(false)  // MN (deactivated)
        .mockReturnValueOnce(true)   // WK
        .mockReturnValueOnce(true);  // DL

      const screenshots = await journalManager.screenshotTicker('AAPL', 'set', TickerTimeframe.TMN);

      expect(screenshots).toHaveLength(3);
      expect(mockOsClient.screenshot).toHaveBeenCalledTimes(3);
      expect(mockTimeFrameManager.getSequence).toHaveBeenCalledWith(TickerTimeframe.TMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenCalledTimes(4);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(1, TickerTimeframe.TMN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(2, TickerTimeframe.MN);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(3, TickerTimeframe.WK);
      expect(mockTimeFrameManager.applyTimeframe).toHaveBeenNthCalledWith(4, TickerTimeframe.DL);
      expect(Notifier.warn).toHaveBeenCalledWith(
        expect.stringContaining('MN')
      );
      expect(screenshots[0].file_name).toContain('_1_tmn_set.png');
      expect(screenshots[0].timeframe).toBe('TMN');
      expect(screenshots[1].file_name).toContain('_3_wk_set.png');
      expect(screenshots[1].timeframe).toBe('WK');
      expect(screenshots[2].file_name).toContain('_4_dl_set.png');
      expect(screenshots[2].timeframe).toBe('DL');
    });
  });

  describe('captureRegionScreenshot', () => {
    test('delegates to OsClient.screenshotRegion', async () => {
      const expected: ScreenshotResponse = {
        file_name: 'x.png',
        full_path: '/x.png',
        timeframe: 'DL' as JournalTimeframe,
      };
      (mockOsClient.screenshotRegion as jest.Mock).mockResolvedValue(expected);

      const result = await journalManager.captureRegionScreenshot('TCS', 'set');

      expect(mockOsClient.screenshotRegion).toHaveBeenCalledWith('TCS', 'set');
      expect(result).toBe(expected);
    });
  });

  describe('createReasonText', () => {
    it('should create formatted reason text with current timeframe', () => {
      const result = journalManager.createReasonText('HGS');

      expect(mockTimeFrameManager.getCurrentConfig).toHaveBeenCalledTimes(1);
      expect(result).toBe('TMN - HGS');
    });
  });

  describe('findRunningJournal', () => {
    it('should return the latest TAKEN/RUNNING journal for ticker', async () => {
      const mockJournals = [createMockJournalRecord({ id: 'ext-1' })];
      mockJournalClient.listJournals = jest.fn().mockResolvedValue({
        journals: mockJournals,
        metadata: { total: 1 },
      });

      const result = await journalManager.findRunningJournal('AAPL');

      expect(mockJournalClient.listJournals).toHaveBeenCalledWith(
        expect.objectContaining({
          ticker: 'AAPL',
          type: 'TAKEN',
          status: 'RUNNING',
        })
      );
      expect(result).toEqual(mockJournals[0]);
    });

    it('should return null when no running journal exists', async () => {
      mockJournalClient.listJournals = jest.fn().mockResolvedValue({
        journals: [],
        metadata: { total: 0 },
      });

      const result = await journalManager.findRunningJournal('AAPL');

      expect(result).toBeNull();
    });

    it('should throw when multiple running journals exist', async () => {
      const mockJournals = [
        createMockJournalRecord({ id: 'ext-1' }),
        createMockJournalRecord({ id: 'ext-2' }),
      ];
      mockJournalClient.listJournals = jest.fn().mockResolvedValue({
        journals: mockJournals,
        metadata: { total: 2 },
      });

      await expect(journalManager.findRunningJournal('AAPL')).rejects.toThrow('Multiple running journals');
    });
  });

  describe('addJournalImages', () => {
    it('should add each screenshot as an image to the journal', async () => {
      const screenshots: ScreenshotResponse[] = [
        { file_name: 'ss1.png', full_path: '/ss1.png', timeframe: 'TMN' as JournalTimeframe },
        { file_name: 'ss2.png', full_path: '/ss2.png', timeframe: 'MN' as JournalTimeframe },
      ];

      await journalManager.addJournalImages('ext-1', screenshots);

      expect(mockJournalClient.addJournalImage).toHaveBeenCalledTimes(2);
      expect(mockJournalClient.addJournalImage).toHaveBeenNthCalledWith(1, 'ext-1', {
        timeframe: 'TMN',
        file_name: 'ss1.png',
      });
    });
  });

  describe('addReasonTags', () => {
    it('should parse reason and add tags to the journal', async () => {
      await journalManager.addReasonTags('ext-1', 'HGS');

      expect(mockJournalClient.addJournalTag).toHaveBeenCalledWith('ext-1', {
        tag: 'HGS',
        type: 'REASON',
      });
    });

    it('should skip empty reason', async () => {
      await journalManager.addReasonTags('ext-1', '');

      expect(mockJournalClient.addJournalTag).not.toHaveBeenCalled();
    });
  });

  describe('listJournals', () => {
    it('should aggregate multi-page results in order using default page limit', async () => {
      const page1 = {
        journals: [
          createMockJournalRecord({ id: 'ext-1', ticker: 'AAPL' }),
          createMockJournalRecord({ id: 'ext-2', ticker: 'AAPL' }),
        ],
        metadata: { total: 5, offset: 0, limit: 100 },
      };
      const page2 = {
        journals: [
          createMockJournalRecord({ id: 'ext-3', ticker: 'AAPL' }),
          createMockJournalRecord({ id: 'ext-4', ticker: 'AAPL' }),
        ],
        metadata: { total: 5, offset: 100, limit: 100 },
      };
      const page3 = {
        journals: [createMockJournalRecord({ id: 'ext-5', ticker: 'AAPL' })],
        metadata: { total: 5, offset: 200, limit: 100 },
      };

      mockJournalClient.listJournals
        .mockResolvedValueOnce(page1)
        .mockResolvedValueOnce(page2)
        .mockResolvedValueOnce(page3);

      const result = await journalManager.listJournals({ ticker: 'AAPL' });

      expect(result).toHaveLength(5);
      expect(result.map((j) => j.id)).toEqual(['ext-1', 'ext-2', 'ext-3', 'ext-4', 'ext-5']);
      expect(mockJournalClient.listJournals).toHaveBeenCalledTimes(3);
      expect(mockJournalClient.listJournals).toHaveBeenNthCalledWith(1, {
        ticker: 'AAPL',
        offset: 0,
        limit: 100,
      });
      expect(mockJournalClient.listJournals).toHaveBeenNthCalledWith(2, {
        ticker: 'AAPL',
        offset: 100,
        limit: 100,
      });
      expect(mockJournalClient.listJournals).toHaveBeenNthCalledWith(3, {
        ticker: 'AAPL',
        offset: 200,
        limit: 100,
      });
    });

    it('should pass query filters through to each page request', async () => {
      mockJournalClient.listJournals.mockResolvedValue({
        journals: [createMockJournalRecord()],
        metadata: { total: 1, offset: 0, limit: 100 },
      });

      await journalManager.listJournals({
        ticker: 'TSLA',
        type: 'TAKEN',
        status: 'RUNNING',
        'sort-by': 'created_at',
        'sort-order': 'desc',
      });

      expect(mockJournalClient.listJournals).toHaveBeenCalledWith({
        ticker: 'TSLA',
        type: 'TAKEN',
        status: 'RUNNING',
        'sort-by': 'created_at',
        'sort-order': 'desc',
        offset: 0,
        limit: 100,
      });
    });

    it('should return empty array when total is 0', async () => {
      mockJournalClient.listJournals.mockResolvedValue({
        journals: [],
        metadata: { total: 0, offset: 0, limit: 100 },
      });

      const result = await journalManager.listJournals({ ticker: 'EMPTY' });

      expect(result).toEqual([]);
      expect(mockJournalClient.listJournals).toHaveBeenCalledTimes(1);
    });

    it('should propagate client errors', async () => {
      mockJournalClient.listJournals.mockRejectedValue(new Error('API down'));

      await expect(journalManager.listJournals({ ticker: 'AAPL' })).rejects.toThrow('API down');
    });
  });

  describe('updateJournalStatus', () => {
    it('should patch journal status with SUCCESS', async () => {
      await journalManager.updateJournalStatus('ext-1', 'SUCCESS' as JournalResultStatus);

      expect(mockJournalClient.updateJournalStatus).toHaveBeenCalledWith('ext-1', { status: 'SUCCESS' });
    });
  });
});
