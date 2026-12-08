export type FieldConcatOutputObjectType = 'Project' | 'Activity' | 'Task';
export type FieldConcatOutputDataType = 'TextEA' | 'Text';

export interface FieldConcatOutputTarget {
  fieldId: string;
  dataType: FieldConcatOutputDataType;
  objectType: FieldConcatOutputObjectType;
}

export type FieldConcatWriteAction = 'UPDATED' | 'UNCHANGED';

export interface FieldConcatWriteRecord {
  objectType: FieldConcatOutputObjectType;
  objectId: number;
  fields: string[];
  action: FieldConcatWriteAction;
}
