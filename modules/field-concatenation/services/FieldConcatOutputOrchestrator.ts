import { PmProjectStatusService } from '../../../services/pmProjectStatusService';
import { PmTaskService } from '../../../services/pmTaskService';
import { PmApiClient } from '../../../services/pmApiClient';
import { FieldConcatenationService } from './FieldConcatenationService';
import { FieldConcatOutputWriteService } from './FieldConcatOutputWriteService';
import type { FieldConcatOutputWriteResult } from './FieldConcatOutputWriteService';
import { FieldConcatPmWriteClient } from './FieldConcatPmWriteClient';
import type { FieldConcatWriteRecord } from '../models/FieldConcatOutputTarget';

export interface FieldConcatFinalizationResult {
  projectId: number;
  taskId: number;
  workflowStatus: 'SUCCESS' | 'FAILED';
  cuStatus: 'Pass' | 'Fail';
  taskClosed: true;
  processingCompleted: true;
  writeStatus: 'VERIFIED' | 'BLOCKED' | 'ERROR';
  writesCompleted: boolean;
  outputWrites: FieldConcatWriteRecord[];
  concatenatedValue: string | null;
  reason?: string;
}

export class FieldConcatOutputOrchestrator {
  private static assertFinalizationAllowed(
    projectId: number,
    taskId: number,
    environment: string
  ): void {
    const allowedEnvironments = (
      process.env.FCU_WRITE_ALLOWED_ENVIRONMENTS ?? 'development'
    ).split(',').map((value) => value.trim());
    const allowedProjects = (
      process.env.FCU_WRITE_ALLOWED_PROJECT_IDS ?? ''
    ).split(',').map((value) => value.trim());
    const allowedTasks = (
      process.env.FCU_FINALIZE_ALLOWED_TASK_IDS ?? ''
    ).split(',').map((value) => value.trim());

    if (
      process.env.NODE_ENV !== 'development' ||
      process.env.FCU_VALIDATION_ONLY !== 'true' ||
      process.env.FCU_DAY7_FINALIZE !== 'true' ||
      process.env.FCU_ENABLE_OUTPUT_WRITES !== 'true' ||
      process.env.FCU_ENABLE_TASK_FINALIZATION !== 'true' ||
      !allowedEnvironments.includes(environment) ||
      !allowedProjects.includes(String(projectId)) ||
      !allowedTasks.includes(String(taskId))
    ) {
      throw new Error('FCU task finalization is not permitted');
    }
  }

  private static isTransientError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;

    const httpError = error as Error & {
      code?: string;
      response?: { status?: number };
    };
    const retryableStatuses = [401, 403, 429, 503, 504];
    const retryableCodes = [
      'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED',
    ];

    return retryableStatuses.includes(httpError.response?.status ?? 0) ||
      retryableCodes.includes(httpError.code ?? '') ||
      /unauthorized|forbidden|unknown.host|timeout|too many requests/i
        .test(error.message);
  }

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

  public static async processAndFinalize(
    projectId: number,
    taskId: number,
    environment: string
  ): Promise<FieldConcatFinalizationResult> {
    this.assertFinalizationAllowed(projectId, taskId, environment);

    let output: FieldConcatOutputWriteResult;
    try {
      output = await this.processOutput(projectId, taskId, environment);
    } catch (error) {
      if (this.isTransientError(error)) throw error;

      const message = error instanceof Error ? error.message : 'Unknown FCU processing error';
      await PmProjectStatusService.markFail(projectId, message, environment);
      await PmTaskService.closeTask(taskId, environment, String(projectId));
      return {
        projectId,
        taskId,
        workflowStatus: 'FAILED',
        cuStatus: 'Fail',
        taskClosed: true,
        processingCompleted: true,
        writeStatus: 'ERROR',
        writesCompleted: false,
        outputWrites: [],
        concatenatedValue: null,
        reason: 'FCU processing failed',
      };
    }

    if (output.writeStatus === 'VERIFIED' && output.writesCompleted &&
      output.readyForConcatenation) {
      await PmProjectStatusService.markPass(projectId, environment);
      await PmTaskService.closeTask(taskId, environment, String(projectId));
      return {
        projectId,
        taskId,
        workflowStatus: 'SUCCESS',
        cuStatus: 'Pass',
        taskClosed: true,
        processingCompleted: true,
        writeStatus: 'VERIFIED',
        writesCompleted: true,
        outputWrites: output.outputWrites,
        concatenatedValue: output.concatenatedValue,
      };
    }

    if (output.writeStatus === 'BLOCKED') {
      const reason = output.reason ?? 'FCU input fields are not fully resolved';
      await PmProjectStatusService.markFail(projectId, reason, environment);
      await PmTaskService.closeTask(taskId, environment, String(projectId));
      return {
        projectId,
        taskId,
        workflowStatus: 'FAILED',
        cuStatus: 'Fail',
        taskClosed: true,
        processingCompleted: true,
        writeStatus: 'BLOCKED',
        writesCompleted: false,
        outputWrites: output.outputWrites,
        concatenatedValue: output.concatenatedValue,
        reason,
      };
    }

    throw new Error('FCU output is not verified; task was not finalized');
  }
}
