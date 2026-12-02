import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseConfigured: boolean = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    /^https?:\/\//i.test(SUPABASE_URL) &&
    !SUPABASE_URL.includes('YOUR_') &&
    !SUPABASE_ANON_KEY.includes('YOUR_')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables and run the SQL migrations in /supabase/migrations.'
    );
  }
  return supabase;
}

/**
 * Creates a non-persisting Supabase client used exclusively when an Owner creates
 * a new Manager Auth account so the Owner's active session is never overwritten.
 */
export function createEphemeralAuthClient(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase credentials are required before creating manager accounts.');
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'cafe-durga-ephemeral-manager-provision',
    },
  });
}

export function isSchemaNotInitializedError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === 'PGRST202' || error.code === '42P01') {
    return true;
  }
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

export type StorageBucket = 'restaurant-logos' | 'restaurant-covers' | 'menu-items';

const BUCKET_LIMITS: Record<StorageBucket, { maxBytes: number; maxWidth: number }> = {
  'restaurant-logos': { maxBytes: 2 * 1024 * 1024, maxWidth: 600 },
  'restaurant-covers': { maxBytes: 5 * 1024 * 1024, maxWidth: 1600 },
  'menu-items': { maxBytes: 3 * 1024 * 1024, maxWidth: 1000 },
};

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function compressImage(file: File, maxWidth: number): Promise<Blob> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if (img.width <= maxWidth && file.size <= 700 * 1024) {
          resolve(file);
          return;
        }
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        canvas.toBlob((blob) => resolve(blob ?? file), outputMime, 0.85);
      };
      img.onerror = () => resolve(file);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

export async function uploadRestaurantImage(
  bucket: StorageBucket,
  restaurantId: string,
  file: File
): Promise<string> {
  const client = requireSupabase();

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Only JPG, PNG, and WebP images are allowed.');
  }

  const limits = BUCKET_LIMITS[bucket];
  if (file.size > limits.maxBytes) {
    const mb = Math.round(limits.maxBytes / (1024 * 1024));
    throw new Error(`Image exceeds the ${mb} MB limit.`);
  }

  const processed = await compressImage(file, limits.maxWidth);
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const rand = Math.random().toString(36).slice(2, 10);
  const objectPath = `${restaurantId}/${Date.now()}-${rand}.${ext}`;

  const { error } = await client.storage.from(bucket).upload(objectPath, processed, {
    contentType: processed.type || file.type,
    cacheControl: '3600',
    upsert: false,
  });

  if (error) {
    throw new Error(`Upload failed: ${error.message}`);
  }

  const { data } = client.storage.from(bucket).getPublicUrl(objectPath);
  if (!data?.publicUrl) {
    throw new Error('Could not obtain uploaded image URL.');
  }
  return data.publicUrl;
}
