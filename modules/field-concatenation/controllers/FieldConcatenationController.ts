import type { Request, Response } from 'express';

import logger from '../../../utils/logger';
import { FieldConcatenationService } from '../services/FieldConcatenationService';
import { FieldConcatOutputOrchestrator } from '../services/FieldConcatOutputOrchestrator';
import { FieldConcatReadOnlyService } from '../services/FieldConcatReadOnlyService';
import { FieldConcatProcessingService } from '../services/FieldConcatProcessingService';

type WebhookObject = Record<string, unknown>;

export class FieldConcatenationController {
  private static parseObject(value: unknown): WebhookObject | null {
    if (typeof value === 'string') {
      try {
        const parsed: unknown = JSON.parse(value);
        return FieldConcatenationController.parseObject(parsed);
      } catch {
        return null;
      }
    }

    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return value as WebhookObject;
    }

    return null;
  }

  private static parseId(value: unknown): number | null {
    if (
      typeof value !== 'number' &&
      (typeof value !== 'string' || !/^\d+$/.test(value))
    ) {
      return null;
    }

    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  public static async processWebhook(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const payload = FieldConcatenationController.parseObject(req.body);
    const webhookBody = payload
      ? FieldConcatenationController.parseObject(payload.Body)
      : null;
    const taskId = payload
      ? FieldConcatenationController.parseId(payload.ObjectId)
      : null;
    const projectId = webhookBody
      ? FieldConcatenationController.parseId(webhookBody.project_id)
      : null;
    const correlationId = projectId === null ? undefined : String(projectId);
    const eventId = typeof payload?.EventId === 'string'
      ? payload.EventId
      : undefined;
    const day7Enabled = process.env.FCU_DAY7_FINALIZE === 'true';
    const outputModeEnabled = process.env.FCU_DAY6_OUTPUT_PREVIEW === 'true';
    const concatenationPreviewEnabled = process.env.FCU_DAY4_PREVIEW === 'true';
    const previewEnabled = process.env.FCU_DAY3_PREVIEW === 'true';

    let stage = 'PROJECT_CONFIGURATION';
    if (day7Enabled) {
      stage = 'TASK_FINALIZATION';
    } else if (outputModeEnabled) {
      stage = 'OUTPUT_WRITE';
    } else if (concatenationPreviewEnabled) {
      stage = 'CONCATENATION_PREVIEW';
    } else if (previewEnabled) {
      stage = 'FIELD_VALUES_PREVIEW';
    }

    const context = {
      correlationId,
      projectId: projectId ?? undefined,
      taskId: taskId ?? undefined,
      eventId,
      stage,
    };

    let statusCode = 500;
    let outcome = 'FAILED';
    let processingCompleted = false;

    logger.info({
      msg: 'FCU webhook request started',
      options: context,
    });

    try {
      if (
        process.env.NODE_ENV !== 'development' ||
        process.env.FCU_VALIDATION_ONLY !== 'true'
      ) {
        statusCode = 503;
        outcome = 'NOT_READY';
        logger.warn({
          msg: 'FCU webhook processing is not enabled',
          options: context,
        });
        res.status(503).json({
          status: 'not_ready',
          message: 'FCU processing is not yet enabled',
        });
        return;
      }

      if (!payload || !webhookBody) {
        statusCode = 400;
        outcome = 'INVALID_PAYLOAD';
        logger.warn({
          msg: 'FCU webhook payload validation failed',
          options: { ...context, reason: 'Invalid payload or Body' },
        });
        res.status(400).json({
          status: 'error',
          message: 'Invalid FCU webhook payload or Body',
        });
        return;
      }

      if (projectId === null || taskId === null) {
        statusCode = 400;
        outcome = 'INVALID_IDS';
        logger.warn({
          msg: 'FCU webhook ID validation failed',
          options: { ...context, reason: 'Invalid projectId or taskId' },
        });
        res.status(400).json({
          status: 'error',
          message: 'Valid ObjectId and Body.project_id are required',
        });
        return;
      }

      const environment = process.env.NODE_ENV || 'development';

      if (day7Enabled) {
        const result = await FieldConcatOutputOrchestrator.processAndFinalize(
          projectId,
          taskId,
          environment
        );
        statusCode = 200;
        outcome = `FINALIZED_${result.workflowStatus}`;
        processingCompleted = true;
        res.status(200).json({
          status: result.workflowStatus === 'SUCCESS' ? 'completed' : 'failed',
          stage: 'TASK_FINALIZATION',
          ...result,
        });
        return;
      }

      if (outputModeEnabled) {
        const result = await FieldConcatOutputOrchestrator.processOutput(
          projectId,
          taskId,
          environment
        );
        statusCode = 200;
        outcome = `OUTPUT_${result.writeStatus}`;
        res.status(200).json({
          status: 'output_preview',
          stage: 'OUTPUT_WRITE',
          ...result,
        });
        return;
      }

      if (concatenationPreviewEnabled) {
        const preview = await FieldConcatProcessingService.preview(
          projectId,
          taskId,
          environment
        );
        statusCode = 200;
        outcome = preview.readyForConcatenation
          ? 'CONCATENATION_PREVIEW_READY'
          : 'CONCATENATION_PREVIEW_INCOMPLETE';
        res.status(200).json({
          status: 'concatenation_preview',
          stage: 'CONCATENATION_PREVIEW',
          ...preview,
        });
        return;
      }

      if (previewEnabled) {
        const preview = await FieldConcatReadOnlyService.preview(
          projectId,
          taskId,
          environment
        );
        statusCode = 200;
        outcome = 'FIELD_VALUES_PREVIEW_READY';
        res.status(200).json({
          status: 'field_values_preview',
          stage: 'FIELD_VALUES_PREVIEW',
          ...preview,
        });
        return;
      }

      const result = await FieldConcatenationService.resolveProjectConfiguration(
        projectId,
        taskId,
        environment
      );

      logger.info({
        msg: 'FCU project configuration resolved',
        options: {
          ...context,
          extendedAttributeCount: result.extendedAttributeCount,
          inputFieldCount: result.config.inputConcatFields.length,
          outputFieldCount: result.config.output.length,
        },
      });

      statusCode = 200;
      outcome = 'PROJECT_CONFIGURATION_RESOLVED';
      res.status(200).json({
        status: 'project_configuration_resolved',
        stage: 'PROJECT_CONFIGURATION',
        processingCompleted: false,
        projectId,
        taskId,
        inputFieldCount: result.config.inputConcatFields.length,
        outputFieldCount: result.config.output.length,
        separator: result.config.separator,
      });
    } catch (error) {
      statusCode = 500;
      outcome = 'FAILED';
      logger.error({
        msg: 'FCU webhook processing failed',
        options: {
          ...context,
          error: error instanceof Error ? error.message : String(error),
        },
      });

      let message = 'Unable to resolve FCU project configuration';
      if (day7Enabled) {
        message = 'Unable to finalize FCU workflow';
      } else if (outputModeEnabled) {
        message = 'Unable to complete FCU output processing';
      } else if (concatenationPreviewEnabled) {
        message = 'Unable to complete FCU concatenation preview';
      } else if (previewEnabled) {
        message = 'Unable to complete FCU read-only preview';
      }

      res.status(500).json({ status: 'error', message });
    } finally {
      logger.info({
        msg: 'FCU webhook request ended',
        options: {
          ...context,
          statusCode,
          outcome,
          processingCompleted,
          durationMs: Date.now() - startedAt,
        },
      });
    }
  }
}
