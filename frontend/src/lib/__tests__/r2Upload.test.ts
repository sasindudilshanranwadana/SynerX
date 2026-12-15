import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  on: vi.fn(),
  done: vi.fn(),
  client: {},
}));
vi.mock('@aws-sdk/lib-storage', () => ({
  Upload: class {
    constructor(options: unknown) { mocks.upload(options); }
    on = mocks.on;
    done = mocks.done;
  },
}));
vi.mock('../r2Config', () => ({ s3Client: mocks.client, R2_BUCKET_NAME: 'test-bucket' }));

import { uploadVideoToR2 } from '../r2Upload';

describe('R2 multipart upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.done.mockResolvedValue({});
  });

  it('uploads through SDK v3 and reports progress with the existing public URL', async () => {
    const file = new File(['video'], 'traffic.mp4', { type: 'video/mp4' });
    const progress = vi.fn();
    const result = await uploadVideoToR2(file, progress);
    expect(mocks.upload).toHaveBeenCalledWith(expect.objectContaining({
      client: mocks.client,
      params: expect.objectContaining({ Bucket: 'test-bucket', Body: file, ContentType: 'video/mp4' }),
      partSize: 5 * 1024 * 1024,
      queueSize: 4,
    }));
    mocks.on.mock.calls[0][1]({ loaded: 2, total: 4 });
    expect(progress).toHaveBeenCalledWith({ loaded: 2, total: 4, percentage: 50 });
    expect(mocks.done).toHaveBeenCalledOnce();
    expect(result.success).toBe(true);
    expect(result.key).toMatch(/^traffic_.*\.mp4$/);
    expect(result.url).toContain(result.key);
  });

  it('returns the existing error result when uploading fails', async () => {
    mocks.done.mockRejectedValue(new Error('Upload unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await uploadVideoToR2(new File(['video'], 'traffic.mp4'));
    expect(result).toEqual({ success: false, url: '', key: '', error: 'Upload unavailable' });
    vi.restoreAllMocks();
  });
});
