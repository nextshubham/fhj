import {
  FieldConcatTransformationService,
} from '../../../../modules/field-concatenation/services/FieldConcatTransformationService';

describe('FieldConcatTransformationService', () => {
  describe('no transformation', () => {
    it.each(['', 'NA', 'None', ' none '])('preserves the value for %p', (operation) => {
      expect(FieldConcatTransformationService.apply('GLOBAL', operation)).toBe('GLOBAL');
    });
  });

  describe('Trim operation', () => {
    it.each(['Trim(10)', 'Trim:10', 'Trim-10', ' trim - 10 '])(
      'supports %p',
      (operation) => {
        expect(FieldConcatTransformationService.apply('ABCDEFGHIJKLM', operation))
          .toBe('ABCDEFGHIJ');
      }
    );

    it('allows zero length', () => {
      expect(FieldConcatTransformationService.apply('ABC', 'Trim-0')).toBe('');
    });
  });

  describe('Dec operation', () => {
    it.each(['Dec(0)', 'Dec:0', 'Dec-0', ' dec - 0 '])(
      'supports integer formatting with %p',
      (operation) => {
        expect(FieldConcatTransformationService.apply('1000', operation)).toBe('1000');
      }
    );

    it.each(['Dec(2)', 'Dec:2', 'Dec-2', 'Decimal(2)', 'Decimal-2'])(
      'supports two decimal places with %p',
      (operation) => {
        expect(FieldConcatTransformationService.apply('1234', operation)).toBe('1234.00');
      }
    );

    it('rounds fractional values', () => {
      expect(FieldConcatTransformationService.apply('123.456', 'Dec-2'))
        .toBe('123.46');
      expect(FieldConcatTransformationService.apply('999.996', 'Dec-2'))
        .toBe('1000.00');
      expect(FieldConcatTransformationService.apply('10.5', 'Dec-0'))
        .toBe('11');
    });

    it('does not return negative zero', () => {
      expect(FieldConcatTransformationService.apply('-0.004', 'Dec-2'))
        .toBe('0.00');
    });

    it('rejects nonnumeric values and excessive precision', () => {
      expect(() => FieldConcatTransformationService.apply('ABC', 'Dec-2'))
        .toThrow('Dec operation requires a numeric value');
      expect(() => FieldConcatTransformationService.apply('1', 'Dec-21'))
        .toThrow('Dec precision must not exceed 20');
    });
  });

  describe('Extract operation', () => {
    const date = '2025-04-15T00:00:00Z';

    it.each([
      ['ExtractYear', '2025'],
      ['Extract(Year)', '2025'],
      ['ExtractMonth', '04'],
      ['Extract(Month)', '04'],
      ['ExtractDate', '2025-04-15'],
      ['Extract(Date)', '2025-04-15'],
    ])('supports %s', (operation, expected) => {
      expect(FieldConcatTransformationService.apply(date, operation)).toBe(expected);
    });

    it('rejects invalid dates', () => {
      expect(() => FieldConcatTransformationService.apply('invalid', 'ExtractYear'))
        .toThrow('Extract operation requires a valid date');
    });
  });

  describe('Date operation — Java-compatible date normalization', () => {
    it.each([
      ['2025-06-06T00:00:00.000Z', '2025-06-06'],
      ['2025-06-06T10:30:00+05:30', '2025-06-06'],
      ['2025-01-01T00:30:00+05:30', '2025-01-01'],
      ['2025-12-31T23:45:00-07:00', '2025-12-31'],
      ['2025-06-06T10:30:00', '2025-06-06'],
      ['2025-06-06', '2025-06-06'],
      ['2024-02-29', '2024-02-29'],
      [' 2025-06-06T10:30:00.123+05:30 ', '2025-06-06'],
    ])('formats %p as %s', (value, expected) => {
      expect(FieldConcatTransformationService.apply(value, 'Date')).toBe(expected);
    });

    it('accepts case-insensitive Date operation', () => {
      expect(FieldConcatTransformationService.apply('2025-06-06', ' date '))
        .toBe('2025-06-06');
    });

    it.each([
      '',
      'invalid',
      '2025-02-29',
      '2025-13-01',
      '2025-04-31',
      '2025-06-06T24:00:00Z',
      '2025-06-06T10:65:00Z',
      '2025-06-06T10:30:00+19:00',
    ])('rejects invalid ISO date %p', (value) => {
      expect(() => FieldConcatTransformationService.apply(value, 'Date'))
        .toThrow('Date operation requires a valid ISO date');
    });
  });

  it.each(['Trim10', 'Dec/2', 'Unknown', 'UseMappingSheet'])(
    'rejects unsupported operation %p',
    (operation) => {
      expect(() => FieldConcatTransformationService.apply('123', operation))
        .toThrow(`Unsupported FCU operation: ${operation}`);
    }
  );
});
