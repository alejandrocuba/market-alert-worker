function extractProvidedSecret(request: Request): string | null {
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  const headerSecret = request.headers.get("X-Test-Secret");
  return headerSecret !== null ? headerSecret.trim() : null;
}

/**
 * Constant-time comparison of two equal-length buffers.
 * Uses Cloudflare's `crypto.subtle.timingSafeEqual` when available and falls back
 * to a constant-time XOR loop in standard Node/Web Crypto test environments.
 */
function constantTimeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean {
  const subtleWithTiming = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: BufferSource, b: BufferSource) => boolean;
  };
  if (typeof subtleWithTiming.timingSafeEqual === "function") {
    return subtleWithTiming.timingSafeEqual(a, b);
  }

  const viewA = new Uint8Array(a);
  const viewB = new Uint8Array(b);
  if (viewA.length !== viewB.length) return false;
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

/**
 * Constant-time verification of the TEST_SECRET using SHA-256 digests.
 */
export async function verifyTestSecret(
  request: Request,
  expectedSecret: string | undefined,
): Promise<boolean> {
  if (!expectedSecret || expectedSecret.trim().length === 0) {
    return false;
  }

  const provided = extractProvidedSecret(request);
  if (!provided) {
    return false;
  }

  const encoder = new TextEncoder();
  const [providedDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedSecret)),
  ]);

  return constantTimeEqual(providedDigest, expectedDigest);
}
