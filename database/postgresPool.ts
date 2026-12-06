import { Pool } from 'pg';

import logger from '../utils/logger';

let pool: Pool | undefined;

const requiredEnv = (name: string): string => {
  const value = process.env[name];

  if (!value?.trim()) {
    throw new Error(`${name} is not configured`);
  }

  return value;
};

export const getPostgresPool = (): Pool => {
  if (!pool) {
    const port = Number(process.env.POSTGRES_PORT ?? 5432);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid POSTGRES_PORT');
    }

    const sslEnabled = process.env.POSTGRES_SSL === 'true';

    pool = new Pool({
      host: requiredEnv('POSTGRES_HOST'),
      port,
      database: requiredEnv('POSTGRES_DB'),
      user: requiredEnv('POSTGRES_USER'),
      password: requiredEnv('POSTGRES_PASSWORD'),
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      ssl: sslEnabled ? { rejectUnauthorized: true } : undefined,
    });

    pool.on('connect', () => {
      logger.info({
        msg: 'PostgreSQL client connection established',
        options: { sslEnabled },
      });
    });

    pool.on('error', (error: Error) => {
      logger.error({
        msg: 'PostgreSQL idle connection error',
        options: { error: error.message },
      });
    });

    logger.info({
      msg: 'PostgreSQL connection pool configured',
      options: { port, sslEnabled, maxConnections: 5 },
    });
  }

  return pool;
};
