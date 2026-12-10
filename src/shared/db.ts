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
  /** Menjalankan beberapa kueri dalam satu transaksi. Dibatalkan bila fungsi melempar galat. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

function wrap(runner: Queryable, tx: Db['tx'], end: Db['end']): Db {
  return {
    query: async <T extends object>(text: string, params?: unknown[]) => {
      const result = await runner.query(text, params);
      return { rows: result.rows as T[] };
    },
    tx,
    end,
  };
}

/** Pool tidak membuka koneksi sampai kueri pertama. */
export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000 });

  const root: Db = wrap(
    pool,
    async <T>(fn: (db: Db) => Promise<T>) => {
      const client = await pool.connect();
      // Di dalam transaksi, tx() bersarang memakai transaksi yang sama.
      const inner: Db = wrap(client, (nested) => nested(inner), async () => undefined);
      try {
        await client.query('BEGIN');
        const result = await fn(inner);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => pool.end(),
  );
  return root;
}
