import type { FieldConcatOutputTarget } from '../models/FieldConcatOutputTarget';

export class FieldConcatOutputParser {
  public static parse(
    value: string | readonly FieldConcatOutputTarget[]
  ): FieldConcatOutputTarget[] {
    const items = typeof value === 'string'
      ? value.split(',').map((item) => {
          const parts = item.trim().split('|').map((part) => part.trim());

          if (parts.length !== 3) {
            throw new Error('Invalid FCU output field configuration');
          }

          const [fieldId, dataType, objectType] = parts;
          return { fieldId, dataType, objectType };
        })
      : value;

    if (!items.length) {
      throw new Error('FCU output configuration is empty');
    }

    const unique = new Set<string>();

    return items.map((item) => {
      const { fieldId, dataType, objectType } = item;

      if (objectType !== 'Project' && objectType !== 'Activity' && objectType !== 'Task') {
        throw new Error(`Unsupported FCU output object type: ${objectType}`);
      }

      if (dataType !== 'TextEA' && dataType !== 'Text') {
        throw new Error(`Unsupported FCU output data type: ${dataType}`);
      }

      if (dataType === 'TextEA' && !/^[1-9]\d*$/.test(fieldId)) {
        throw new Error(`Invalid FCU output EA ID: ${fieldId}`);
      }

      if (dataType === 'Text' && !/^[A-Za-z][A-Za-z0-9_]*$/.test(fieldId)) {
        throw new Error(`Invalid FCU output field: ${fieldId}`);
      }

      const key = `${objectType}:${fieldId}`;
      if (unique.has(key)) {
        throw new Error(`Duplicate FCU output: ${key}`);
      }
      unique.add(key);

      return { fieldId, dataType, objectType };
    });
  }
}
