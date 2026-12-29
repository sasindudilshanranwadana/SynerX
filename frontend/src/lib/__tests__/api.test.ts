import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getSessionMock = vi.hoisted(() => vi.fn());
const signOutMock = vi.hoisted(() => vi.fn());

vi.mock('../supabase', () => ({
  supabase: {
    auth: {
      getSession: getSessionMock,
      signOut: signOutMock,
    },
  },
}));

vi.mock('../database', () => ({
  getAllVideos: vi.fn(),
  getAllTrackingResults: vi.fn(),
  getAllVehicleCounts: vi.fn(),
  insertVideo: vi.fn(),
  updateVideo: vi.fn(),
  getOverallAnalytics: vi.fn(),
  insertTrackingResults: vi.fn(),
  insertVehicleCounts: vi.fn(),
  insertProcessingJob: vi.fn(),
  updateProcessingJob: vi.fn(),
  getAllProcessingJobs: vi.fn(),
  getProcessingJobsByStatus: vi.fn(),
}));

vi.mock('../r2Upload', () => ({
  uploadVideoToR2: vi.fn(),
  generateJobId: vi.fn(),
}));

vi.mock('../websocketClient', () => ({
  wsClient: {},
}));

import { fetchJSON, resolveApiUrl } from '../api';

describe('resolveApiUrl and fetchJSON confinement', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getSessionMock.mockResolvedValue({ data: { session: { access_token: 'test-jwt' } }, error: null });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves relative routes under dev /api base without rewriting queries and permits encoded filenames including @', () => {
    expect(resolveApiUrl('/storage/info', '/api')).toBe('/api/storage/info');
    expect(resolveApiUrl('jobs/shutdown', '/api')).toBe('/api/jobs/shutdown');
    expect(resolveApiUrl('/data/tracking/filter?date_from=2025-01-01&q=a%20b', '/api')).toBe(
      '/api/data/tracking/filter?date_from=2025-01-01&q=a%20b'
    );
    expect(resolveApiUrl('/storage/video/cam%40north%20(1).mp4/signed?expires_in=300', '/api')).toBe(
      '/api/storage/video/cam%40north%20(1).mp4/signed?expires_in=300'
    );
    expect(resolveApiUrl('/storage/video/cam@north.mp4/signed', '/api')).toBe(
      '/api/storage/video/cam@north.mp4/signed'
    );
    expect(resolveApiUrl('/custom-endpoint/ping', '/api')).toBe('/api/custom-endpoint/ping');
  });

  it('permits same-origin absolute URLs within the configured base path and rejects boundary escapes', () => {
    expect(resolveApiUrl('/storage/info', 'https://api.example.com')).toBe('https://api.example.com/storage/info');
    expect(resolveApiUrl('https://api.example.com/storage/info?a=1%202', 'https://api.example.com')).toBe(
      'https://api.example.com/storage/info?a=1%202'
    );
    expect(resolveApiUrl('https://api.example.com/v1/data/videos/42', 'https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/data/videos/42'
    );
    expect(resolveApiUrl(`${window.location.origin}/api/storage/info`, '/api')).toBe('/api/storage/info');

    expect(() => resolveApiUrl('https://api.example.com/v1-other/data', 'https://api.example.com/v1')).toThrow();
    expect(() => resolveApiUrl('https://api.example.com/other/data', 'https://api.example.com/v1')).toThrow();
    expect(() => resolveApiUrl(`${window.location.origin}/api-other/info`, '/api')).toThrow();
    expect(() => resolveApiUrl(`${window.location.origin}/other/info`, '/api')).toThrow();
  });

  it('rejects cross-origin, protocol-relative, credentialed, malformed, and traversal URLs', () => {
    const blocked = [
      '',
      '   ',
      'https://other.example/storage/info',
      'http://127.0.0.1:9999/storage/info',
      'https://user:pass@api.example.com/storage/info',
      'javascript:alert(1)',
      '//other.example/storage/info',
      '/storage/../admin',
      '/storage/%2e%2e/admin',
      '/storage/foo%2fbar',
      '/storage\\info',
      'https://api.example.com/v1/../admin',
    ];
    for (const candidate of blocked) {
      expect(() => resolveApiUrl(candidate, 'https://api.example.com/v1'), candidate).toThrow();
    }
  });

  it('sends authenticated requests to confined URLs and blocks fetch before sending on disallowed URLs', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: async () => JSON.stringify({ status: 'ok' }),
    });

    const data = await fetchJSON('/storage/info', undefined, false);
    expect(data).toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe('/api/storage/info');
    expect((calledInit.headers as Headers).get('Authorization')).toBe('Bearer test-jwt');

    fetchMock.mockClear();
    await expect(fetchJSON('https://other.example/storage/info', undefined, false)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
