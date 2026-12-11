import logger from '../../../../utils/logger';
import { FieldConcatProcessingService } from
  '../../../../modules/field-concatenation/services/FieldConcatProcessingService';
import { FieldConcatOutputWriteService } from
  '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService';
import type { FieldConcatPmWriter } from
  '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

jest.mock('../../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock(
  '../../../../modules/field-concatenation/services/FieldConcatProcessingService',
  () => ({ FieldConcatProcessingService: { preview: jest.fn() } })
);

describe('FieldConcatOutputWriteService', () => {
  const preview = FieldConcatProcessingService.preview as jest.Mock;
  const get = jest.fn();
  const put = jest.fn();
  const writer: FieldConcatPmWriter = { get, put };
  const env = process.env;

  const previewResult = (overrides: Record<string, unknown> = {}) => ({
    projectId: 1000,
    taskId: 87701,
    activityId: 3000,
    inputFieldCount: 1,
    outputFieldCount: 1,
    separator: '_',
    fields: [],
    concatenatedValue: 'JNJ_DZ_2025',
    readyForConcatenation: true,
    processingCompleted: false,
    ...overrides,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {
      ...env,
      NODE_ENV: 'development',
      FCU_EXECUTION_MODE: 'live',
    };
    preview.mockResolvedValue(previewResult());
  });

  afterAll(() => {
    process.env = env;
  });

  it('does not call PM when running in dry_run mode', async () => {
    process.env.FCU_EXECUTION_MODE = 'dry_run';
    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    );

    expect(result.writeStatus).toBe('DRY_RUN');
    expect(result.writesCompleted).toBe(false);
    expect(result.processingCompleted).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('never writes regular Text fields in dry_run mode', async () => {
    process.env.FCU_EXECUTION_MODE = 'dry_run';
    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    );

    expect(result.writeStatus).toBe('DRY_RUN');
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('blocks unresolved concatenation without contacting PM', async () => {
    preview.mockResolvedValue(previewResult({
      readyForConcatenation: false, concatenatedValue: null,
    }));

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    );

    expect(result.writeStatus).toBe('BLOCKED');
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('preserves other Project EAs while updating the selected attribute', async () => {
    get.mockResolvedValueOnce({ extendedAttributes: [
      { eaId: '50001', eaValue: 'OLD', attributeName: 'extrAttr50001' },
      { eaId: '50002', eaValue: 'KEEP', attributeName: 'extrAttr50002' },
    ] }).mockResolvedValueOnce({ extendedAttributes: [
      { eaId: '50001', eaValue: 'JNJ_DZ_2025' },
      { eaId: '50002', eaValue: 'KEEP' },
    ] });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    );

    expect(put).toHaveBeenCalledWith('Project', 1000, {
      extendedAttributes: [
        { eaId: '50001', eaValue: 'JNJ_DZ_2025', attributeName: 'extrAttr50001' },
        { eaId: '50002', eaValue: 'KEEP', attributeName: 'extrAttr50002' },
      ],
    }, 'development');
    expect(result.writeStatus).toBe('VERIFIED');
    expect(result.writesCompleted).toBe(true);
    expect(result.processingCompleted).toBe(false);
  });

  it('appends missing Activity EA without dropping existing values', async () => {
    get.mockResolvedValueOnce({ extendedAttributes: [
      { eaId: '70002', eaValue: 'KEEP' },
    ] }).mockResolvedValueOnce({ extendedAttributes: [
      { eaId: '70002', eaValue: 'KEEP' },
      { eaId: '50001', eaValue: 'JNJ_DZ_2025' },
    ] });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Activity', writer
    );

    expect(put).toHaveBeenCalledWith('Activity', 3000, {
      extendedAttributes: [
        { eaId: '70002', eaValue: 'KEEP' },
        { eaId: '50001', eaValue: 'JNJ_DZ_2025', attributeName: 'extrAttr50001' },
      ],
    }, 'development');
    expect(result.writeStatus).toBe('VERIFIED');
  });

  it('skips PUT when the existing value already matches', async () => {
    get.mockResolvedValue({ extendedAttributes: [
      { eaId: '50001', eaValue: 'JNJ_DZ_2025' },
    ] });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    );

    expect(result.outputWrites[0].action).toBe('UNCHANGED');
    expect(put).not.toHaveBeenCalled();
  });

  it('writes multiple configured Project EAs in one request', async () => {
    preview.mockResolvedValue(previewResult({ outputFieldCount: 2 }));
    get.mockResolvedValueOnce({ extendedAttributes: [] })
      .mockResolvedValueOnce({ extendedAttributes: [
        { eaId: '50001', eaValue: 'JNJ_DZ_2025' },
        { eaId: '50002', eaValue: 'JNJ_DZ_2025' },
      ] });

    await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Project', writer
    );

    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][2].extendedAttributes).toHaveLength(2);
  });

  it('uses the Java-style Task field key for direct Task updates', async () => {
    get.mockResolvedValueOnce({ '50001': 'OLD' })
      .mockResolvedValueOnce({ '50001': 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Task', writer
    );

    expect(put).toHaveBeenCalledWith(
      'Task', 87701, { '50001': 'JNJ_DZ_2025' }, 'development'
    );
    expect(result.writeStatus).toBe('VERIFIED');
  });

  it('does not send a destructive EA body when the GET array is missing', async () => {
    get.mockResolvedValue({ projectId: 1000 });

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    )).rejects.toThrow('Missing Project extendedAttributes');
    expect(put).not.toHaveBeenCalled();
  });

  it('fails when the Aprimo read-back does not match', async () => {
    get.mockResolvedValue({ extendedAttributes: [
      { eaId: '50001', eaValue: 'OLD' },
    ] });

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    )).rejects.toThrow('Aprimo output read-back verification failed');
    expect(logger.error).toHaveBeenCalledWith({
      msg: 'FCU output write failed',
      options: expect.objectContaining({ stage: 'OUTPUT_WRITE' }),
    });
  });

  it('propagates failed PUT requests without claiming verification', async () => {
    get.mockResolvedValue({ extendedAttributes: [] });
    put.mockRejectedValue(new Error('PM unavailable'));

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    )).rejects.toThrow('PM unavailable');
  });

  it.each(['disabled', 'unexpected', ''])(
    'rejects execution mode %s without reading or writing PM', async (mode) => {
      process.env.FCU_EXECUTION_MODE = mode;

      await expect(FieldConcatOutputWriteService.execute(
        1000, 87701, 'development', '50001|TextEA|Project', writer
      )).rejects.toThrow('FCU output processing is disabled');
      expect(preview).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
    }
  );

  it('allows live output writing in production without legacy allowlists', async () => {
    process.env.NODE_ENV = 'production';
    get.mockResolvedValueOnce({ title: 'OLD' })
      .mockResolvedValueOnce({ title: 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    );

    expect(result.writeStatus).toBe('VERIFIED');
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('updates the Project title with the concatenated value', async () => {
    get.mockResolvedValueOnce({ title: 'OLD' })
      .mockResolvedValueOnce({ title: 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    );

    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(
      'Project', 1000, { title: 'JNJ_DZ_2025' }, 'development'
    );
    expect(result.writeStatus).toBe('VERIFIED');
    expect(result.writesCompleted).toBe(true);
    expect(result.processingCompleted).toBe(false);
    expect(result.outputWrites).toEqual([{
      objectType: 'Project', objectId: 1000, fields: ['title'], action: 'UPDATED',
    }]);
  });

  it('skips PUT when the Project title already matches', async () => {
    get.mockResolvedValue({ title: 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    );

    expect(result.writeStatus).toBe('VERIFIED');
    expect(result.outputWrites[0].action).toBe('UNCHANGED');
    expect(get).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
  });

  it('updates a regular Activity Text field using its field name', async () => {
    get.mockResolvedValueOnce({ title: 'OLD' })
      .mockResolvedValueOnce({ title: 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Activity', writer
    );

    expect(put).toHaveBeenCalledWith(
      'Activity', 3000, { title: 'JNJ_DZ_2025' }, 'development'
    );
    expect(result.outputWrites[0].action).toBe('UPDATED');
  });

  it('writes Project Text and TextEA fields without dropping other EAs', async () => {
    preview.mockResolvedValue(previewResult({ outputFieldCount: 2 }));
    get.mockResolvedValueOnce({
      title: 'OLD',
      extendedAttributes: [
        { eaId: '50001', eaValue: 'OLD', attributeName: 'extrAttr50001' },
        { eaId: '50002', eaValue: 'KEEP', attributeName: 'extrAttr50002' },
      ],
    }).mockResolvedValueOnce({
      title: 'JNJ_DZ_2025',
      extendedAttributes: [
        { eaId: '50001', eaValue: 'JNJ_DZ_2025' },
        { eaId: '50002', eaValue: 'KEEP' },
      ],
    });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      'title|Text|Project,50001|TextEA|Project', writer
    );

    expect(put).toHaveBeenCalledWith('Project', 1000, {
      title: 'JNJ_DZ_2025',
      extendedAttributes: [
        { eaId: '50001', eaValue: 'JNJ_DZ_2025', attributeName: 'extrAttr50001' },
        { eaId: '50002', eaValue: 'KEEP', attributeName: 'extrAttr50002' },
      ],
    }, 'development');
    expect(result.outputWrites[0].fields).toEqual(['title', '50001']);
  });

  it('rejects Project Text writes when Aprimo read-back does not match', async () => {
    get.mockResolvedValue({ title: 'OLD' });

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    )).rejects.toThrow('Aprimo output read-back verification failed');
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('propagates failed Project Text PUT requests', async () => {
    get.mockResolvedValue({ title: 'OLD' });
    put.mockRejectedValue(new Error('PM unavailable'));

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Project', writer
    )).rejects.toThrow('PM unavailable');
  });

  it('rejects unsupported output data types', async () => {
    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|NumericEA|Project', writer
    )).rejects.toThrow('Unsupported FCU output data type: NumericEA');
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects regular Task Text writes until they are verified', async () => {
    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'title|Text|Task', writer
    )).rejects.toThrow('Unsupported FCU output type for Aprimo write');
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects missing Activity IDs before attempting writes', async () => {
    preview.mockResolvedValue(previewResult({ activityId: undefined }));

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Activity', writer
    )).rejects.toThrow('Missing Activity ID');
    expect(get).not.toHaveBeenCalled();
  });

  it('detects mismatched output configuration counts', async () => {
    preview.mockResolvedValue(previewResult({ outputFieldCount: 2 }));

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', writer
    )).rejects.toThrow('FCU output configuration count does not match preview');
  });
});
