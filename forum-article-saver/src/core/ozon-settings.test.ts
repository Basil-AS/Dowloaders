import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings-model';

describe('Ozon recording settings', () => {
  it('uses a durable larger default queue and keeps global request pacing with four workers', () => {
    expect(DEFAULT_SETTINGS.ozon).toEqual({ queueLimit:10000, batchSize:256, listingConcurrency:4, requestIntervalMs:1800, failureLimit:3 });
    expect(sanitizeSettings({}).ozon).toEqual(DEFAULT_SETTINGS.ozon);
    expect(sanitizeSettings({ozon:{queueLimit:192,batchSize:24,listingConcurrency:2,requestIntervalMs:1800,failureLimit:3}}).ozon).toEqual(DEFAULT_SETTINGS.ozon);
  });
  it('accepts a user-configured queue, batch, interval and failure budget', () => {
    const s = sanitizeSettings({
      ozon:{queueLimit:384,batchSize:48,requestIntervalMs:2400,failureLimit:4},
    });
    expect(s.ozon).toEqual({queueLimit:384,batchSize:48,listingConcurrency:4,requestIntervalMs:2400,failureLimit:4});
    // Serialize a settings export: these parameters are retained on import.
    expect(sanitizeSettings(JSON.parse(JSON.stringify(s))).ozon).toEqual(s.ozon);
  });
  it('clamps malicious or malformed inputs instead of disabling throttling', () => {
    const invalid = sanitizeSettings({
      ozon:{queueLimit:999999,batchSize:99999,listingConcurrency:999,requestIntervalMs:-1,failureLimit:0},
    });
    expect(invalid.ozon).toEqual({queueLimit:10000,batchSize:512,listingConcurrency:4,requestIntervalMs:1200,failureLimit:1});
    expect(sanitizeSettings({ozon:{queueLimit:48,batchSize:10,requestIntervalMs:10000,failureLimit:5}}).ozon.batchSize).toBe(10);
  });
});
