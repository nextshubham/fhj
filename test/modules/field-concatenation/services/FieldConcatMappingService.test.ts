import logger from '../../../utils/logger';
import {
  FieldConcatMappingRepository,
} from '../../../modules/field-concatenation/repositories/FieldConcatMappingRepository';
import {
  FieldConcatMappingService,
} from '../../../modules/field-concatenation/services/FieldConcatMappingService';

jest.mock('../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('../../../modules/field-concatenation/repositories/FieldConcatMappingRepository', () => ({
  FieldConcatMappingRepository: { findMappedValue: jest.fn() },
}));

describe('FieldConcatMappingService', () => {
  const findMappedValue = FieldConcatMappingRepository.findMappedValue as jest.Mock;
  const context = { correlationId: '1000', fieldId: '30802', objectType: 'Activity' };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('returns a stored mapping and logs the result', async () => {
    findMappedValue.mockResolvedValue('DZ');

    const result = await FieldConcatMappingService.resolve('Market', 'Algeria', context);

    expect(result).toBe('DZ');
    expect(findMappedValue).toHaveBeenCalledWith('Market', 'Algeria');
    expect(logger.info).toHaveBeenCalledWith({
      msg: 'FCU mapping-sheet lookup completed',
      options: expect.objectContaining({
        correlationId: '1000', outcome: 'FOUND',
      }),
    });
  });

  it.each([null, ''])('returns NP when mapping is missing or empty: %s', async (value) => {
    findMappedValue.mockResolvedValue(value);

    const result = await FieldConcatMappingService.resolve('Market', 'Unknown', context);

    expect(result).toBe('NP');
    expect(logger.info).toHaveBeenCalledWith({
      msg: 'FCU mapping-sheet lookup completed',
      options: expect.objectContaining({ outcome: 'FALLBACK_NP' }),
    });
  });

  it('logs database errors and returns a safe error to the caller', async () => {
    findMappedValue.mockRejectedValue(new Error('connection refused'));

    await expect(
      FieldConcatMappingService.resolve('Market', 'Algeria', context)
    ).rejects.toThrow('Mapping sheet lookup failed');

    expect(logger.error).toHaveBeenCalledWith({
      msg: 'FCU mapping-sheet lookup failed',
      options: expect.objectContaining({
        correlationId: '1000', stage: 'MAPPING_SHEET', error: 'connection refused',
      }),
    });
  });
});
