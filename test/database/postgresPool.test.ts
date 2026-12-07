const mockOn = jest.fn();

jest.mock('pg', () => ({
  Pool: jest.fn().mockImplementation(() => ({
    on: mockOn,
  })),
}));

jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

describe('postgresPool', () => {
  const originalEnv = { ...process.env };

  const loadModule = async () => {
    const { Pool } = await import('pg');
    const { getPostgresPool } = await import('../../database/postgresPool');
    const { default: logger } = await import('../../utils/logger');

    return { Pool, getPostgresPool, logger };
  };

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      POSTGRES_HOST: 'localhost',
      POSTGRES_PORT: '5432',
      POSTGRES_DB: 'test_db',
      POSTGRES_USER: 'test_user',
      POSTGRES_PASSWORD: 'test_password',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('creates a pool lazily and reuses it', async () => {
    const { Pool, getPostgresPool } = await loadModule();

    expect(Pool).not.toHaveBeenCalled();

    const first = getPostgresPool();
    const second = getPostgresPool();

    expect(first).toBe(second);
    expect(Pool).toHaveBeenCalledTimes(1);
    expect(Pool).toHaveBeenCalledWith({
      host: 'localhost',
      port: 5432,
      database: 'test_db',
      user: 'test_user',
      password: 'test_password',
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      ssl: { rejectUnauthorized: false },
    });
  });

  it('logs pool configuration once without credentials', async () => {
    const { getPostgresPool, logger } = await loadModule();

    expect(logger.info).not.toHaveBeenCalled();
    getPostgresPool();
    getPostgresPool();

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({
      msg: 'PostgreSQL connection pool configured',
      options: {
        port: 5432,
        sslEnabled: true,
        certificateVerificationEnabled: false,
        maxConnections: 5,
      },
    });
  });

  it.each(['POSTGRES_HOST', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'])(
    'rejects missing %s',
    async (name) => {
      delete process.env[name];

      const { Pool, getPostgresPool } = await loadModule();

      expect(() => getPostgresPool()).toThrow(`${name} is not configured`);
      expect(Pool).not.toHaveBeenCalled();
    }
  );

  it.each(['invalid', '0', '65536', '5432.5'])(
    'rejects invalid PostgreSQL port %s',
    async (port) => {
      process.env.POSTGRES_PORT = port;

      const { Pool, getPostgresPool } = await loadModule();

      expect(() => getPostgresPool()).toThrow('Invalid POSTGRES_PORT');
      expect(Pool).not.toHaveBeenCalled();
    }
  );

  it('uses the default PostgreSQL port', async () => {
    delete process.env.POSTGRES_PORT;

    const { Pool, getPostgresPool } = await loadModule();
    getPostgresPool();

    expect(Pool).toHaveBeenCalledWith(
      expect.objectContaining({ port: 5432 })
    );
  });

  it('uses SSL without server certificate verification', async () => {
    const { Pool, getPostgresPool } = await loadModule();
    getPostgresPool();

    expect(Pool).toHaveBeenCalledWith(
      expect.objectContaining({
        ssl: { rejectUnauthorized: false },
      })
    );
  });

  it('logs idle connection errors', async () => {
    const { getPostgresPool, logger } = await loadModule();
    getPostgresPool();

    const errorHandler = mockOn.mock.calls.find(
      ([event]) => event === 'error'
    )?.[1] as ((error: Error) => void) | undefined;

    expect(errorHandler).toBeDefined();
    errorHandler?.(new Error('Connection lost'));

    expect(logger.error).toHaveBeenCalledWith({
      msg: 'PostgreSQL idle connection error',
      options: { error: 'Connection lost' },
    });
  });
});
