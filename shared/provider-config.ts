export const PROVIDER_PRIORITIES = {
    /**
     * For mapping: Structured reasoning / decision tree quality
     * Gemini > Qwen > ChatGPT > Gemini Exp > Claude > Gemini Pro
     */
    mapping: ['gemini', 'qwen', 'chatgpt', 'gemini-exp', 'claude', 'gemini-pro'],

    /**
     * For singularity: Final synthesis quality
     */
    singularity: ['gemini', 'qwen', 'chatgpt', 'gemini-exp', 'claude', 'gemini-pro'],

    /**
     * For batch queries: Balance of speed + quality
     */
    batch: ['claude', 'gemini-exp', 'qwen', 'gemini-pro', 'chatgpt', 'gemini'],
} as const;

export type ProviderRole = keyof typeof PROVIDER_PRIORITIES;

/**
 * Selects the highest-priority provider for a given role that is authorized and, if supplied, listed as available.
 *
 * @param role - The provider role whose priority ordering from PROVIDER_PRIORITIES will be used.
 * @param authStatus - A mapping of provider IDs to booleans where `true` indicates the provider is authorized.
 * @param availableProviders - Optional list of provider IDs currently available; if omitted, all providers are treated as available.
 * @returns The chosen provider ID according to priority, or `null` if no provider is both authorized and available.
 */
export function selectBestProvider(
    role: ProviderRole,
    authStatus: Record<string, boolean>,
    availableProviders?: string[]
): string | null {
    const priority = PROVIDER_PRIORITIES[role];

    for (const providerId of priority) {
        // Must be explicitly authorized (not undefined, not false)
        const isAuth = authStatus[providerId] === true;
        // If available list provided, must be in it
        const isAvailable = !availableProviders || availableProviders.includes(providerId);

        if (isAuth && isAvailable) {
            return providerId;
        }
    }

    return null;
}

/**
 * Determine whether a provider identifier is authorized by performing a case-insensitive lookup in the authorization map.
 *
 * @param providerId - The provider identifier to check; it is lowercased before lookup.
 * @param authStatus - Mapping of provider identifiers (keys are expected in lowercase) to boolean authorization states.
 * @returns `true` if `authStatus[providerId.toLowerCase()] === true`, `false` otherwise.
 */
export function isProviderAuthorized(
    providerId: string,
    authStatus: Record<string, boolean>
): boolean {
    return authStatus[providerId.toLowerCase()] === true;
}