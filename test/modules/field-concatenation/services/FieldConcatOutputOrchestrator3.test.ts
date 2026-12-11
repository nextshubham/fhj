import { PmProjectStatusService } from '../../../../services/pmProjectStatusService';
import { PmTaskService } from '../../../../services/pmTaskService';
import { FieldConcatenationService } from
  '../../../../modules/field-concatenation/services/FieldConcatenationService';
import { FieldConcatOutputWriteService } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService';
import { FieldConcatOutputOrchestrator } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator';
import { FieldConcatPmWriteClient } from
  '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

jest.mock('../../../../services/pmProjectStatusService', () => ({
  PmProjectStatusService: { markPass: jest.fn(), markFail: jest.fn() },
}));

jest.mock('../../../../services/pmTaskService', () => ({
  PmTaskService: { closeTask: jest.fn() },
}));

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatenationService',
  () => ({ FieldConcatenationService: { resolveProjectConfiguration: jest.fn() } })
);

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService',
  () => ({ FieldConcatOutputWriteService: { execute: jest.fn() } })
);

describe('FieldConcatOutputOrchestrator', () => {
  const resolve = FieldConcatenationService.resolveProjectConfiguration as jest.Mock;
  const execute = FieldConcatOutputWriteService.execute as jest.Mock;
  const markPass = PmProjectStatusService.markPass as jest.Mock;
  const markFail = PmProjectStatusService.markFail as jest.Mock;
  const closeTask = PmTaskService.closeTask as jest.Mock;
  const originalEnv = process.env;

  const verified = {
    projectId: 203601,
    taskId: 87701,
    writeStatus: 'VERIFIED',
    writesCompleted: true,
    readyForConcatenation: true,
    concatenatedValue: 'JNJ_US',
    outputWrites: [{
      objectType: 'Project', objectId: 203601, fields: ['title'], action: 'UPDATED',
    }],
  };

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'development',
      FCU_EXECUTION_MODE: 'live',
    };
    resolve.mockResolvedValue({
      config: { output: [{ fieldId: 'title', dataType: 'Text', objectType: 'Project' }] },
    });
    execute.mockResolvedValue(verified);
    markPass.mockResolvedValue(undefined);
    markFail.mockResolvedValue(undefined);
    closeTask.mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('retains the original Day 6 configuration and writer integration', async () => {
    execute.mockResolvedValue({ writeStatus: 'DRY_RUN', writesCompleted: false });
    const result = await FieldConcatOutputOrchestrator.processOutput(
      203601, 87701, 'development'
    );

    expect(resolve).toHaveBeenCalledWith(203601, 87701, 'development');
    expect(execute).toHaveBeenCalledWith(
      203601, 87701, 'development', 'title|Text|Project',
      expect.any(FieldConcatPmWriteClient)
    );
    expect(result.writeStatus).toBe('DRY_RUN');
    expect(markPass).not.toHaveBeenCalled();
    expect(markFail).not.toHaveBeenCalled();
    expect(closeTask).not.toHaveBeenCalled();
  });

  it('does not invoke writes when Day 6 configuration resolution fails', async () => {
    resolve.mockRejectedValue(new Error('Invalid FCU output configuration'));

    await expect(FieldConcatOutputOrchestrator.processOutput(
      203601, 87701, 'development'
    )).rejects.toThrow('Invalid FCU output configuration');
    expect(execute).not.toHaveBeenCalled();
  });

  it('marks Pass and closes the task after verified output', async () => {
    const result = await FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    );

    expect(markPass).toHaveBeenCalledWith(203601, 'development');
    expect(markFail).not.toHaveBeenCalled();
    expect(closeTask).toHaveBeenCalledWith(87701, 'development', '203601');
    expect(markPass.mock.invocationCallOrder[0]).toBeLessThan(
      closeTask.mock.invocationCallOrder[0]
    );
    expect(result).toEqual(expect.objectContaining({
      workflowStatus: 'SUCCESS',
      cuStatus: 'Pass',
      writeStatus: 'VERIFIED',
      taskClosed: true,
      processingCompleted: true,
      concatenatedValue: 'JNJ_US',
    }));
  });

  it('finalizes an UNCHANGED output as a successful execution', async () => {
    execute.mockResolvedValue({
      ...verified,
      outputWrites: [{
        objectType: 'Project', objectId: 203601, fields: ['title'], action: 'UNCHANGED',
      }],
    });

    const result = await FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    );
    expect(result.workflowStatus).toBe('SUCCESS');
    expect(closeTask).toHaveBeenCalledTimes(1);
  });

  it('marks Fail and closes on a terminal BLOCKED result', async () => {
    execute.mockResolvedValue({
      ...verified,
      writeStatus: 'BLOCKED',
      writesCompleted: false,
      readyForConcatenation: false,
      concatenatedValue: null,
      outputWrites: [],
      reason: 'Input fields are not fully resolved',
    });

    const result = await FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    );
    expect(markFail).toHaveBeenCalledWith(
      203601, 'Input fields are not fully resolved', 'development'
    );
    expect(closeTask).toHaveBeenCalledTimes(1);
    expect(result).toEqual(expect.objectContaining({
      workflowStatus: 'FAILED', cuStatus: 'Fail', taskClosed: true,
      processingCompleted: true, writeStatus: 'BLOCKED',
    }));
  });

  it('marks Fail and closes after a non-retriable processing exception', async () => {
    resolve.mockRejectedValue(new Error('Invalid FCU output configuration'));

    const result = await FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    );
    expect(execute).not.toHaveBeenCalled();
    expect(markFail).toHaveBeenCalledWith(
      203601, 'Invalid FCU output configuration', 'development'
    );
    expect(closeTask).toHaveBeenCalledWith(87701, 'development', '203601');
    expect(result).toEqual(expect.objectContaining({
      workflowStatus: 'FAILED', writeStatus: 'ERROR', processingCompleted: true,
    }));
  });

  it('does not finalize retryable HTTP errors', async () => {
    const error = Object.assign(new Error('PM temporary error'), {
      response: { status: 503 },
    });
    execute.mockRejectedValue(error);

    await expect(FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    )).rejects.toThrow('PM temporary error');
    expect(markPass).not.toHaveBeenCalled();
    expect(markFail).not.toHaveBeenCalled();
    expect(closeTask).not.toHaveBeenCalled();
  });

  it('does not close when updating Pass status fails', async () => {
    markPass.mockRejectedValue(new Error('PM status update failed'));

    await expect(FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    )).rejects.toThrow('PM status update failed');
    expect(closeTask).not.toHaveBeenCalled();
    expect(markFail).not.toHaveBeenCalled();
  });

  it('does not claim completion when closing a successful task fails', async () => {
    closeTask.mockRejectedValue(new Error('Failed to close PM task'));

    await expect(FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    )).rejects.toThrow('Failed to close PM task');
    expect(markPass).toHaveBeenCalledTimes(1);
    expect(markFail).not.toHaveBeenCalled();
  });

  it('does not close when updating Fail status fails', async () => {
    execute.mockResolvedValue({
      ...verified,
      writeStatus: 'BLOCKED',
      writesCompleted: false,
      reason: 'Unresolved fields',
    });
    markFail.mockRejectedValue(new Error('PM status update failed'));

    await expect(FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    )).rejects.toThrow('PM status update failed');
    expect(closeTask).not.toHaveBeenCalled();
  });

  it('rejects a DRY_RUN result without updating status or closing a task', async () => {
    execute.mockResolvedValue({
      ...verified, writeStatus: 'DRY_RUN', writesCompleted: false,
    });

    await expect(FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    )).rejects.toThrow('FCU output is not verified');
    expect(markPass).not.toHaveBeenCalled();
    expect(markFail).not.toHaveBeenCalled();
    expect(closeTask).not.toHaveBeenCalled();
  });

  it.each(['dry_run', 'disabled', 'unexpected', ''])(
    'refuses task finalization in execution mode %s', async (mode) => {
      process.env.FCU_EXECUTION_MODE = mode;

      await expect(FieldConcatOutputOrchestrator.processAndFinalize(
        203601, 87701, 'development'
      )).rejects.toThrow('FCU task finalization is not permitted');
      expect(resolve).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(markPass).not.toHaveBeenCalled();
      expect(markFail).not.toHaveBeenCalled();
      expect(closeTask).not.toHaveBeenCalled();
    }
  );

  it('finalizes a live production run without legacy allowlists', async () => {
    process.env.NODE_ENV = 'production';
    const result = await FieldConcatOutputOrchestrator.processAndFinalize(
      203601, 87701, 'development'
    );

    expect(result.workflowStatus).toBe('SUCCESS');
    expect(markPass).toHaveBeenCalledTimes(1);
    expect(closeTask).toHaveBeenCalledTimes(1);
  });
});
