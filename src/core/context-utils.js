// src/core/context-utils.js

/**
 * ContextUtils
 * 
 * Shared utilities for resolving and extracting context from session data.
 * Consolidates logic to prevent drift between ContextResolver and WorkflowEngine.
 */

/**
 * Derives a map of provider batch outputs from a turn's legacy or embedded response fields.
 *
 * Ignores entries that lack `text`; for array-formatted values uses the last element; fills missing `status`, `meta`,
 * `createdAt`, and `updatedAt` with sensible defaults.
 * @param {Object} turn - Turn object that may contain `batchResponses` or `providerResponses`. If falsy, returns an empty object.
 * @returns {Object} An object keyed by providerId where each value has `{ providerId, text, status, meta, createdAt, updatedAt }`.
export function extractBatchOutputs(turn) {
    if (!turn) return {};

    // Legacy fallback: if embedded responses exist on the turn, use them
    const embedded = turn.batchResponses || turn.providerResponses || {};
    if (embedded && Object.keys(embedded).length > 0) {
        const frozen = {};
        for (const [providerId, val] of Object.entries(embedded)) {
            // Handle both array (new) and object (legacy) formats
            const r = Array.isArray(val) ? val[val.length - 1] : val;
            if (r && r.text) {
                frozen[providerId] = {
                    providerId,
                    text: r.text,
                    status: r.status || "completed",
                    meta: r.meta || {},
                    createdAt: r.createdAt || turn.createdAt,
                    updatedAt: r.updatedAt || turn.createdAt,
                };
            }
        }
        return frozen;
    }
    return {};
}

/**
 * Consolidates raw 'batch' provider responses into a map of providerId to the selected batch output.
 *
 * For each provider, selects the most recent response and prefers responses with status "completed"
 * over "streaming" and other statuses when choosing between records with similar timestamps.
 * @param {Array} providerResponses - Array of provider response records; each record is expected to include at least `providerId`, `responseType`, and optionally `text`, `status`, `meta`, `createdAt`, and `updatedAt`.
 * @returns {Object} An object keyed by `providerId` whose values are normalized batch output objects with fields: `providerId`, `text` (string), `status` (string), `meta` (object), `createdAt` (number), and `updatedAt` (number).
 */
export function aggregateBatchOutputs(providerResponses = []) {
    try {
        const frozen = {};
        const byProvider = new Map();
        for (const r of providerResponses) {
            if (!r || r.responseType !== "batch") continue;
            const pid = r.providerId;
            const existing = byProvider.get(pid);
            // Prefer the latest completed response
            const rank = (val) =>
                val?.status === "completed" ? 2 : val?.status === "streaming" ? 1 : 0;
            if (
                !existing ||
                (r.updatedAt ?? 0) > (existing.updatedAt ?? 0) ||
                rank(r) > rank(existing)
            ) {
                byProvider.set(pid, r);
            }
        }
        byProvider.forEach((r, pid) => {
            frozen[pid] = {
                providerId: pid,
                text: r.text || "",
                status: r.status || "completed",
                meta: r.meta || {},
                createdAt: r.createdAt || Date.now(),
                updatedAt: r.updatedAt || r.createdAt || Date.now(),
            };
        });
        return frozen;
    } catch (e) {
        console.warn("[ContextUtils] aggregateBatchOutputs failed:", e);
        return {};
    }
}

/**
 * Selects the most recent valid mapping output from provider responses, optionally preferring a specific provider.
 *
 * @param {Array} providerResponses - Array of provider response objects; only entries with `responseType === "mapping"` and non-empty `text` are considered.
 * @param {string} [preferredProvider] - Optional providerId to prefer; if a matching mapping exists it will be returned even if not the most recent.
 * @returns {{providerId: string, text: string, meta: Object}|null} An object containing `providerId`, `text`, and `meta` (defaults to `{}`) for the selected mapping, or `null` if none is found.
 */
export function findLatestMappingOutput(providerResponses = [], preferredProvider) {
    try {
        if (!providerResponses || providerResponses.length === 0) {
            return null;
        }

        const mappingResponses = providerResponses.filter(
            (r) =>
                r &&
                r.responseType === "mapping" &&
                r.text &&
                String(r.text).trim().length > 0,
        );

        if (mappingResponses.length === 0) {
            return null;
        }

        // Sort by most recent update
        mappingResponses.sort(
            (a, b) =>
                (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
        );

        if (preferredProvider) {
            const preferred = mappingResponses.find(
                (r) => r.providerId === preferredProvider,
            );
            if (preferred) {
                return {
                    providerId: preferred.providerId,
                    text: preferred.text,
                    meta: preferred.meta || {},
                };
            }
        }

        const latest = mappingResponses[0];
        return {
            providerId: latest.providerId,
            text: latest.text,
            meta: latest.meta || {},
        };
    } catch (e) {
        console.warn("[ContextUtils] findLatestMappingOutput failed:", e);
        return null;
    }
}

/**
 * Extract text content from a user turn object.
 * @param {Object} userTurn - The user turn object
 * @returns {string} The text content
 */
export function extractUserMessage(userTurn) {
    return userTurn?.text || userTurn?.content || "";
}