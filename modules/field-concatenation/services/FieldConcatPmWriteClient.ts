import type { FieldConcatOutputObjectType } from '../models/FieldConcatOutputTarget';

export type FieldConcatPmRecord = Record<string, unknown>;
export type FieldConcatPmWriteBody = Record<string, unknown>;

export interface FieldConcatPmTransport {
  get(path: string, environment: string): Promise<unknown>;
  put(
    path: string,
    body: FieldConcatPmWriteBody,
    environment: string
  ): Promise<void>;
}

export interface FieldConcatPmWriter {
  get(
    objectType: FieldConcatOutputObjectType,
    id: number,
    environment: string
  ): Promise<FieldConcatPmRecord>;
  put(
    objectType: FieldConcatOutputObjectType,
    id: number,
    body: FieldConcatPmWriteBody,
    environment: string
  ): Promise<void>;
}

const routeByType: Record<FieldConcatOutputObjectType, string> = {
  Project: 'projects',
  Activity: 'activities',
  Task: 'tasks',
};

export class FieldConcatPmWriteClient implements FieldConcatPmWriter {
  constructor(
    private readonly transport: FieldConcatPmTransport,
    private readonly apiPrefix = 'api'
  ) {}

  private path(objectType: FieldConcatOutputObjectType, id: number): string {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error(`Invalid ${objectType} ID`);
    }

    const prefix = this.apiPrefix.replace(/^\/+|\/+$/g, '');
    return `${prefix}/${routeByType[objectType]}/${id}`;
  }

  public async get(
    objectType: FieldConcatOutputObjectType,
    id: number,
    environment: string
  ): Promise<FieldConcatPmRecord> {
    const response = await this.transport.get(this.path(objectType, id), environment);
    const payload = FieldConcatPmWriteClient.isRecord(response) && 'data' in response
      ? response.data
      : response;

    if (!FieldConcatPmWriteClient.isRecord(payload)) {
      throw new Error(`Invalid ${objectType} GET response`);
    }

    return payload;
  }

  public async put(
    objectType: FieldConcatOutputObjectType,
    id: number,
    body: FieldConcatPmWriteBody,
    environment: string
  ): Promise<void> {
    await this.transport.put(this.path(objectType, id), body, environment);
  }

 private static isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
}
