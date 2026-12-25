import { useCallback, useEffect, useState } from 'react';

const BOOKMARKS_KEY = 'na_showcase_bookmarks_v1';

function readBookmarks(): string[] {
  if (globalThis.localStorage === undefined) return [];
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed: string[] = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useShowcaseBookmarks() {
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setBookmarks(new Set(readBookmarks()));
    const onStorage = (e: StorageEvent) => {
      if (e.key === BOOKMARKS_KEY) {
        setBookmarks(new Set(readBookmarks()));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const persist = useCallback((next: Set<string>) => {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage write failures in restricted browsing modes.
    }
    setBookmarks(new Set(next));
  }, []);

  const toggleBookmark = useCallback(
    (slug: string) => {
      const next = new Set(readBookmarks());
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      persist(next);
    },
    [persist],
  );

  const importBookmarks = useCallback(
    (slugs: string[]) => {
      const next = new Set(readBookmarks());
      for (const s of slugs) {
        if (s) next.add(s);
      }
      persist(next);
    },
    [persist],
  );

  const clearBookmarks = useCallback(() => {
    persist(new Set());
  }, [persist]);

  return { bookmarks, toggleBookmark, importBookmarks, clearBookmarks };
}
