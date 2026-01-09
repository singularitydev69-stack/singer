// src/core/error-classifier.js

/**
 * Map an arbitrary error object to a standardized classification used for user messages and retry behavior.
 *
 * @param {any} error - Error-like object to classify; may include fields such as `code`, `type`, `message`, `status`, `statusCode`, `headers`, `details`, or nested `error`/`context`.
 * @returns {{type: string, message: string, retryable: boolean, retryAfterMs?: number, requiresReauth?: boolean}} An object describing the error category and handling:
 *  - `type`: one of `"rate_limit"`, `"auth_expired"`, `"timeout"`, `"network"`, `"content_filter"`, or `"unknown"`.
 *  - `message`: user-facing text describing the error (may include a human-readable retry hint).
 *  - `retryable`: whether the operation may be retried.
 *  - `retryAfterMs` (optional): suggested wait time in milliseconds before retrying for rate-limit cases.
 *  - `requiresReauth` (optional): set to `true` when the error requires user reauthentication.
 */
export function classifyError(error) {
  if (error && error.code === "RATE_LIMITED") {
    const retryAfterMs =
      parseRetryAfter(error) || parseRateLimitResetMsFromMessage(error) || 60000;
    const retryText = retryAfterMs > 0 ? ` Retry available in ${formatRetryAfter(retryAfterMs)}.` : "";
    return {
      type: "rate_limit",
      message:
        (error.message || "Rate limit reached.") + retryText,
      retryable: true,
      retryAfterMs,
    };
  }

  // HTTP status-based classification
  if (error && (error.status || error.statusCode)) {
    const status = error.status || error.statusCode;

    if (status === 429) {
      const retryAfterMs =
        parseRetryAfter(error) || parseRateLimitResetMsFromMessage(error) || 60000;
      const retryText = retryAfterMs > 0 ? ` Retry available in ${formatRetryAfter(retryAfterMs)}.` : "";
      return {
        type: "rate_limit",
        message: "Rate limit reached." + retryText,
        retryable: true,
        retryAfterMs,
      };
    }

    if (status === 401 || status === 403) {
      return {
        type: 'auth_expired',
        message: 'Authentication expired. Please log in again.',
        retryable: false,
        requiresReauth: true
      };
    }

    if (status >= 500) {
      return {
        type: 'unknown',
        message: 'Provider server error. Will retry automatically.',
        retryable: true
      };
    }
  }

  const errorType = error && (error.type || error.code);
  const message =
    typeof error?.message === "string" ? error.message : "";
  const nestedErrorType =
    (error && error.error && error.error.type) ||
    (error &&
      error.details &&
      error.details.error &&
      error.details.error.type) ||
    (error &&
      error.context &&
      error.context.originalError &&
      error.context.originalError.error &&
      error.context.originalError.error.type) ||
    null;

  if (
    errorType === "rate_limit_error" ||
    errorType === "tooManyRequests" ||
    errorType === "RATE_LIMITED" ||
    nestedErrorType === "rate_limit_error" ||
    /rate[_\s-]?limit/i.test(message)
  ) {
    const retryAfterMs =
      parseRetryAfter(error) || parseRateLimitResetMsFromMessage(error) || 60000;
    const retryText = retryAfterMs > 0 ? ` Retry available in ${formatRetryAfter(retryAfterMs)}.` : "";
    return {
      type: "rate_limit",
      message: "Rate limit reached." + retryText,
      retryable: true,
      retryAfterMs,
    };
  }

  // Timeout detection
  if (
    error?.code === 'ETIMEDOUT' ||
    error?.code === 'ESOCKETTIMEDOUT' ||
    (typeof error?.message === 'string' && error.message.toLowerCase().includes('timeout'))
  ) {
    return {
      type: 'timeout',
      message: 'Request timed out. Retrying may help.',
      retryable: true
    };
  }

  // Network errors
  if (
    error?.code === 'ECONNREFUSED' ||
    error?.code === 'ENOTFOUND' ||
    error?.code === 'ENETUNREACH' ||
    (typeof error?.message === 'string' && error.message.toLowerCase().includes('network'))
  ) {
    return {
      type: 'network',
      message: 'Network connection failed.',
      retryable: true
    };
  }

  // Content filter / safety
  if (
    typeof error?.message === 'string' && (
      error.message.toLowerCase().includes('content filter') ||
      error.message.toLowerCase().includes('safety') ||
      error.message.toLowerCase().includes('blocked')
    )
  ) {
    return {
      type: 'content_filter',
      message: 'Response blocked by provider safety filters.',
      retryable: false
    };
  }

  // Default unknown
  return {
    type: 'unknown',
    message: (error && error.message) || 'An unexpected error occurred.',
    retryable: true // Optimistic - allow retry attempt
  };
}

/**
 * Extracts a Retry-After duration from an error object's headers.
 * @param {object} error - Error object that may contain a `headers` property.
 * @returns {number|null} The `Retry-After` value converted to milliseconds if present and parseable, otherwise `null`.
 */
function parseRetryAfter(error) {
  // Try to extract Retry-After header value
  const retryAfter = error?.headers?.['retry-after'] || error?.headers?.['Retry-After'];
  if (retryAfter) {
    const seconds = parseInt(String(retryAfter), 10);
    if (!isNaN(seconds)) {
      return seconds * 1000;
    }
  }
  return null;
}

/**
 * Extracts a millisecond countdown until a rate-limit reset from an error's message or structured fields.
 *
 * Scans likely locations (message, context.originalError, error.message, details, and nested JSON strings)
 * for numeric `resetsAt`/`resets_at` timestamps or window reset values and returns the milliseconds remaining
 * until that timestamp if positive.
 *
 * @param {any} error - An error-like object; may contain plain strings, nested objects, or JSON strings in
 *                      fields such as `message`, `context.originalError`, `error.message`, or `details`.
 * @returns {number|null} The number of milliseconds until the reset (positive) if found, otherwise `null`.
 */
function parseRateLimitResetMsFromMessage(error) {
  const candidates = [];
  if (error && typeof error.message === "string") {
    candidates.push(error.message);
  }
  const ctx = error && error.context;
  const original = ctx && ctx.originalError;
  if (original && typeof original.message === "string") {
    candidates.push(original.message);
  }
  if (error && error.error && typeof error.error.message === "string") {
    candidates.push(error.error.message);
  }

  // Claude-specific: error.details might be the parsed JSON object
  if (error && error.details) {
    if (typeof error.details === "string") {
      candidates.push(error.details);
    } else if (typeof error.details === "object") {
      // Check for direct properties if it's already an object
      const d = error.details;
      const resetsAt = d.resetsAt || d.resets_at || d.error?.resetsAt || d.error?.resets_at;
      if (typeof resetsAt === "number" && isFinite(resetsAt)) {
        const ms = (resetsAt > 10000000000 ? resetsAt : resetsAt * 1000) - Date.now();
        if (ms > 0) return ms;
      }
      // Also check standard string candidates within the object
      if (typeof d.message === "string") candidates.push(d.message);
      if (typeof d.error?.message === "string") candidates.push(d.error.message);
    }
  }

  if (
    original &&
    original.error &&
    typeof original.error.message === "string"
  ) {
    candidates.push(original.error.message);
  }

  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = String(raw).trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      const direct = parsed.resetsAt || parsed.resets_at || parsed.error?.resetsAt || parsed.error?.resets_at;
      if (typeof direct === "number" && isFinite(direct)) {
        // Handle both seconds and milliseconds (Claude usually does seconds epoch)
        const ms = (direct > 10000000000 ? direct : direct * 1000) - Date.now();
        if (ms > 0) return ms;
      }
      const win = parsed.windows && (parsed.windows["5h"] || parsed.windows["1h"]);
      const winReset =
        win && (win.resets_at || win.resetsAt);
      if (typeof winReset === "number" && isFinite(winReset)) {
        const ms = (winReset > 10000000000 ? winReset : winReset * 1000) - Date.now();
        if (ms > 0) return ms;
      }
    } catch {
    }
  }
  return null;
}

/**
 * Convert a duration in milliseconds into a concise, human-readable retry hint.
 *
 * @param {number} ms - Duration in milliseconds.
 * @returns {string} The formatted duration (examples: "45s", "1m 30s", "2h 15m"); returns an empty string if `ms` is not greater than zero.
 */
export function formatRetryAfter(ms) {
  if (!ms || ms <= 0) return "";
  const totalSeconds = Math.ceil(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

/**
 * User-friendly error messages by type
 */
export const ERROR_DISPLAY_TEXT = {
  rate_limit: {
    title: 'Rate Limited',
    description: 'This provider is temporarily unavailable. It will automatically retry.',
    icon: '⏳'
  },
  auth_expired: {
    title: 'Login Required',
    description: 'Please log in to this provider again.',
    icon: '🔒'
  },
  timeout: {
    title: 'Timed Out',
    description: 'The request took too long. Click retry to try again.',
    icon: '⏱️'
  },
  circuit_open: {
    title: 'Temporarily Unavailable',
    description: 'Too many recent failures. Will automatically recover.',
    icon: '🔌'
  },
  content_filter: {
    title: 'Content Blocked',
    description: 'This provider blocked the response. Try rephrasing your request.',
    icon: '🚫'
  },
  input_too_long: {
    title: 'Input Too Long',
    description: "Your message exceeds this provider's input limit. Shorten it and retry.",
    icon: '📏'
  },
  network: {
    title: 'Connection Failed',
    description: 'Could not reach the provider. Check your connection.',
    icon: '📡'
  },
  unknown: {
    title: 'Error',
    description: 'Something went wrong.',
    icon: '⚠️'
  }
};