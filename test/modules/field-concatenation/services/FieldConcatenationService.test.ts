import { PmProjectService } from '../../../../services/pmProjectService';
import { FieldConcatConfigParser } from
  '../../../../modules/field-concatenation/parsers/FieldConcatConfigParser';
import { FieldConcatenationService } from
  '../../../../modules/field-concatenation/services/FieldConcatenationService';
import { FieldConcatOutputWriteService } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService';
import { FieldConcatPmWriteClient } from
  '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

jest.mock('../../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../../../services/pmProjectService', () => ({
  PmProjectService: { getProjectDetails: jest.fn() },
}));

jest.mock('../../../../modules/field-concatenation/parsers/FieldConcatConfigParser', () => ({
  FieldConcatConfigParser: { resolve: jest.fn() },
}));

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService',
  () => ({ FieldConcatOutputWriteService: { execute: jest.fn() } })
);

describe('FieldConcatenationService Day 6 integration', () => {
  const getProjectDetails = PmProjectService.getProjectDetails as jest.Mock;
  const resolve = FieldConcatConfigParser.resolve as jest.Mock;
  const execute = FieldConcatOutputWriteService.execute as jest.Mock;
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {
      ...originalEnv,
      INPUT_PARAMETER_EA_ID: '50000',
      OUTPUT_PARAMETER_EA_ID: '50010',
    };
    getProjectDetails.mockResolvedValue({
      extendedAttributes: [
        { eaId: '50000', eaValue: 'input' },
        { eaId: '50010', eaValue: 'output' },
      ],
    });
    resolve.mockReturnValue({
      separator: '_',
      inputConcatFields: [],
      output: [{ fieldId: '50001', dataType: 'TextEA', objectType: 'Project' }],
    });
    execute.mockResolvedValue({ writeStatus: 'DRY_RUN', writesCompleted: false });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('reuses the existing project configuration and passes it to Day 6', async () => {
    const result = await FieldConcatenationService.processOutput(
      1000, 87701, 'development'
    );

    expect(getProjectDetails).toHaveBeenCalledWith(1000, 'development');
    expect(resolve).toHaveBeenCalledWith(
      expect.any(Array), '50000', '50010'
    );
    expect(execute).toHaveBeenCalledWith(
      1000, 87701, 'development', '50001|TextEA|Project',
      expect.any(FieldConcatPmWriteClient)
    );
    expect(result.writeStatus).toBe('DRY_RUN');
  });

  it('rejects missing EA IDs before accessing Aprimo', async () => {
    delete process.env.OUTPUT_PARAMETER_EA_ID;

    await expect(FieldConcatenationService.processOutput(
      1000, 87701, 'development'
    )).rejects.toThrow('OUTPUT_PARAMETER_EA_ID is not configured');
    expect(getProjectDetails).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
});
