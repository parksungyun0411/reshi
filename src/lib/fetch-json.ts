const TIMEOUT_MS = 10_000;

/** Calls an external API and gives up after 10 seconds, body included. `body` is null when it is not JSON. */
export async function fetchJson<T>(service: string, url: string, init?: RequestInit) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal });
    const body = (await res.json().catch((cause) => {
      if (cause instanceof SyntaxError) return null;
      throw cause;
    })) as T | null;
    return { res, body };
  } catch (cause) {
    if (signal.aborted) {
      throw new Error(`${service} 응답이 10초 안에 오지 않았습니다. 잠시 후 다시 시도해 주세요.`);
    }
    // fetch only says "fetch failed"
    throw new Error(`${service} 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.`, { cause });
  }
}
