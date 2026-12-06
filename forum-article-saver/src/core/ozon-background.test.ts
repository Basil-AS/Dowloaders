import { describe, expect, it, vi } from 'vitest';
import { OzonBackgroundUnavailable, sendOzonControl } from './ozon-background';

const command = { type: 'fas/ozon-start', tabId: 7, enabled: true };

describe('Ozon background connection', () => {
  it('sends a health check before starting recording', async () => {
    const sendMessage = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce({ session: { active: true } });
    await expect(sendOzonControl({ sendMessage }, command)).resolves.toEqual({ session: { active: true } });
    expect(sendMessage.mock.calls).toEqual([[{ type: 'fas/ozon-health' }], [command]]);
  });

  it('does not send a mutation when the recording listener is missing', async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error('Could not establish connection. Receiving end does not exist.'));
    await expect(sendOzonControl({ sendMessage }, command)).rejects.toBeInstanceOf(OzonBackgroundUnavailable);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('does not send a mutation to a listener that cannot confirm readiness', async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    await expect(sendOzonControl({ sendMessage }, command)).rejects.toBeInstanceOf(OzonBackgroundUnavailable);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('never retries a potentially successful recording command after lost reply', async () => {
    const sendMessage = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('Service worker disconnected'));
    await expect(sendOzonControl({ sendMessage }, command)).rejects.toBeInstanceOf(OzonBackgroundUnavailable);
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it('preserves actual background errors', async () => {
    const sendMessage = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce({ error: 'Recording is stopping' });
    await expect(sendOzonControl({ sendMessage }, command)).resolves.toEqual({ error: 'Recording is stopping' });
  });
});
