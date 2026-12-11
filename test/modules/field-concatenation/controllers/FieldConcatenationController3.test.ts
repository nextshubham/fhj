import type { Request, Response } from 'express';
import { FieldConcatenationController } from
  '../../../../modules/field-concatenation/controllers/FieldConcatenationController';
import { FieldConcatOutputOrchestrator } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator';

jest.mock('../../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator',
  () => ({ FieldConcatOutputOrchestrator: {
    processOutput: jest.fn(), processAndFinalize: jest.fn(),
  } })
);

describe('FieldConcatenationController execution mode', () => {
  const processOutput = FieldConcatOutputOrchestrator.processOutput as jest.Mock;
  const finalize = FieldConcatOutputOrchestrator.processAndFinalize as jest.Mock;
  const originalEnv = process.env;

  const webhook = (body: unknown) => {
    const req = { body } as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    } as unknown as Response;
    return { req, res };
  };

  const validPayload = () => ({
    ObjectId: '87701', Body: JSON.stringify({ project_id: '1000' }),
    EventId: 'event-1',
  });

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = { ...originalEnv, NODE_ENV: 'development', FCU_EXECUTION_MODE: 'dry_run' };
    processOutput.mockResolvedValue({
      projectId: 1000, taskId: 87701, concatenatedValue: 'JNJ',
      readyForConcatenation: true, processingCompleted: false,
      writeStatus: 'DRY_RUN', writesCompleted: false, outputWrites: [],
    });
    finalize.mockResolvedValue({
      projectId: 1000, taskId: 87701, workflowStatus: 'SUCCESS',
      cuStatus: 'Pass', taskClosed: true, processingCompleted: true,
      writeStatus: 'VERIFIED', writesCompleted: true, outputWrites: [],
      concatenatedValue: 'JNJ',
    });
  });

  afterAll(() => { process.env = originalEnv; });

  it('works when Express invokes the route handler without this binding', async () => {
    const handler = FieldConcatenationController.processWebhook;
    const { req, res } = webhook(validPayload());

    await handler(req, res);

    expect(processOutput).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'output_preview', writeStatus: 'DRY_RUN',
    }));
  });

  it('runs dry-run processing and never finalizes', async () => {
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(processOutput).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(finalize).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'output_preview', writeStatus: 'DRY_RUN', processingCompleted: false,
    }));
  });

  it('routes live mode to task finalization', async () => {
    process.env.FCU_EXECUTION_MODE = 'live';
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(finalize).toHaveBeenCalledWith(1000, 87701, 'development');
    expect(processOutput).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'completed', taskClosed: true, processingCompleted: true,
    }));
  });

  it('acknowledges a terminal failed task without claiming success', async () => {
    process.env.FCU_EXECUTION_MODE = 'live';
    finalize.mockResolvedValue({
      workflowStatus: 'FAILED', cuStatus: 'Fail', taskClosed: true,
      processingCompleted: true, writesCompleted: false,
    });
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed', cuStatus: 'Fail',
    }));
  });

  it.each(['disabled', 'unexpected'])('refuses %s mode', async (mode) => {
    process.env.FCU_EXECUTION_MODE = mode;
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(processOutput).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });

  it('refuses execution when the execution mode is unset', async () => {
    delete process.env.FCU_EXECUTION_MODE;
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(finalize).not.toHaveBeenCalled();
  });

  it('rejects invalid IDs without invoking services', async () => {
    const { req, res } = webhook({ ObjectId: 'bad', Body: { project_id: 1000 } });
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(processOutput).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });

  it('rejects invalid JSON without invoking services', async () => {
    const { req, res } = webhook({ ObjectId: 87701, Body: '{' });
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(processOutput).not.toHaveBeenCalled();
  });

  it('reports output errors without marking processing complete', async () => {
    processOutput.mockRejectedValue(new Error('Aprimo unavailable'));
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error', message: 'Unable to complete FCU output processing',
    });
  });

  it('reports task-finalization errors without marking completion', async () => {
    process.env.FCU_EXECUTION_MODE = 'live';
    finalize.mockRejectedValue(new Error('Task close failed'));
    const { req, res } = webhook(validPayload());
    await FieldConcatenationController.processWebhook(req, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      status: 'error', message: 'Unable to finalize FCU workflow',
    });
  });
});
