import { useCallback, useEffect, useState } from 'react';

const PINNED_DEVICE_KEY = 'na_pinned_device_v1';
const listeners = new Set<() => void>();

function readPinned(): string | null {
  if (globalThis.localStorage === undefined) return null;
  try {
    const raw = localStorage.getItem(PINNED_DEVICE_KEY);
    return raw ? raw.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

function notifyAll(): void {
  listeners.forEach((cb) => cb());
}

export function usePinnedDevice() {
  const [pinnedDevice, setPinnedState] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setPinnedState(readPinned());
    sync();
    listeners.add(sync);

    const onStorage = (e: StorageEvent) => {
      if (e.key === PINNED_DEVICE_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setPinnedDevice = useCallback((codename: string | null) => {
    const normalized = codename ? codename.trim().toLowerCase() : null;
    try {
      if (normalized) localStorage.setItem(PINNED_DEVICE_KEY, normalized);
      else localStorage.removeItem(PINNED_DEVICE_KEY);
    } catch {
      // Ignore storage write failures in restricted browsing modes.
    }
    setPinnedState(normalized);
    notifyAll();
  }, []);

  const togglePinnedDevice = useCallback(
    (codename: string) => {
      const normalized = codename.trim().toLowerCase();
      setPinnedDevice(readPinned() === normalized ? null : normalized);
    },
    [setPinnedDevice],
  );

  return { pinnedDevice, setPinnedDevice, togglePinnedDevice };
}
