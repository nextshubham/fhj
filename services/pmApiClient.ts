import config from '../config/env';
import httpClient from './httpClient';

type AppConfig = {
  APRIMO_PM_BASE_URL?: string;
  APRIMO_API_VERSION?: string;
};

export class PmApiClient {
  private static requestConfig() {
    const appConfig = config as AppConfig;
    const baseURL = appConfig.APRIMO_PM_BASE_URL?.trim();

    if (!baseURL) {
      throw new Error('APRIMO_PM_BASE_URL is not configured');
    }

    return {
      baseURL,
      headers: {
        'API-VERSION': appConfig.APRIMO_API_VERSION ?? '1',
      },
    };
  }

  public static async get<T = unknown>(
    path: string,
    _environment: string
  ): Promise<T> {
    const response = await httpClient.get<T>(path, this.requestConfig());
    return response.data;
  }

  public static async put(
    path: string,
    body: Record<string, unknown>,
    _environment: string
  ): Promise<void> {
    const requestConfig = this.requestConfig();
    await httpClient.put(path, body, {
      ...requestConfig,
      headers: {
        ...requestConfig.headers,
        'Content-Type': 'application/json',
      },
      skipRetry: true,
    });
  }
}
