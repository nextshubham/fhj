import { PmProjectService } from '../../../../services/pmProjectService';
import { FieldConcatConfigParser } from
  '../../../../modules/field-concatenation/parsers/FieldConcatConfigParser';
import { FieldConcatenationService } from
  '../../../../modules/field-concatenation/services/FieldConcatenationService';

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

describe('FieldConcatenationService project configuration', () => {
  const getProjectDetails = PmProjectService.getProjectDetails as jest.Mock;
  const resolve = FieldConcatConfigParser.resolve as jest.Mock;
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
      output: [{ fieldId: 'title', dataType: 'Text', objectType: 'Project' }],
    });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('resolves the configured input and output fields', async () => {
    const result = await FieldConcatenationService.resolveProjectConfiguration(
      1000, 87701, 'development'
    );

    expect(getProjectDetails).toHaveBeenCalledWith(1000, 'development');
    expect(resolve).toHaveBeenCalledWith(
      expect.any(Array), '50000', '50010'
    );
    expect(result.config.output).toEqual([
      { fieldId: 'title', dataType: 'Text', objectType: 'Project' },
    ]);
  });

  it('rejects missing EA IDs before accessing Aprimo', async () => {
    delete process.env.OUTPUT_PARAMETER_EA_ID;

    await expect(FieldConcatenationService.resolveProjectConfiguration(
      1000, 87701, 'development'
    )).rejects.toThrow('OUTPUT_PARAMETER_EA_ID is not configured');
    expect(getProjectDetails).not.toHaveBeenCalled();
  });
});
