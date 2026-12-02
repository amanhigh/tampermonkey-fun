import { ISeerClient } from '../../src/client/integrations/seer';
import { ISearchManager, SearchManager } from '../../src/manager/integrations/search';
import { ApiError } from '../../src/models/shared/api_error';
import { SearchProvider } from '../../src/models/integrations/search';

/** Detail route used by the search-url tests. */
const MOVIE_ROUTE = '/movie/603';

/** Airtel Xstream origin shared by every expectation. */
const AIRTEL = 'https://www.airtelxstream.in';

/** Tata Play Binge origin shared by every expectation. */
const BINGE = 'https://www.tataplaybinge.com';

/** Fragment marker every opened Airtel Xstream search url carries; detail destinations never carry it. */
const MARKER = '#seer-auto';

/** Query marker every opened Binge search url carries; Binge reads a fragment as search text. */
const BINGE_MARKER = 'seer-auto=1';

/** YouTube results page every resolved YouTube search url starts with. */
const YOUTUBE = 'https://www.youtube.com/results?search_query=';

/** Verified grid result destination of the fixture title. */
const AVATAR_URL = `${AIRTEL}/movies/avatar/HOTSTAR_DTH_MOVIE_3617`;

/** Verified hero result destination of the fixture title. */
const HALO_URL = `${AIRTEL}/tv-shows/halo/HOTSTAR_DTH_TVSHOW_1971308176`;

/** Verified Binge movie result destination of the fixture title. */
const BINGE_AVATAR_URL = `${BINGE}/watch/movies/avatar/3617`;

/** Live Chaupal listing of the fixture title, which must win over the Zee5 listing. */
const MAURH_CHAUPAL_URL = `${BINGE}/watch/movies/maurh/3841544`;

/** Live Zee5 listing of the fixture title, which loses to the Chaupal listing. */
const MAURH_ZEE5_URL = `${BINGE}/watch/movies/maurh/2654494`;

/** Element stand-in covering the DOM surface read by the result matcher. */
class FakeNode {
  parentElement: FakeNode | null = null;
  readonly children: FakeNode[] = [];

  constructor(
    private readonly attributes: Record<string, string> = {},
    private readonly className = '',
    readonly textContent = ''
  ) {}

  /** Read a rendered attribute, mirroring the DOM api. */
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  /** Append a child and link it back to this node. */
  append(child: FakeNode): this {
    child.parentElement = this;
    this.children.push(child);
    return this;
  }

  /** Match a single class selector, or the channel logo image, against the direct children. */
  querySelector(selector: string): FakeNode | null {
    if (selector === '.card-provider-logo img[alt]') {
      const logo = this.children.find((child) => child.className === 'card-provider-logo');
      return logo?.children.find((child) => child.getAttribute('alt') !== null) ?? null;
    }
    const name = selector.match(/\.([\w-]+)/)?.[1] ?? selector;
    return this.children.find((child) => child.className === name) ?? null;
  }
}

/** Search result container stand-in answering the grid, hero and listing selectors. */
class FakeResultRoot {
  constructor(
    private readonly grid: FakeNode[] = [],
    private readonly hero: FakeNode[] = [],
    private readonly listing: FakeNode[] = []
  ) {}

  /** Answer a combined selector list by collecting every matching fixture group. */
  querySelectorAll(selector: string): FakeNode[] {
    return [
      ...(selector.includes('cs-grid-tile') ? this.grid : []),
      ...(selector.includes('hero-banner') ? this.hero : []),
      ...(selector.includes('listing-block') ? this.listing : []),
    ];
  }
}

/** Grid tile anchor carrying its rendered title node. */
function gridAnchor(href: string, title?: string): FakeNode {
  const anchor = new FakeNode({ href });
  if (title !== undefined) {
    anchor.append(new FakeNode({}, 'cs-grid-tile-title', title));
  }
  return anchor;
}

/** Grid tile anchor labelled only through aria-label. */
function labelledAnchor(href: string, label: string): FakeNode {
  return new FakeNode({ href, 'aria-label': label });
}

/** Hero banner anchor whose wrapper carries the sibling title node. */
function heroAnchor(href: string, title?: string): FakeNode {
  const wrapper = new FakeNode();
  const anchor = new FakeNode({ href }, 'hero-banner');
  wrapper.append(anchor);
  if (title !== undefined) {
    wrapper.append(new FakeNode({}, 'hero-title', title));
  }
  return anchor;
}

/** Binge listing anchor whose poster alt text labels the result and logo alt text names its channel. */
function bingeAnchor(href: string, alt?: string, logoAlt?: string): FakeNode {
  const anchor = new FakeNode({ href });
  if (alt !== undefined) {
    anchor.append(new FakeNode({ alt }, 'card-image'));
  }
  if (logoAlt !== undefined) {
    const logo = new FakeNode({}, 'card-provider-logo');
    logo.append(new FakeNode({ alt: logoAlt }));
    anchor.append(logo);
  }
  return anchor;
}

/** Run the Xstream matcher against a stand-in root. */
function match(root: FakeResultRoot | FakeNode, title: string): string | undefined {
  return manager.findMatch(SearchProvider.XSTREAM, root as unknown as ParentNode, title);
}

/** Run the Binge matcher against a stand-in root. */
function bingeMatch(root: FakeResultRoot | FakeNode, title: string): string | undefined {
  return manager.findMatch(SearchProvider.BINGE, root as unknown as ParentNode, title);
}

/** Ordering cases of the two live Maurh listings: the Chaupal destination must win either way. */
const MAURH_ORDERING: Array<[string, Array<[string, string]>]> = [
  [
    'before Zee5',
    [
      [MAURH_CHAUPAL_URL, 'Chaupal'],
      [MAURH_ZEE5_URL, 'Zee5'],
    ],
  ],
  [
    'after Zee5',
    [
      [MAURH_ZEE5_URL, 'Zee5'],
      [MAURH_CHAUPAL_URL, 'Chaupal'],
    ],
  ],
];

/** Settings that distinguish the provider search urls under test. */
interface UrlCase {
  /** Provider whose search url is resolved. */
  readonly provider: SearchProvider;
  /** Origin every expectation of this provider carries. */
  readonly origin: string;
  /** Search route every expectation of this provider carries. */
  readonly path: string;
  /** Query key carrying the searched title. */
  readonly queryKey: string;
  /** Encoded title suffix appended to every searched title. */
  readonly titleSuffix: string;
  /** Explicit marker suffix every opened search url of this provider carries. */
  readonly suffix: string;
}

/** Provider search urls sharing the one title resolution and build path. */
const URL_CASES: UrlCase[] = [
  { provider: SearchProvider.XSTREAM, origin: AIRTEL, path: '/search', queryKey: 'q', titleSuffix: '', suffix: MARKER },
  {
    provider: SearchProvider.BINGE,
    origin: BINGE,
    path: '/search',
    queryKey: 'q',
    titleSuffix: '',
    suffix: `&${BINGE_MARKER}`,
  },
  {
    provider: SearchProvider.YOUTUBE,
    origin: 'https://www.youtube.com',
    path: '/results',
    queryKey: 'search_query',
    titleSuffix: '+Full+Movie',
    suffix: '',
  },
];

/** Every provider search url of one title, built literally from the case instead of the registry. */
function searchUrl(urlCase: UrlCase, encodedTitle: string): string {
  return `${urlCase.origin}${urlCase.path}?${urlCase.queryKey}=${encodedTitle}${urlCase.titleSuffix}${urlCase.suffix}`;
}

let manager: ISearchManager;
let client: jest.Mocked<ISeerClient>;

beforeEach(() => {
  client = {
    getBaseUrl: jest.fn().mockReturnValue('http://seerr.media.lan/api/v1'),
    getDeleteTarget: jest.fn(),
    getSearchTitle: jest.fn().mockResolvedValue('Dune'),
    deleteFiles: jest.fn().mockResolvedValue(undefined),
    deleteRequest: jest.fn().mockResolvedValue(undefined),
    deleteMedia: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<ISeerClient>;

  manager = new SearchManager(client);
});

describe('SearchManager', () => {
  describe.each(URL_CASES)('getUrl on $provider', (urlCase: UrlCase) => {
    it('builds the search url from the movie title of the canonical route', async () => {
      client.getSearchTitle.mockResolvedValue('Dune');

      await expect(manager.getUrl(urlCase.provider, '/movie/603/')).resolves.toBe(searchUrl(urlCase, 'Dune'));

      expect(client.getSearchTitle).toHaveBeenCalledWith('/movie/603');
    });

    it('canonicalizes a nested season route before resolving the title', async () => {
      client.getSearchTitle.mockResolvedValue('Shogun');

      await expect(manager.getUrl(urlCase.provider, '/tv/1399/season/2')).resolves.toBe(
        searchUrl(urlCase, 'Shogun')
      );

      expect(client.getSearchTitle).toHaveBeenCalledWith('/tv/1399');
    });

    it.each([
      ['punctuation and ampersands', 'Dune: Part Two & More', 'Dune%3A+Part+Two+%26+More'],
      ['non latin text', 'நாயகன்', '%E0%AE%A8%E0%AE%BE%E0%AE%AF%E0%AE%95%E0%AE%A9%E0%AF%8D'],
    ])('keeps the query fully encoded for %s', async (_case: string, title: string, encoded: string) => {
      client.getSearchTitle.mockResolvedValue(title);

      await expect(manager.getUrl(urlCase.provider, '/movie/603')).resolves.toBe(searchUrl(urlCase, encoded));
    });

    it.each(['/discover', '/movie/0', 'movie/603'])(
      'rejects the unsupported route %s before any API call',
      async (pathname: string) => {
        await expect(manager.getUrl(urlCase.provider, pathname)).rejects.toThrow(
          `Unsupported Seer route: ${pathname}`
        );

        expect(client.getSearchTitle).not.toHaveBeenCalled();
      }
    );

    it('deletes nothing while resolving the search url', async () => {
      client.getSearchTitle.mockResolvedValue('Dune');

      await manager.getUrl(urlCase.provider, MOVIE_ROUTE);

      expect(client.deleteFiles).not.toHaveBeenCalled();
      expect(client.deleteRequest).not.toHaveBeenCalled();
      expect(client.deleteMedia).not.toHaveBeenCalled();
    });

    it('propagates a title resolution failure unchanged', async () => {
      client.getSearchTitle.mockRejectedValue(new ApiError(500, 'Server Error'));

      await expect(manager.getUrl(urlCase.provider, MOVIE_ROUTE)).rejects.toMatchObject({ status: 500 });
    });
  });

  describe('getUrl for YouTube', () => {
    it('searches the full movie of the resolved title', async () => {
      client.getSearchTitle.mockResolvedValue('Rang Ishqay Da');

      await expect(manager.getUrl(SearchProvider.YOUTUBE, MOVIE_ROUTE)).resolves.toBe(
        `${YOUTUBE}Rang+Ishqay+Da+Full+Movie`
      );
    });
  });

  describe('findMatch on Airtel Xstream', () => {
    it('returns the single grid result whose rendered title matches exactly', () => {
      const root = new FakeResultRoot([
        gridAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617', 'Avatar'),
        gridAnchor('/movies/dune/HOTSTAR_DTH_MOVIE_9', 'Dune'),
      ]);

      expect(match(root, 'Avatar')).toBe(AVATAR_URL);
    });

    it('returns the hero result matched through its sibling title', () => {
      const root = new FakeResultRoot([], [heroAnchor('/tv-shows/halo/HOTSTAR_DTH_TVSHOW_1971308176', 'Halo')]);

      expect(match(root, 'Halo')).toBe(HALO_URL);
    });

    it('falls back to the aria-label of a grid result link', () => {
      const root = new FakeResultRoot([labelledAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617', 'Avatar')]);

      expect(match(root, 'Avatar')).toBe(AVATAR_URL);
    });

    it('matches the full decoded slug when the rendered title differs', () => {
      const root = new FakeResultRoot([
        gridAnchor('/tv-shows/halo/HOTSTAR_DTH_TVSHOW_1971308176', 'Halo: The Series'),
      ]);

      expect(match(root, 'Halo')).toBe(HALO_URL);
    });

    it('matches a percent encoded slug after decoding it', () => {
      const root = new FakeResultRoot([gridAnchor('/movies/la%20casa/HOTSTAR_DTH_MOVIE_7', 'Other')]);

      expect(match(root, 'La Casa')).toBe(`${AIRTEL}/movies/la%20casa/HOTSTAR_DTH_MOVIE_7`);
    });

    it('ignores accents, case and punctuation on both sides of the comparison', () => {
      const root = new FakeResultRoot([
        gridAnchor('/movies/amelie/HOTSTAR_DTH_MOVIE_5', 'AMÉLIE!'),
        heroAnchor('/tv-shows/andor/HOTSTAR_DTH_TVSHOW_6', 'Andor & Friends'),
      ]);

      expect(match(root, 'amelie')).toBe(`${AIRTEL}/movies/amelie/HOTSTAR_DTH_MOVIE_5`);
      expect(match(root, 'Andor and Friends')).toBe(`${AIRTEL}/tv-shows/andor/HOTSTAR_DTH_TVSHOW_6`);
    });

    it('keeps non latin letters and digits while comparing', () => {
      const root = new FakeResultRoot([gridAnchor('/movies/nayakan/HOTSTAR_DTH_MOVIE_4', 'நாயகன் 2')]);

      expect(match(root, 'நாயகன் 2')).toBe(`${AIRTEL}/movies/nayakan/HOTSTAR_DTH_MOVIE_4`);
    });

    it.each([
      ['a longer title', 'Avatar', 'Avatar 2', '/movies/avatar2/HOTSTAR_DTH_MOVIE_11'],
      ['a longer slug', 'Avatar', 'Other', '/movies/avatar-2/HOTSTAR_DTH_MOVIE_11'],
      ['a shorter title', 'Avatar', 'Ava', '/movies/ava/HOTSTAR_DTH_MOVIE_3617'],
      ['a partial slug', 'Avat', 'Other', '/movies/avatar/HOTSTAR_DTH_MOVIE_3617'],
    ])('rejects %s instead of matching a substring', (_case: string, title: string, label: string, href: string) => {
      const root = new FakeResultRoot([gridAnchor(href, label)]);

      expect(match(root, title)).toBeUndefined();
    });

    it('collapses results that resolve to the same destination path', () => {
      const root = new FakeResultRoot([
        gridAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617?utm=grid', 'Avatar'),
        heroAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617#hero', 'Avatar'),
      ]);

      expect(match(root, 'Avatar')).toBe(AVATAR_URL);
    });

    it('returns undefined when several distinct destinations match', () => {
      const root = new FakeResultRoot(
        [gridAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617', 'Avatar')],
        [heroAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_9999', 'Avatar')]
      );

      expect(match(root, 'Avatar')).toBeUndefined();
    });

    it('returns undefined when nothing matches', () => {
      const root = new FakeResultRoot([gridAnchor('/movies/dune/HOTSTAR_DTH_MOVIE_9', 'Dune')], []);

      expect(match(root, 'Avatar')).toBeUndefined();
    });

    it('returns undefined for an empty title without reading the results', () => {
      const root = new FakeResultRoot([gridAnchor('/movies/avatar/HOTSTAR_DTH_MOVIE_3617', 'Avatar')]);

      expect(match(root, '  ')).toBeUndefined();
    });

    it.each([
      ['an insecure origin', 'http://www.airtelxstream.in/movies/avatar/HOTSTAR_DTH_MOVIE_3617'],
      ['a foreign origin', 'https://www.airtelxstream.in.evil.test/movies/avatar/HOTSTAR_DTH_MOVIE_3617'],
      ['a non https scheme', 'javascript:alert(1)'],
      ['credentials', 'https://user:pass@www.airtelxstream.in/movies/avatar/HOTSTAR_DTH_MOVIE_3617'],
      ['malformed percent encoding', 'https://www.airtelxstream.in/movies/avatar%2/HOTSTAR_DTH_MOVIE_3617'],
      ['a search path', 'https://www.airtelxstream.in/search?q=Avatar'],
      ['a missing media id', 'https://www.airtelxstream.in/movies/avatar'],
      ['an extra path segment', 'https://www.airtelxstream.in/movies/avatar/HOTSTAR_DTH_MOVIE_3617/trailer'],
      ['an unverified media type', 'https://www.airtelxstream.in/shows/avatar/HOTSTAR_DTH_MOVIE_3617'],
      ['an empty href', ''],
    ])('rejects %s', (_case: string, href: string) => {
      const root = new FakeResultRoot([gridAnchor(href, 'Avatar')]);

      expect(match(root, 'Avatar')).toBeUndefined();
    });
  });

  describe('findMatch on Tata Play Binge', () => {
    it('returns the single result whose poster alt text matches exactly', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/catalog-entry/3617', 'Avatar'),
        bingeAnchor('/watch/movies/dune/9', 'Dune'),
      ]);

      expect(bingeMatch(root, 'Avatar')).toBe(`${BINGE}/watch/movies/catalog-entry/3617`);
    });

    it('matches the full decoded slug when the poster alt text differs', () => {
      const root = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/avatar/3617', 'Avatar: The Way')]);

      expect(bingeMatch(root, 'Avatar')).toBe(BINGE_AVATAR_URL);
    });

    it('matches a percent encoded slug after decoding it', () => {
      const root = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/la%20casa/7', 'Other')]);

      expect(bingeMatch(root, 'La Casa')).toBe(`${BINGE}/watch/movies/la%20casa/7`);
    });

    it('ignores accents, case and punctuation on both sides of the comparison', () => {
      const root = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/amelie/5', 'AMÉLIE!')]);

      expect(bingeMatch(root, 'amelie')).toBe(`${BINGE}/watch/movies/amelie/5`);
    });

    it('reads the poster alt text and never the provider logo alt text', () => {
      const matched = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/avatar/3617', 'Avatar', 'Netflix')]);
      const logoOnly = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/other/5', 'Other', 'Avatar')]);

      expect(bingeMatch(matched, 'Avatar')).toBe(BINGE_AVATAR_URL);
      expect(bingeMatch(logoOnly, 'Avatar')).toBeUndefined();
    });

    it.each(MAURH_ORDERING)(
      'prefers the Chaupal destination when it is listed %s',
      (_case: string, entries: Array<[string, string]>) => {
        const root = new FakeResultRoot(
          [],
          [],
          entries.map(([href, channel]) => bingeAnchor(href, 'Maurh', channel))
        );

        expect(bingeMatch(root, 'Maurh')).toBe(MAURH_CHAUPAL_URL);
      }
    );

    it('compares the channel logo label trimmed and case-insensitively', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/maurh/222', 'Maurh', '  chAuPaL '),
        bingeAnchor('/watch/movies/maurh/111', 'Maurh', 'Zee5'),
      ]);

      expect(bingeMatch(root, 'Maurh')).toBe(`${BINGE}/watch/movies/maurh/222`);
    });

    it('returns undefined when several Chaupal destinations match', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/maurh/222', 'Maurh', 'Chaupal'),
        bingeAnchor('/watch/movies/maurh/333', 'Maurh', 'Chaupal'),
      ]);

      expect(bingeMatch(root, 'Maurh')).toBeUndefined();
    });

    it('ignores a Chaupal logo on a result that does not match the title', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/dune/9', 'Dune', 'Chaupal'),
        bingeAnchor('/watch/movies/avatar/3617', 'Avatar', 'Netflix'),
      ]);

      expect(bingeMatch(root, 'Avatar')).toBe(BINGE_AVATAR_URL);
    });

    it.each([
      ['an insecure origin', 'http://www.tataplaybinge.com/watch/movies/avatar/222'],
      ['a foreign origin', 'https://www.tataplaybinge.com.evil.test/watch/movies/avatar/222'],
    ])('ignores a Chaupal logo on a result with %s', (_case: string, href: string) => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor(href, 'Avatar', 'Chaupal'),
        bingeAnchor('/watch/movies/avatar/3617', 'Avatar', 'Netflix'),
      ]);

      expect(bingeMatch(root, 'Avatar')).toBe(BINGE_AVATAR_URL);
    });

    it('collapses duplicate Chaupal destinations before requiring uniqueness', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/maurh/222', 'Maurh', 'Chaupal'),
        bingeAnchor('/watch/movies/maurh/222?utm=grid', 'Maurh', 'Chaupal'),
        bingeAnchor('/watch/movies/maurh/111', 'Maurh', 'Zee5'),
      ]);

      expect(bingeMatch(root, 'Maurh')).toBe(`${BINGE}/watch/movies/maurh/222`);
    });

    it.each(['movies', 'shows', 'series'])('accepts the verified %s detail route', (kind: string) => {
      const root = new FakeResultRoot([], [], [bingeAnchor(`/watch/${kind}/avatar/3617`, 'Avatar')]);

      expect(bingeMatch(root, 'Avatar')).toBe(`${BINGE}/watch/${kind}/avatar/3617`);
    });

    it('collapses the same destination carrying query, hash or trailing slash', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/avatar/3617?utm=grid', 'Avatar'),
        bingeAnchor('/watch/movies/avatar/3617#hero', 'Avatar'),
        bingeAnchor('/watch/movies/avatar/3617/', 'Avatar'),
      ]);

      expect(bingeMatch(root, 'Avatar')).toBe(BINGE_AVATAR_URL);
    });

    it('returns undefined when the same slug resolves to two distinct ids', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/yaaran-diyan-poun-baaran/4176001', 'Yaaran Diyan Poun Baaran'),
        bingeAnchor('/watch/movies/yaaran-diyan-poun-baaran/3536543', 'Yaaran Diyan Poun Baaran'),
      ]);

      expect(bingeMatch(root, 'Yaaran Diyan Poun Baaran')).toBeUndefined();
    });

    it('returns undefined when several distinct destinations match', () => {
      const root = new FakeResultRoot([], [], [
        bingeAnchor('/watch/movies/avatar/3617', 'Avatar'),
        bingeAnchor('/watch/shows/avatar/9999', 'Avatar'),
      ]);

      expect(bingeMatch(root, 'Avatar')).toBeUndefined();
    });

    it.each([
      ['a longer title', 'Avatar', 'Avatar 2', '/watch/movies/avatar2/11'],
      ['a longer slug', 'Avatar', 'Other', '/watch/movies/avatar-2/11'],
      ['a shorter title', 'Avatar', 'Ava', '/watch/movies/ava/3617'],
      ['a partial slug', 'Avat', 'Other', '/watch/movies/avatar/3617'],
    ])('rejects %s instead of matching a substring', (_case: string, title: string, alt: string, href: string) => {
      const root = new FakeResultRoot([], [], [bingeAnchor(href, alt)]);

      expect(bingeMatch(root, title)).toBeUndefined();
    });

    it('returns undefined when nothing matches', () => {
      const root = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/dune/9', 'Dune')]);

      expect(bingeMatch(root, 'Avatar')).toBeUndefined();
    });

    it('returns undefined for an empty title without reading the results', () => {
      const root = new FakeResultRoot([], [], [bingeAnchor('/watch/movies/avatar/3617', 'Avatar')]);

      expect(bingeMatch(root, '  ')).toBeUndefined();
    });

    it.each([
      ['an insecure origin', 'http://www.tataplaybinge.com/watch/movies/avatar/3617'],
      ['a foreign origin', 'https://www.tataplaybinge.com.evil.test/watch/movies/avatar/3617'],
      ['a non https scheme', 'javascript:alert(1)'],
      ['credentials', 'https://user:pass@www.tataplaybinge.com/watch/movies/avatar/3617'],
      ['malformed percent encoding', 'https://www.tataplaybinge.com/watch/movies/avatar%2/3617'],
      ['a search path', 'https://www.tataplaybinge.com/search?q=Avatar'],
      ['a missing media id', 'https://www.tataplaybinge.com/watch/movies/avatar'],
      ['a non numeric media id', 'https://www.tataplaybinge.com/watch/movies/avatar/abc'],
      ['a zero media id', 'https://www.tataplaybinge.com/watch/movies/avatar/0'],
      ['an extra path segment', 'https://www.tataplaybinge.com/watch/movies/avatar/3617/trailer'],
      ['an unverified media type', 'https://www.tataplaybinge.com/watch/tv-shows/avatar/3617'],
      ['an empty href', ''],
    ])('rejects %s', (_case: string, href: string) => {
      const root = new FakeResultRoot([], [], [bingeAnchor(href, 'Avatar')]);

      expect(bingeMatch(root, 'Avatar')).toBeUndefined();
    });
  });
});
