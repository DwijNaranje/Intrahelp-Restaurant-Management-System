import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CAFE_DURGA_SLUG, type CartLine, type PublicMenuItem } from '../types.ts';

export interface SavedOrderTokenRef {
  tracking_token: string;
  order_code: string;
  restaurant_name: string;
  created_at: string;
}

export interface LockedTableInfo {
  tableParam: string;
  tableNumber: number | null;
  tableName: string;
}

interface CartContextValue {
  restaurantSlug: string;
  lockedTable: LockedTableInfo | null;
  setQrContext: (slug: string, tableParam: string | null, resolvedTable?: { table_number: number; table_name: string } | null) => void;
  lines: CartLine[];
  totalQuantity: number;
  subtotalAmount: number;
  extrasAmount: number;
  grandTotal: number;
  hasMainDish: boolean;
  addItem: (item: PublicMenuItem, delta?: number) => void;
  setItemQuantity: (itemId: string, qty: number) => void;
  removeItem: (itemId: string) => void;
  clearCart: () => void;
  savedOrderTokens: SavedOrderTokenRef[];
  saveOrderToken: (ref: SavedOrderTokenRef) => void;
}

const CART_STORAGE_KEY = 'cafe_durga_cart_v1';
const QR_STORAGE_KEY = 'cafe_durga_qr_context_v1';
const TOKENS_STORAGE_KEY = 'cafe_durga_order_tokens_v1';

const CartContext = createContext<CartContextValue | null>(null);

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [restaurantSlug, setRestaurantSlug] = useState<string>(() => {
    const saved = safeReadJson<{ slug?: string } | null>(QR_STORAGE_KEY, null);
    return saved?.slug || CAFE_DURGA_SLUG;
  });

  const [lockedTable, setLockedTable] = useState<LockedTableInfo | null>(() => {
    const saved = safeReadJson<{ lockedTable?: LockedTableInfo | null } | null>(QR_STORAGE_KEY, null);
    return saved?.lockedTable ?? null;
  });

  const [lines, setLines] = useState<CartLine[]>(() => safeReadJson<CartLine[]>(CART_STORAGE_KEY, []));

  const [savedOrderTokens, setSavedOrderTokens] = useState<SavedOrderTokenRef[]>(() =>
    safeReadJson<SavedOrderTokenRef[]>(TOKENS_STORAGE_KEY, [])
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // Ignore storage quota errors
    }
  }, [lines]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        QR_STORAGE_KEY,
        JSON.stringify({ slug: restaurantSlug, lockedTable })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [restaurantSlug, lockedTable]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(savedOrderTokens));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedOrderTokens]);

  const setQrContext = useCallback(
    (
      slug: string,
      tableParam: string | null,
      resolvedTable?: { table_number: number; table_name: string } | null
    ) => {
      const normalizedSlug = (slug || CAFE_DURGA_SLUG).trim().toLowerCase();
      setRestaurantSlug((prev) => {
        if (prev !== normalizedSlug) {
          setLines([]);
        }
        return normalizedSlug;
      });
      if (tableParam && resolvedTable) {
        setLockedTable({
          tableParam: String(tableParam).trim(),
          tableNumber: resolvedTable.table_number,
          tableName: resolvedTable.table_name,
        });
      } else if (tableParam) {
        setLockedTable({
          tableParam: String(tableParam).trim(),
          tableNumber: /^\d+$/.test(tableParam.trim()) ? Number(tableParam.trim()) : null,
          tableName: /^\d+$/.test(tableParam.trim())
            ? `Table ${String(Number(tableParam.trim())).padStart(2, '0')}`
            : `Table ${tableParam.trim()}`,
        });
      }
    },
    []
  );

  const addItem = useCallback((item: PublicMenuItem, delta = 1) => {
    if (!item.is_available) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.item.id === item.id);
      if (existing) {
        const nextQty = Math.min(99, existing.quantity + delta);
        if (nextQty <= 0) return prev.filter((l) => l.item.id !== item.id);
        return prev.map((l) => (l.item.id === item.id ? { ...l, item, quantity: nextQty } : l));
      }
      if (delta <= 0) return prev;
      return [...prev, { item, quantity: Math.min(99, delta) }];
    });
  }, []);

  const setItemQuantity = useCallback((itemId: string, qty: number) => {
    setLines((prev) => {
      if (qty <= 0) return prev.filter((l) => l.item.id !== itemId);
      const clamped = Math.min(99, Math.floor(qty));
      return prev.map((l) => (l.item.id === itemId ? { ...l, quantity: clamped } : l));
    });
  }, []);

  const removeItem = useCallback((itemId: string) => {
    setLines((prev) => prev.filter((l) => l.item.id !== itemId));
  }, []);

  const clearCart = useCallback(() => {
    setLines([]);
  }, []);

  const saveOrderToken = useCallback((ref: SavedOrderTokenRef) => {
    setSavedOrderTokens((prev) => {
      const filtered = prev.filter((r) => r.tracking_token !== ref.tracking_token);
      return [ref, ...filtered].slice(0, 30);
    });
  }, []);

  const totals = useMemo(() => {
    let totalQuantity = 0;
    let subtotalAmount = 0;
    let extrasAmount = 0;
    let hasMainDish = false;
    for (const line of lines) {
      totalQuantity += line.quantity;
      const lineTotal = Number(line.item.price) * line.quantity;
      if (line.item.is_extra_charge) {
        extrasAmount += lineTotal;
      } else {
        hasMainDish = true;
        subtotalAmount += lineTotal;
      }
    }
    return {
      totalQuantity,
      subtotalAmount,
      extrasAmount,
      grandTotal: subtotalAmount + extrasAmount,
      hasMainDish,
    };
  }, [lines]);

  return (
    <CartContext.Provider
      value={{
        restaurantSlug,
        lockedTable,
        setQrContext,
        lines,
        ...totals,
        addItem,
        setItemQuantity,
        removeItem,
        clearCart,
        savedOrderTokens,
        saveOrderToken,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
