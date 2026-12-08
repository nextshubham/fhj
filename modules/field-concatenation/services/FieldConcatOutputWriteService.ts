import logger from '../../../utils/logger';
import type {
  FieldConcatOutputObjectType,
  FieldConcatOutputTarget,
  FieldConcatWriteRecord,
} from '../models/FieldConcatOutputTarget';
import { FieldConcatOutputParser } from '../parsers/FieldConcatOutputParser';
import { FieldConcatProcessingService } from './FieldConcatProcessingService';
import type {
  FieldConcatPmRecord,
  FieldConcatPmWriter,
} from './FieldConcatPmWriteClient';

type Preview = Awaited<ReturnType<typeof FieldConcatProcessingService.preview>>;

export interface FieldConcatOutputWriteResult extends Preview {
  outputWrites: FieldConcatWriteRecord[];
  writeStatus: 'DRY_RUN' | 'BLOCKED' | 'VERIFIED';
  writesCompleted: boolean;
  reason?: string;
}

interface TargetGroup {
  objectType: FieldConcatOutputObjectType;
  objectId: number;
  targets: FieldConcatOutputTarget[];
}

export class FieldConcatOutputWriteService {
  private static isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  private static getValue(
    record: FieldConcatPmRecord,
    target: FieldConcatOutputTarget
  ): string | undefined {
    if (target.dataType === 'Text') {
      const value = record[target.fieldId];
      return value == null ? undefined : String(value);
    }

    const key = `extrAttr${target.fieldId}`;
    const direct = record[key];
    if (direct != null) return String(direct);

    const attributes = record.extendedAttributes;
    if (!Array.isArray(attributes)) return undefined;

    const item = attributes.find((entry: unknown) =>
      this.isRecord(entry) &&
      String(entry.extAttributeId ?? entry.extendedAttributeId ?? '') ===
        target.fieldId
    );

    if (!this.isRecord(item)) return undefined;

    const value = item.value ?? item.extAttributeValue;
    return value == null ? undefined : String(value);
  }

  private static createGroups(
    targets: FieldConcatOutputTarget[],
    preview: Preview
  ): TargetGroup[] {
    const ids: Record<FieldConcatOutputObjectType, number | undefined> = {
      Project: preview.projectId,
      Activity: preview.activityId,
      Task: preview.taskId,
    };

    return (['Project', 'Activity', 'Task'] as const).flatMap((objectType) => {
      const selected = targets.filter((target) =>
        target.objectType === objectType
      );
      if (!selected.length) return [];

      const objectId = ids[objectType];
      if (typeof objectId !== 'number' || !Number.isSafeInteger(objectId) || objectId <= 0) {
        throw new Error(`Missing ${objectType} ID for FCU output`);
      }

      return [{ objectType, objectId: objectId as number, targets: selected }];
    });
  }

  private static assertWriteAllowed(
    projectId: number,
    environment: string,
    targets: FieldConcatOutputTarget[]
  ): void {
    const allowedEnvironments = (
      process.env.FCU_WRITE_ALLOWED_ENVIRONMENTS ?? 'development'
    ).split(',').map((value) => value.trim());
    const allowedProjectIds = (
      process.env.FCU_WRITE_ALLOWED_PROJECT_IDS ?? ''
    ).split(',').map((value) => value.trim());

    if (
      process.env.NODE_ENV === 'production' ||
      !allowedEnvironments.includes(environment) ||
      !allowedProjectIds.includes(String(projectId))
    ) {
      throw new Error('FCU output writes are not allowed for this environment/project');
    }

    if (targets.some((target) => target.dataType !== 'TextEA')) {
      throw new Error(
        'System-field writes require a separately verified Aprimo update contract'
      );
    }
  }

  public static async execute(
    projectId: number,
    taskId: number,
    environment: string,
    outputConfiguration: string | readonly FieldConcatOutputTarget[],
    pmWriter: FieldConcatPmWriter
  ): Promise<FieldConcatOutputWriteResult> {
    const preview = await FieldConcatProcessingService.preview(
      projectId,
      taskId,
      environment
    );
    const targets = FieldConcatOutputParser.parse(outputConfiguration);

    if (targets.length !== preview.outputFieldCount) {
      throw new Error('FCU output configuration count does not match preview');
    }

    const groups = this.createGroups(targets, preview);

    if (!preview.readyForConcatenation || preview.concatenatedValue === null) {
      return {
        ...preview,
        outputWrites: [],
        writeStatus: 'BLOCKED',
        writesCompleted: false,
        reason: 'Input fields are not fully resolved',
      };
    }

    if (process.env.FCU_ENABLE_OUTPUT_WRITES !== 'true') {
      logger.info({
        msg: 'FCU output writes skipped (dry run)',
        options: { correlationId: String(projectId), taskId, outputCount: targets.length },
      });

      return {
        ...preview,
        outputWrites: [],
        writeStatus: 'DRY_RUN',
        writesCompleted: false,
      };
    }

    this.assertWriteAllowed(projectId, environment, targets);

    const outputWrites: FieldConcatWriteRecord[] = [];
    const outputValue = preview.concatenatedValue;

    for (const group of groups) {
      const context = {
        correlationId: String(projectId),
        taskId,
        objectType: group.objectType,
        objectId: group.objectId,
        stage: 'OUTPUT_WRITE',
      };

      try {
        const before = await pmWriter.get(
          group.objectType,
          group.objectId,
          environment
        );
        const changed = group.targets.filter((target) =>
          this.getValue(before, target) !== outputValue
        );

        if (!changed.length) {
          outputWrites.push({
            objectType: group.objectType,
            objectId: group.objectId,
            fields: group.targets.map((target) => target.fieldId),
            action: 'UNCHANGED',
          });
          continue;
        }

        const body = changed.reduce<Record<string, string>>(
          (result, target) => ({
            ...result,
            [`extrAttr${target.fieldId}`]: outputValue,
          }),
          {}
        );

        await pmWriter.put(group.objectType, group.objectId, body, environment);

        const after = await pmWriter.get(
          group.objectType,
          group.objectId,
          environment
        );
        if (group.targets.some((target) =>
          this.getValue(after, target) !== outputValue
        )) {
          throw new Error('Aprimo output read-back verification failed');
        }

        outputWrites.push({
          objectType: group.objectType,
          objectId: group.objectId,
          fields: changed.map((target) => target.fieldId),
          action: 'UPDATED',
        });

        logger.info({
          msg: 'FCU output fields verified',
          options: { ...context, updatedFieldCount: changed.length },
        });
      } catch (error) {
        logger.error({
          msg: 'FCU output write failed',
          options: {
            ...context,
            updatedObjectsBeforeFailure: outputWrites.length,
            error: error instanceof Error ? error.message : String(error),
          },
        });
        throw error;
      }
    }

    return {
      ...preview,
      outputWrites,
      writeStatus: 'VERIFIED',
      writesCompleted: true,
    };
  }
}
