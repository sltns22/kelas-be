import pg from 'pg';

/** Antarmuka database yang kecil. Service dan repository bergantung pada ini, bukan pada pg. */
export interface Db {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

/** Pool tidak membuka koneksi sampai kueri pertama. */
export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000 });
  return {
    query: async (text, params) => {
      const result = await pool.query(text, params);
      return { rows: result.rows as Record<string, unknown>[] };
    },
    end: () => pool.end(),
  };
}
