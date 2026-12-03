
import type { FieldConcatField, FieldConcatInfo } from '../models/FieldConcatInfo';
import type { FieldConcatReadResult } from '../models/FieldConcatReadOnly';

type JsonObject = Record<string, unknown>;

type SourceContext = {
  projectId: number;
  taskId: number;
  activityId?: number;
  project: unknown;
  task: unknown;
  activity?: unknown;
};

export class FieldConcatFieldValueService {
  private static asObject(value: unknown): JsonObject | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as JsonObject)
      : undefined;
  }

  private static matchesEa(record: JsonObject, fieldId: string): boolean {
    return [record.eaId, record.extAttributeId].some(
      (id) => id !== null && id !== undefined && String(id).trim() === fieldId
    );
  }

  private static readEaValue(record: JsonObject): unknown {
    return (
      record.eaValue ??
      record.eaValues ??
      record.values ??
      record.encodedListItemId
    );
  }

  private static isMultiValueEa(dataType: string): boolean {
    return [
      'multiselectpicklistea',
      'multivaluepicklistea',
      'multiselectea',
    ].includes(dataType.toLowerCase());
  }

  private static fromEa(
    source: JsonObject,
    fieldId: string,
    collectMultiple: boolean
  ): unknown {
    const collections = collectMultiple
      ? [
          source.multipleValueExtendedAttributes,
          source.multiValueExtendedAttributes,
          source.extendedAttributes,
        ]
      : [
          source.extendedAttributes,
          source.multipleValueExtendedAttributes,
          source.multiValueExtendedAttributes,
        ];

    let resolvedValue: unknown;

    collections.some((collection) => {
      if (!Array.isArray(collection)) return false;

      const matches = collection
        .map((item: unknown) => FieldConcatFieldValueService.asObject(item))
        .filter(
          (record): record is JsonObject =>
            record !== undefined &&
            FieldConcatFieldValueService.matchesEa(record, fieldId)
        );

      if (matches.length === 0) return false;

      if (!collectMultiple) {
        resolvedValue = FieldConcatFieldValueService.readEaValue(matches[0]);
        return true;
      }

      const values = matches.flatMap((record) => {
        const value = FieldConcatFieldValueService.readEaValue(record);
        if (value === null || value === undefined) return [];
        return Array.isArray(value) ? value : [value];
      });

      if (values.length === 0) return false;

      resolvedValue = values;
      return true;
    });

    return resolvedValue;
  }

  private static fromSystemField(
    source: JsonObject,
    fieldId: string,
    objectType: string,
    context: SourceContext
  ): unknown {
    if (Object.prototype.hasOwnProperty.call(source, fieldId)) {
      return source[fieldId];
    }
    if (objectType === 'Project' && fieldId === 'projectId') {
      return context.projectId;
    }
    if (objectType === 'Task' && fieldId === 'taskId') {
      return context.taskId;
    }
    if (objectType === 'Activity' && fieldId === 'activityId') {
      return context.activityId;
    }
    return undefined;
  }

  private static pendingSteps(field: FieldConcatField): string[] {
    const steps: string[] = [];
    if (
      [
        'PicklistEA',
        'MultiselectPicklistEA',
        'MultiValuePicklistEA',
        'MultiselectEA',
      ].includes(field.dataType)
    ) {
      steps.push('WEB_REPORT');
    }
    const operation = field.fieldLogic.replace(/[\s_-]/g, '').toLowerCase();
    if (operation === 'usemappingsheet' || operation === 'mappingsheet') {
      steps.push('MAPPING_SHEET');
    } else if (operation && operation !== 'none' && operation !== 'na') {
      steps.push('TRANSFORMATION');
    }
    return steps;
  }

  private static normalizeRawValue(value: unknown): string | string[] | undefined {
    if (value === null || value === undefined) return undefined;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value);
    }
    if (
      Array.isArray(value) &&
      value.every((part) => ['string', 'number', 'boolean'].includes(typeof part))
    ) {
      return value.map((part) => String(part));
    }
    return undefined;
  }

  public static previewFields(
    config: FieldConcatInfo,
    context: SourceContext
  ): FieldConcatReadResult[] {
    return config.inputConcatFields.map((field) => {
      const base = {
        fieldId: field.fieldId,
        fieldName: field.fieldName,
        dataType: field.dataType,
        objectType: field.objectType,
        operation: field.fieldLogic,
        pendingSteps: FieldConcatFieldValueService.pendingSteps(field),
      };

      if (field.objectType === 'Constant') {
        return { ...base, status: 'CONSTANT' as const, rawValue: field.fieldId };
      }

      let selected: unknown;
      if (field.objectType === 'Project') {
        selected = context.project;
      } else if (field.objectType === 'Activity') {
        selected = context.activity;
      } else {
        selected = context.task;
      }
      const source = FieldConcatFieldValueService.asObject(selected);
      if (!source) {
        return { ...base, status: 'MISSING' as const };
      }

      const isEa = field.dataType.endsWith('EA');
      const original = isEa
        ? FieldConcatFieldValueService.fromEa(
            source,
            field.fieldId,
            FieldConcatFieldValueService.isMultiValueEa(field.dataType)
          )
        : FieldConcatFieldValueService.fromSystemField(
            source, field.fieldId, field.objectType, context
          );
      const rawValue = FieldConcatFieldValueService.normalizeRawValue(original);
      if (original === null || original === undefined) {
        return { ...base, status: 'MISSING' as const };
      }
      if (rawValue === undefined) {
        return { ...base, status: 'UNSUPPORTED_SHAPE' as const };
      }

      return {
        ...base,
        status: base.pendingSteps.includes('WEB_REPORT')
          ? ('PENDING_WEB_REPORT' as const)
          : ('RAW_VALUE' as const),
        rawValue,
      };
    });
  }
}
