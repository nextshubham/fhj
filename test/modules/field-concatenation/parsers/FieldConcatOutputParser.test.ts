import {
  FieldConcatOutputParser,
} from '../../../../modules/field-concatenation/parsers/FieldConcatOutputParser';

describe('FieldConcatOutputParser', () => {
  it('parses the Java output parameter format', () => {
    expect(FieldConcatOutputParser.parse(
      '50001|TextEA|Project,50002|TextEA|Activity,name|Text|Task'
    )).toEqual([
      { fieldId: '50001', dataType: 'TextEA', objectType: 'Project' },
      { fieldId: '50002', dataType: 'TextEA', objectType: 'Activity' },
      { fieldId: 'name', dataType: 'Text', objectType: 'Task' },
    ]);
  });

  it('rejects duplicate outputs', () => {
    expect(() => FieldConcatOutputParser.parse(
      '50001|TextEA|Project,50001|TextEA|Project'
    )).toThrow('Duplicate FCU output');
  });

  it.each([
    '',
    'bad|TextEA|Project',
    '50001|NumericEA|Project',
    '50001|TextEA|Constant',
    '50001|TextEA',
  ])('rejects invalid configuration %s', (value) => {
    expect(() => FieldConcatOutputParser.parse(value)).toThrow();
  });
});
