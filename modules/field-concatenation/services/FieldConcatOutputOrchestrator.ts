import { PmApiClient } from '../../../services/pmApiClient';
import { FieldConcatenationService } from './FieldConcatenationService';
import { FieldConcatOutputWriteService } from './FieldConcatOutputWriteService';
import type { FieldConcatOutputWriteResult } from './FieldConcatOutputWriteService';
import { FieldConcatPmWriteClient } from './FieldConcatPmWriteClient';

export class FieldConcatOutputOrchestrator {
  public static async processOutput(
    projectId: number,
    taskId: number,
    environment: string
  ): Promise<FieldConcatOutputWriteResult> {
    const { config } = await FieldConcatenationService.resolveProjectConfiguration(
      projectId,
      taskId,
      environment
    );
    const outputConfiguration = config.output.map(
      ({ fieldId, dataType, objectType }) => `${fieldId}|${dataType}|${objectType}`
    ).join(',');

    return FieldConcatOutputWriteService.execute(
      projectId,
      taskId,
      environment,
      outputConfiguration,
      new FieldConcatPmWriteClient(PmApiClient)
    );
  }
}
