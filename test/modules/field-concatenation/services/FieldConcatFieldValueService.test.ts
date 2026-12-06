import type { FieldConcatInfo } from '../../../../modules/field-concatenation/models/FieldConcatInfo';
import {
  FieldConcatFieldValueService,
} from '../../../../modules/field-concatenation/services/FieldConcatFieldValueService';

const configFor = (
  fieldId: string,
  dataType: string,
  objectType = 'Activity',
  fieldLogic = ''
): FieldConcatInfo => ({
  separator: '_',
  inputConcatFields: [{ fieldId, fieldName: '', dataType, objectType, fieldLogic }],
  output: [],
});

const contextFor = (activity: unknown) => ({
  projectId: 203601,
  taskId: 2301827,
  activityId: 243901,
  project: {},
  task: {},
  activity,
});


const legacyConfiguration: FieldConcatInfo = {
  separator: '_',
  inputConcatFields: [
    {
      fieldId: '20401',
      fieldName: 'Brand',
      dataType: 'PicklistEA',
      objectType: 'Activity',
      fieldLogic: 'UseMappingSheet',
    },
    {
      fieldId: 'beginDate',
      fieldName: 'Year',
      dataType: 'Text',
      objectType: 'Activity',
      fieldLogic: 'ExtractYear',
    },
    {
      fieldId: 'GLOBAL',
      fieldName: '',
      dataType: 'Text',
      objectType: 'Constant',
      fieldLogic: 'NA',
    },
    {
      fieldId: '55',
      fieldName: '',
      dataType: 'TextEA',
      objectType: 'Project',
      fieldLogic: '',
    },
    {
      fieldId: '777',
      fieldName: '',
      dataType: 'NumericEA',
      objectType: 'Task',
      fieldLogic: '',
    },
  ],
  output: [{ fieldId: '700', dataType: 'TextEA', objectType: 'Project' }],
};

describe('FieldConcatFieldValueService', () => {
  it('collects every selected encoded item ID for a multiselect Activity EA', () => {
    const activity = {
      multipleValueExtendedAttributes: [
        { parentId: 243901, extAttributeId: 38001, encodedListItemId: 48746 },
        { parentId: 243901, extAttributeId: 38001, encodedListItemId: 48770 },
        { parentId: 243901, extAttributeId: 38001, encodedListItemId: 48776 },
        { parentId: 243901, extAttributeId: 99999, encodedListItemId: 12345 },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiselectPicklistEA'),
      contextFor(activity)
    );

    expect(result).toEqual(expect.objectContaining({
      fieldId: '38001',
      status: 'PENDING_WEB_REPORT',
      pendingSteps: ['WEB_REPORT'],
      rawValue: ['48746', '48770', '48776'],
    }));
  });


  it('also accepts the legacy multiValueExtendedAttributes collection name', () => {
    const activity = {
      multiValueExtendedAttributes: [
        { eaId: 38001, eaValue: 48746 },
        { eaId: 38001, eaValue: 48770 },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiselectPicklistEA'),
      contextFor(activity)
    );

    expect(result.rawValue).toEqual(['48746', '48770']);
  });

  it('supports the MultiValuePicklistEA name', () => {
    const activity = {
      multipleValueExtendedAttributes: [
        { extAttributeId: '38001', encodedListItemId: 48746 },
        { extAttributeId: '38001', encodedListItemId: 48770 },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiValuePicklistEA'),
      contextFor(activity)
    );

    expect(result.rawValue).toEqual(['48746', '48770']);
  });

  it('supports existing eaId and eaValues records for multiselects', () => {
    const activity = {
      multipleValueExtendedAttributes: [
        { eaId: 38001, eaValues: [10, 20] },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiselectPicklistEA'),
      contextFor(activity)
    );

    expect(result.rawValue).toEqual(['10', '20']);
  });

  it('prioritizes multi-value records over single-value records for multiselect EAs', () => {
    const activity = {
      extendedAttributes: [{ eaId: 38001, eaValue: 999 }],
      multipleValueExtendedAttributes: [
        { extAttributeId: 38001, encodedListItemId: 48746 },
        { extAttributeId: 38001, encodedListItemId: 48770 },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiselectPicklistEA'),
      contextFor(activity)
    );

    expect(result.rawValue).toEqual(['48746', '48770']);
  });

  it('preserves legacy single-value eaId and eaValue extraction', () => {
    const activity = { extendedAttributes: [{ eaId: 44903, eaValue: 'Example title' }] };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('44903', 'TextEA'),
      contextFor(activity)
    );

    expect(result).toEqual(expect.objectContaining({
      status: 'RAW_VALUE',
      rawValue: 'Example title',
    }));
  });

  it('reads a single PicklistEA encoded item ID without turning it into an array', () => {
    const activity = {
      extendedAttributes: [{ extAttributeId: 30802, encodedListItemId: 55001 }],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('30802', 'PicklistEA', 'Activity', 'UseMappingSheet'),
      contextFor(activity)
    );

    expect(result).toEqual(expect.objectContaining({
      status: 'PENDING_WEB_REPORT',
      pendingSteps: ['WEB_REPORT', 'MAPPING_SHEET'],
      rawValue: '55001',
    }));
  });

  it('marks an absent multiselect EA as MISSING', () => {
    const activity = {
      multipleValueExtendedAttributes: [
        { extAttributeId: 99999, encodedListItemId: 12345 },
      ],
    };

    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('38001', 'MultiselectPicklistEA'),
      contextFor(activity)
    );

    expect(result.status).toBe('MISSING');
    expect(result.rawValue).toBeUndefined();
  });

  it('preserves direct system field extraction', () => {
    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('activityId', 'Text'),
      contextFor({ name: 'Activity' })
    );

    expect(result).toEqual(expect.objectContaining({
      status: 'RAW_VALUE',
      rawValue: '243901',
    }));
  });

  it('preserves Constant field extraction', () => {
    const [result] = FieldConcatFieldValueService.previewFields(
      configFor('GLOBAL', 'Text', 'Constant', 'NA'),
      contextFor({})
    );

    expect(result).toEqual(expect.objectContaining({
      status: 'CONSTANT',
      rawValue: 'GLOBAL',
    }));
  });

  it('preserves the original five-field extraction order and pending steps', () => {
    const fields = FieldConcatFieldValueService.previewFields(legacyConfiguration, {
      projectId: 1000,
      taskId: 87701,
      activityId: 300,
      project: { extendedAttributes: [{ eaId: 55, eaValue: 'Campaign' }] },
      task: { extendedAttributes: [{ eaId: 777, eaValue: 13.5 }] },
      activity: {
        beginDate: '2026-11-25T00:00:00Z',
        extendedAttributes: [{ eaId: 20401, eaValue: '1234' }],
      },
    });

    expect(fields.map((field) => field.fieldId)).toEqual([
      '20401', 'beginDate', 'GLOBAL', '55', '777',
    ]);
    expect(fields[0]).toEqual(expect.objectContaining({
      status: 'PENDING_WEB_REPORT',
      rawValue: '1234',
      pendingSteps: ['WEB_REPORT', 'MAPPING_SHEET'],
    }));
    expect(fields[1]).toEqual(expect.objectContaining({
      status: 'RAW_VALUE',
      rawValue: '2026-11-25T00:00:00Z',
      pendingSteps: ['TRANSFORMATION'],
    }));
    expect(fields[2]).toEqual(expect.objectContaining({
      status: 'CONSTANT',
      rawValue: 'GLOBAL',
    }));
    expect(fields[3].rawValue).toBe('Campaign');
    expect(fields[4].rawValue).toBe('13.5');
  });

  it('preserves missing-EA reporting for the original full configuration', () => {
    const fields = FieldConcatFieldValueService.previewFields(legacyConfiguration, {
      projectId: 1000,
      taskId: 87701,
      project: {},
      task: {},
      activity: {},
    });

    expect(fields[0].status).toBe('MISSING');
    expect(fields[3].status).toBe('MISSING');
  });

  it('supports the exact original legacy multiValueExtendedAttributes eaValues format', () => {
    const config: FieldConcatInfo = {
      separator: '',
      inputConcatFields: [{
        fieldId: '5',
        fieldName: 'Markets',
        dataType: 'MultiselectPicklistEA',
        objectType: 'Activity',
        fieldLogic: '',
      }],
      output: [],
    };

    const fields = FieldConcatFieldValueService.previewFields(config, {
      projectId: 1000,
      taskId: 87701,
      project: {},
      task: {},
      activity: {
        multiValueExtendedAttributes: [{ eaId: 5, eaValues: [123, 456] }],
      },
    });

    expect(fields[0]).toEqual(expect.objectContaining({
      rawValue: ['123', '456'],
      status: 'PENDING_WEB_REPORT',
    }));
  });
});
