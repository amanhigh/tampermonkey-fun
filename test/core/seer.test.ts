jest.mock('../../src/core/factory', () => ({
  Factory: { app: { seer: jest.fn() } },
}));

import { Factory } from '../../src/core/factory';
import { RunSeer, SeerApp } from '../../src/core/seer';
import { ISearchHandler } from '../../src/handler/integrations/search';
import { ISeerHandler } from '../../src/handler/integrations/seer';
import { SearchProvider } from '../../src/models/integrations/search';

/** Origin of the Seerr detail pages. */
const SEERR_ORIGIN = 'http://seerr.media.lan';

/** Origin of the Airtel Xstream search pages. */
const AIRTEL_ORIGIN = 'https://www.airtelxstream.in';

/** Origin of the Tata Play Binge search pages. */
const BINGE_ORIGIN = 'https://www.tataplaybinge.com';

/** Origin of the YouTube search pages. */
const YOUTUBE_ORIGIN = 'https://www.youtube.com';

/** Origin unrelated to the userscript. */
const FOREIGN_ORIGIN = 'https://example.test';

/** Pre-existing page error hooks that Seer must leave untouched. */
const pageOnError = jest.fn();
const pageOnUnhandledRejection = jest.fn();
const pageAddEventListener = jest.fn();

/** Window stand-in carrying the origin the app dispatches on and page error hooks. */
const page = {
  location: { origin: SEERR_ORIGIN },
  onerror: pageOnError,
  onunhandledrejection: pageOnUnhandledRejection,
  addEventListener: pageAddEventListener,
};

/** Install the page double for the duration of the suite. */
function installPage(): void {
  (globalThis as unknown as Record<string, unknown>).window = page;
}

/** Publish the origin the app must dispatch on. */
function visit(origin: string): void {
  page.location.origin = origin;
}

/** Assert that Seer neither replaced nor added global error/rejection hooks. */
function expectPageErrorHooksUntouched(): void {
  expect(page.onerror).toBe(pageOnError);
  expect(page.onunhandledrejection).toBe(pageOnUnhandledRejection);
  expect(pageAddEventListener).not.toHaveBeenCalledWith('error', expect.any(Function));
  expect(pageAddEventListener).not.toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
}

describe('SeerApp startup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not start the app when the module is only imported', () => {
    expect(Factory.app.seer).not.toHaveBeenCalled();
  });
});

describe('SeerApp', () => {
  let seerHandler: jest.Mocked<ISeerHandler>;
  let searchHandler: jest.Mocked<ISearchHandler>;
  let app: SeerApp;

  beforeEach(() => {
    jest.clearAllMocks();
    visit(SEERR_ORIGIN);
    installPage();

    seerHandler = { initialize: jest.fn() };
    searchHandler = { search: jest.fn() };
    app = new SeerApp(seerHandler, searchHandler);
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).window;
  });

  it('initializes the Seerr handler on the Seerr origin', () => {
    app.initialize();

    expect(seerHandler.initialize).toHaveBeenCalledTimes(1);
    expect(searchHandler.search).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it('arms the Airtel search handler on the Airtel origin even though that panel button is disabled', () => {
    visit(AIRTEL_ORIGIN);

    app.initialize();

    expect(searchHandler.search).toHaveBeenCalledTimes(1);
    expect(searchHandler.search).toHaveBeenCalledWith(SearchProvider.XSTREAM);
    expect(seerHandler.initialize).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it('arms the Binge search handler on the Binge origin', () => {
    visit(BINGE_ORIGIN);

    app.initialize();

    expect(searchHandler.search).toHaveBeenCalledTimes(1);
    expect(searchHandler.search).toHaveBeenCalledWith(SearchProvider.BINGE);
    expect(seerHandler.initialize).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it('initializes neither handler on the YouTube origin', () => {
    visit(YOUTUBE_ORIGIN);

    app.initialize();

    expect(seerHandler.initialize).not.toHaveBeenCalled();
    expect(searchHandler.search).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it('initializes neither handler on an unrelated origin', () => {
    visit(FOREIGN_ORIGIN);

    app.initialize();

    expect(seerHandler.initialize).not.toHaveBeenCalled();
    expect(searchHandler.search).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it.each([
    ['the Seerr origin with a port', `${SEERR_ORIGIN}:8448`],
    ['the Airtel origin with a port', `${AIRTEL_ORIGIN}:8448`],
    ['the Binge origin with a port', `${BINGE_ORIGIN}:8448`],
  ])('selects the handler by exact origin only, not %s', (_case: string, origin: string) => {
    visit(origin);
    app.initialize();

    expect(seerHandler.initialize).not.toHaveBeenCalled();
    expect(searchHandler.search).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });

  it('does not start the app when only constructed', () => {
    expect(Factory.app.seer).not.toHaveBeenCalled();
    expectPageErrorHooksUntouched();
  });
});

describe('RunSeer', () => {
  const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    infoSpy.mockRestore();
  });

  it('initializes the factory app', () => {
    const app = { initialize: jest.fn() };
    (Factory.app.seer as jest.Mock).mockReturnValue(app);

    RunSeer();

    expect(infoSpy).toHaveBeenCalledWith('Seer started');
    expect(Factory.app.seer).toHaveBeenCalledTimes(1);
    expect(app.initialize).toHaveBeenCalledTimes(1);
  });
});
