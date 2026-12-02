import type { Request, RequestType, Response, ResponseMap } from '@/types/messages';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Typed request to the background service worker. Errors are surfaced, never swallowed. */
export async function call<K extends RequestType>(
  req: Extract<Request, { type: K }>,
): Promise<ResponseMap[K]> {
  let res: Response<ResponseMap[K]> | undefined;
  try {
    res = (await chrome.runtime.sendMessage(req)) as Response<ResponseMap[K]> | undefined;
  } catch (e) {
    throw new ApiError(
      'transport',
      `Could not reach the Foldlab background worker: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (!res) throw new ApiError('no-response', 'The Foldlab background worker did not respond.');
  if (!res.ok) throw new ApiError(res.error.code, res.error.message);
  return res.data;
}

export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
