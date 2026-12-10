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
  FieldConcatPmWriteBody,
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

  private static getEaId(attribute: Record<string, unknown>): string {
    return String(
      attribute.eaId ?? attribute.extAttributeId ??
      attribute.extendedAttributeId ?? ''
    );
  }

  private static getValue(
    record: FieldConcatPmRecord,
    target: FieldConcatOutputTarget
  ): string | undefined {
    if (target.dataType === 'Text' || target.objectType === 'Task') {
      const direct = record[target.fieldId];
      if (direct != null) return String(direct);
    }

    const attributes = record.extendedAttributes;
    if (Array.isArray(attributes)) {
      const item = attributes.find((entry: unknown) =>
        this.isRecord(entry) && this.getEaId(entry) === target.fieldId
      );
      if (this.isRecord(item)) {
        const value = item.eaValue ?? item.value ?? item.extAttributeValue;
        return value == null ? undefined : String(value);
      }
      return undefined;
    }

    const direct = record[`extrAttr${target.fieldId}`];
    return direct == null ? undefined : String(direct);
  }

  private static buildBody(
    group: TargetGroup,
    before: FieldConcatPmRecord,
    changed: FieldConcatOutputTarget[],
    outputValue: string
  ): FieldConcatPmWriteBody {
    const body: FieldConcatPmWriteBody = {};
    const eaTargets: FieldConcatOutputTarget[] = [];

    changed.forEach((target) => {
      if (target.dataType === 'Text' || group.objectType === 'Task') {
        body[target.fieldId] = outputValue;
      } else {
        eaTargets.push(target);
      }
    });

    if (!eaTargets.length) return body;

    if (!Array.isArray(before.extendedAttributes)) {
      throw new Error(`Missing ${group.objectType} extendedAttributes in GET response`);
    }

    const extendedAttributes = before.extendedAttributes.map((entry: unknown) => {
      if (!this.isRecord(entry)) {
        throw new Error(`Invalid ${group.objectType} extendedAttributes entry`);
      }
      return { ...entry };
    });

    eaTargets.forEach((target) => {
      const index = extendedAttributes.findIndex((entry) =>
        this.getEaId(entry) === target.fieldId
      );
      const updated = index < 0
        ? {
          eaId: target.fieldId,
          eaValue: outputValue,
          attributeName: `extrAttr${target.fieldId}`,
        }
        : {
          ...extendedAttributes[index],
          eaId: target.fieldId,
          eaValue: outputValue,
          attributeName:
            extendedAttributes[index].attributeName ?? `extrAttr${target.fieldId}`,
        };

      if (index < 0) extendedAttributes.push(updated);
      else extendedAttributes[index] = updated;
    });

    return { ...body, extendedAttributes };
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
      const selected = targets.filter((target) => target.objectType === objectType);
      if (!selected.length) return [];

      const objectId = ids[objectType];
      if (typeof objectId !== 'number' || !Number.isSafeInteger(objectId) || objectId <= 0) {
        throw new Error(`Missing ${objectType} ID for FCU output`);
      }

      return [{ objectType, objectId, targets: selected }];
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

    if (targets.some((target) =>
      target.dataType !== 'TextEA' &&
      !(
        target.dataType === 'Text' &&
        (target.objectType === 'Project' || target.objectType === 'Activity')
      )
    )) {
      throw new Error('Unsupported FCU output type for Aprimo write');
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

    if (!preview.readyForConcatenation || preview.concatenatedValue === null) {
      return {
        ...preview,
        outputWrites: [],
        writeStatus: 'BLOCKED',
        writesCompleted: false,
        reason: 'Input fields are not fully resolved',
      };
    }

    const groups = this.createGroups(targets, preview);

    if (process.env.FCU_ENABLE_OUTPUT_WRITES !== 'true') {
      logger.info({
        msg: 'FCU output writes skipped (dry run)',
        options: {
          correlationId: String(projectId),
          taskId,
          outputCount: targets.length,
        },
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

    await groups.reduce<Promise<void>>(
      (previous, group) => previous.then(async () => {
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
          } else {
            const body = this.buildBody(group, before, changed, outputValue);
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
          }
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
      }),
      Promise.resolve()
    );

    return {
      ...preview,
      outputWrites,
      writeStatus: 'VERIFIED',
      writesCompleted: true,
    };
  }
}
