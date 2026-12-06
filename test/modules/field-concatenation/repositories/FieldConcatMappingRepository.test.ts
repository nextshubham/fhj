import { getPostgresPool } from '../../../database/postgresPool';
import {
  FieldConcatMappingRepository,
} from '../../../modules/field-concatenation/repositories/FieldConcatMappingRepository';

jest.mock('../../../database/postgresPool', () => ({
  getPostgresPool: jest.fn(),
}));

describe('FieldConcatMappingRepository', () => {
  const query = jest.fn();

  beforeEach(() => {
    jest.resetAllMocks();
    (getPostgresPool as jest.Mock).mockReturnValue({ query });
  });

  it('uses parameterized SQL against the confirmed mapping table', async () => {
    query.mockResolvedValue({ rows: [{ mapped_value: 'DZ' }] });

    const result = await FieldConcatMappingRepository.findMappedValue('Market', 'Algeria');

    expect(result).toBe('DZ');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('public.field_concatenation_attachment_data_mapping'),
      ['Market', 'Algeria']
    );
    expect(query.mock.calls[0][0]).toContain('actual_type = $1');
    expect(query.mock.calls[0][0]).toContain('actual_value = $2');
  });

  it('returns null when no matching row exists', async () => {
    query.mockResolvedValue({ rows: [] });

    await expect(
      FieldConcatMappingRepository.findMappedValue('Market', 'Unknown')
    ).resolves.toBeNull();
  });

  it('propagates database errors for the service to handle', async () => {
    query.mockRejectedValue(new Error('database unavailable'));

    await expect(
      FieldConcatMappingRepository.findMappedValue('Market', 'Algeria')
    ).rejects.toThrow('database unavailable');
  });
});
