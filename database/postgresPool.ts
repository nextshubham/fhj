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
    const port = Number(process.env.FCU_DB_PORT ?? 5432);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid FCU_DB_PORT');
    }

    pool = new Pool({
      host: requiredEnv('FCU_DB_HOST'),
      port,
      database: requiredEnv('FCU_DB_NAME'),
      user: requiredEnv('FCU_DB_USER'),
      password: requiredEnv('FCU_DB_PASSWORD'),
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      ssl: process.env.FCU_DB_SSL === 'true'
        ? { rejectUnauthorized: true }
        : undefined,
    });

    pool.on('error', (error: Error) => {
      logger.error({
        msg: 'FCU PostgreSQL idle connection error',
        options: { error: error.message },
      });
    });
  }

  return pool;
};
