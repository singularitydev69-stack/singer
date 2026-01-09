const STORAGE_KEY = 'htos_provider_locks';

export interface ProviderLocks {
    mapping: boolean;
}

const DEFAULT_LOCKS: ProviderLocks = { mapping: false };

/**
 * Retrieve provider lock states from chrome.storage.local, merged with defaults.
 *
 * @returns A `ProviderLocks` object containing stored lock values overridden on top of defaults; if storage access fails, returns the default locks.
 */
export async function getProviderLocks(): Promise<ProviderLocks> {
    try {
        const data = await chrome.storage.local.get(STORAGE_KEY);
        const stored = data[STORAGE_KEY] as Record<string, any> | undefined;
        return { ...DEFAULT_LOCKS, ...(stored || {}) };
    } catch {
        return DEFAULT_LOCKS;
    }
}

/**
 * Update a specific provider lock state.
 *
 * @param role - The lock key to update (currently only `'mapping'`)
 * @param locked - `true` to set the lock, `false` to clear it
 */
export async function setProviderLock(
    role: 'mapping',
    locked: boolean
): Promise<void> {
    const current = await getProviderLocks();
    current[role] = locked;
    await chrome.storage.local.set({ [STORAGE_KEY]: current });
}

/**
 * Listen for changes to provider locks in chrome.storage.local and invoke the callback with the updated locks merged with defaults.
 *
 * @param callback - Called when the provider locks change; receives the current `ProviderLocks` object (defaults overridden by stored values).
 * @returns A function that removes the storage change listener when called.
 */
export function subscribeToLockChanges(
    callback: (locks: ProviderLocks) => void
): () => void {
    const listener = (
        changes: { [key: string]: chrome.storage.StorageChange },
        area: string
    ) => {
        if (area === 'local' && changes[STORAGE_KEY]) {
            const newValue = changes[STORAGE_KEY].newValue || {};
            callback({ ...DEFAULT_LOCKS, ...(newValue as Partial<ProviderLocks>) });
        }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
}