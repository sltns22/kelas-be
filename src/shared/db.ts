import pg from 'pg';

// Tanggal tetap berupa teks 'YYYY-MM-DD' agar tidak bergeser oleh zona waktu.
pg.types.setTypeParser(1082, (value: string) => value);
// numeric menjadi number (nilai 0-100 aman untuk float).
pg.types.setTypeParser(1700, (value: string) => Number.parseFloat(value));

export interface QueryResult<T> {
  rows: T[];
}

/** Antarmuka database yang kecil. Service dan repository bergantung pada ini, bukan pada pg. */
export interface Db {
  query<T extends object = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  end(): Promise<void>;
}

/** Pool tidak membuka koneksi sampai kueri pertama. */
export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000 });
  return {
    query: async <T extends object>(text: string, params?: unknown[]) => {
      const result = await pool.query(text, params);
      return { rows: result.rows as T[] };
    },
    end: () => pool.end(),
  };
}
