import { FieldConcatenationService } from
  '../../../../modules/field-concatenation/services/FieldConcatenationService';
import { FieldConcatOutputWriteService } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService';
import { FieldConcatOutputOrchestrator } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputOrchestrator';
import { FieldConcatPmWriteClient } from
  '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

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

  beforeEach(() => {
    jest.resetAllMocks();
    resolve.mockResolvedValue({
      config: {
        output: [{ fieldId: 'title', dataType: 'Text', objectType: 'Project' }],
      },
    });
    execute.mockResolvedValue({ writeStatus: 'DRY_RUN', writesCompleted: false });
  });

  it('passes the resolved output configuration and shared PM writer', async () => {
    const result = await FieldConcatOutputOrchestrator.processOutput(
      203601, 87701, 'development'
    );

    expect(resolve).toHaveBeenCalledWith(203601, 87701, 'development');
    expect(execute).toHaveBeenCalledWith(
      203601, 87701, 'development', 'title|Text|Project',
      expect.any(FieldConcatPmWriteClient)
    );
    expect(result.writeStatus).toBe('DRY_RUN');
  });

  it('does not invoke writes when configuration resolution fails', async () => {
    resolve.mockRejectedValue(new Error('Invalid FCU output configuration'));

    await expect(FieldConcatOutputOrchestrator.processOutput(
      203601, 87701, 'development'
    )).rejects.toThrow('Invalid FCU output configuration');
    expect(execute).not.toHaveBeenCalled();
  });
});
