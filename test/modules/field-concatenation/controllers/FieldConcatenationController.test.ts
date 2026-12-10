import type { Request, Response } from 'express';
import { FieldConcatenationController } from
  '../../../../modules/field-concatenation/controllers/FieldConcatenationController';
import { FieldConcatOutputOrchestrator } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator';
import { FieldConcatProcessingService } from
  '../../../../modules/field-concatenation/services/FieldConcatProcessingService';

jest.mock('../../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatenationService',
  () => ({ FieldConcatenationService: {
    resolveProjectConfiguration: jest.fn(),
  } })
);

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator',
  () => ({ FieldConcatOutputOrchestrator: {
    processOutput: jest.fn(), processAndFinalize: jest.fn(),
  } })
);

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatReadOnlyService',
  () => ({ FieldConcatReadOnlyService: { preview: jest.fn() } })
);

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatProcessingService',
  () => ({ FieldConcatProcessingService: { preview: jest.fn() } })
);

describe('FieldConcatenationController Day 6 and Day 7 modes', () => {
  const processOutput = FieldConcatOutputOrchestrator.processOutput as jest.Mock;
  const finalize = FieldConcatOutputOrchestrator.processAndFinalize as jest.Mock;
  const preview = FieldConcatProcessingService.preview as jest.Mock;
  const originalEnv = process.env;

  const webhook = (body: unknown) => {
    const req = { body } as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    } as unknown as Response;
    return { req, res };
  };

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'development',
      FCU_VALIDATION_ONLY: 'true',
      FCU_DAY7_FINALIZE: 'false',
      FCU_DAY6_OUTPUT_PREVIEW: 'true',
      FCU_DAY4_PREVIEW: 'true',
    };
    processOutput.mockResolvedValue({
      projectId: 1000,
      taskId: 87701,
      concatenatedValue: 'JNJ',
      readyForConcatenation: true,
      processingCompleted: false,
      writeStatus: 'DRY_RUN',
      writesCompleted: false,
      outputWrites: [],
    });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('runs the Day 6 route rather than the older Day 4 preview', async () => {
    const { req, res } = webhook({
      ObjectId: '87701',
      Body: JSON.stringify({ project_id: '1000' }),
      EventId: 'event-1',
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(processOutput).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(preview).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'output_preview',
      writeStatus: 'DRY_RUN',
      processingCompleted: false,
    }));
  });

  it('retains the original Day 4 concatenation preview when Day 6 is off', async () => {
    process.env.FCU_DAY6_OUTPUT_PREVIEW = 'false';
    preview.mockResolvedValue({
      readyForConcatenation: true,
      concatenatedValue: 'JNJ',
      processingCompleted: false,
    });
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(preview).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(processOutput).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'concatenation_preview',
    }));
  });

  it('rejects invalid webhook IDs without calling the output service', async () => {
    const { req, res } = webhook({
      ObjectId: 'not-a-task', Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(processOutput).not.toHaveBeenCalled();
  });

  it('does not permit output processing outside the existing DEV gate', async () => {
    process.env.NODE_ENV = 'production';
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(processOutput).not.toHaveBeenCalled();
  });

  it('reports Day 6 failures without reporting workflow completion', async () => {
    processOutput.mockRejectedValue(new Error('Aprimo output write failed'));
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error',
      message: 'Unable to complete FCU output processing',
    });
  });

  it('runs Day 7 before the older Day 6 and Day 4 modes', async () => {
    process.env.FCU_DAY7_FINALIZE = 'true';
    finalize.mockResolvedValue({
      projectId: 1000,
      taskId: 87701,
      workflowStatus: 'SUCCESS',
      cuStatus: 'Pass',
      taskClosed: true,
      processingCompleted: true,
      writeStatus: 'VERIFIED',
      writesCompleted: true,
      outputWrites: [],
      concatenatedValue: 'JNJ',
    });
    const { req, res } = webhook({
      ObjectId: '87701', Body: { project_id: '1000' },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(finalize).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(processOutput).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'completed', stage: 'TASK_FINALIZATION', processingCompleted: true,
    }));
  });

  it('acknowledges a finalized terminal failure without claiming success', async () => {
    process.env.FCU_DAY7_FINALIZE = 'true';
    finalize.mockResolvedValue({
      projectId: 1000,
      taskId: 87701,
      workflowStatus: 'FAILED',
      cuStatus: 'Fail',
      taskClosed: true,
      processingCompleted: true,
      writeStatus: 'BLOCKED',
      writesCompleted: false,
      outputWrites: [],
      concatenatedValue: null,
      reason: 'Unresolved field',
    });
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed', cuStatus: 'Fail', taskClosed: true,
    }));
  });

  it('does not claim task completion when Day 7 finalization throws', async () => {
    process.env.FCU_DAY7_FINALIZE = 'true';
    finalize.mockRejectedValue(new Error('Failed to close PM task'));
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error', message: 'Unable to finalize FCU workflow',
    });
  });

  it('prevents Day 7 execution outside the existing DEV gate', async () => {
    process.env.FCU_DAY7_FINALIZE = 'true';
    process.env.NODE_ENV = 'production';
    const { req, res } = webhook({
      ObjectId: 87701, Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(finalize).not.toHaveBeenCalled();
  });

  it('does not finalize invalid webhook IDs', async () => {
    process.env.FCU_DAY7_FINALIZE = 'true';
    const { req, res } = webhook({
      ObjectId: 'invalid', Body: { project_id: 1000 },
    });

    await FieldConcatenationController.processWebhook(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(finalize).not.toHaveBeenCalled();
  });

});
