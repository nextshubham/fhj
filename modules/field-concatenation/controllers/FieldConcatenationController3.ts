import type { Request, Response } from 'express';

import logger from '../../../utils/logger';
import { FieldConcatOutputOrchestrator } from '../services/FieldConcatOutputOrchestrator';

type WebhookObject = Record<string, unknown>;
type ExecutionMode = 'disabled' | 'dry_run' | 'live';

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

  private static executionMode(): ExecutionMode {
    const mode = process.env.FCU_EXECUTION_MODE ?? 'disabled';
    return mode === 'dry_run' || mode === 'live' ? mode : 'disabled';
  }

  public static async processWebhook(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const payload = FieldConcatenationController.parseObject(req.body);
    const body = payload
      ? FieldConcatenationController.parseObject(payload.Body)
      : null;
    const taskId = payload
      ? FieldConcatenationController.parseId(payload.ObjectId)
      : null;
    const projectId = body
      ? FieldConcatenationController.parseId(body.project_id)
      : null;
    const mode = FieldConcatenationController.executionMode();
    const stage = mode === 'live' ? 'TASK_FINALIZATION' : 'OUTPUT_WRITE';
    const eventId = typeof payload?.EventId === 'string' ? payload.EventId : undefined;
    const context = {
      correlationId: projectId === null ? undefined : String(projectId),
      projectId: projectId ?? undefined,
      taskId: taskId ?? undefined,
      eventId,
      stage,
    };
    let statusCode = 500;
    let outcome = 'FAILED';
    let processingCompleted = false;

    logger.info({ msg: 'FCU webhook request started', options: context });

    try {
      if (mode === 'disabled') {
        statusCode = 503;
        outcome = 'DISABLED';
        res.status(503).json({
          status: 'not_ready',
          message: 'FCU processing is disabled',
        });
        return;
      }

      if (!payload || !body) {
        statusCode = 400;
        outcome = 'INVALID_PAYLOAD';
        res.status(400).json({
          status: 'error',
          message: 'Invalid FCU webhook payload or Body',
        });
        return;
      }

      if (projectId === null || taskId === null) {
        statusCode = 400;
        outcome = 'INVALID_IDS';
        res.status(400).json({
          status: 'error',
          message: 'Valid ObjectId and Body.project_id are required',
        });
        return;
      }

      const environment = process.env.NODE_ENV || 'development';
      if (mode === 'dry_run') {
        const result = await FieldConcatOutputOrchestrator.processOutput(
          projectId, taskId, environment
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

      const result = await FieldConcatOutputOrchestrator.processAndFinalize(
        projectId, taskId, environment
      );
      statusCode = 200;
      outcome = `FINALIZED_${result.workflowStatus}`;
      processingCompleted = result.processingCompleted;
      res.status(200).json({
        status: result.workflowStatus === 'SUCCESS' ? 'completed' : 'failed',
        stage: 'TASK_FINALIZATION',
        ...result,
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
      res.status(500).json({
        status: 'error',
        message: mode === 'live'
          ? 'Unable to finalize FCU workflow'
          : 'Unable to complete FCU output processing',
      });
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
