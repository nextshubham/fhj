import logger from '../../../../utils/logger';
import {
  FieldConcatProcessingService,
} from '../../../../modules/field-concatenation/services/FieldConcatProcessingService';
import {
  FieldConcatOutputWriteService,
} from '../../../../modules/field-concatenation/services/FieldConcatOutputWriteService';
import type {
  FieldConcatPmWriter,
} from '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

jest.mock('../../../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../../../modules/field-concatenation/services/FieldConcatProcessingService', () => ({
  FieldConcatProcessingService: { preview: jest.fn() },
}));

describe('FieldConcatOutputWriteService', () => {
  const preview = FieldConcatProcessingService.preview as jest.Mock;
  const get = jest.fn();
  const put = jest.fn();
  const pmWriter = { get, put } as unknown as FieldConcatPmWriter;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'development',
      FCU_ENABLE_OUTPUT_WRITES: 'false',
      FCU_WRITE_ALLOWED_ENVIRONMENTS: 'development',
      FCU_WRITE_ALLOWED_PROJECT_IDS: '1000',
    };

    preview.mockResolvedValue({
      projectId: 1000,
      taskId: 87701,
      activityId: 500,
      separator: '_',
      inputFieldCount: 1,
      outputFieldCount: 2,
      processingCompleted: false,
      fields: [],
      concatenatedValue: 'JNJ_DZ_2025',
      readyForConcatenation: true,
    });
  });

  afterAll(() => { process.env = originalEnv; });

  it('defaults to dry run without any PM calls', async () => {
    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    );

    expect(result.writeStatus).toBe('DRY_RUN');
    expect(result.processingCompleted).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('blocks unresolved concatenation', async () => {
    preview.mockResolvedValueOnce({
      ...(await preview()),
      readyForConcatenation: false,
      concatenatedValue: null,
    });
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    );
    expect(result.writeStatus).toBe('BLOCKED');
    expect(put).not.toHaveBeenCalled();
  });

  it('updates and verifies both Project and Activity TextEA outputs', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    get
      .mockResolvedValueOnce({ extendedAttributes: [] })
      .mockResolvedValueOnce({ extendedAttributes: [
        { extAttributeId: 50001, value: 'JNJ_DZ_2025' },
      ] })
      .mockResolvedValueOnce({ extendedAttributes: [] })
      .mockResolvedValueOnce({ extrAttr50002: 'JNJ_DZ_2025' });
    put.mockResolvedValue(undefined);

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    );

    expect(result.writeStatus).toBe('VERIFIED');
    expect(result.writesCompleted).toBe(true);
    expect(result.processingCompleted).toBe(false);
    expect(put).toHaveBeenNthCalledWith(
      1, 'Project', 1000, { extrAttr50001: 'JNJ_DZ_2025' }, 'development'
    );
    expect(put).toHaveBeenNthCalledWith(
      2, 'Activity', 500, { extrAttr50002: 'JNJ_DZ_2025' }, 'development'
    );
  });

  it('avoids rewriting unchanged fields', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    preview.mockResolvedValueOnce({
      ...(await preview()), outputFieldCount: 1,
    });
    get.mockResolvedValue({ extrAttr50001: 'JNJ_DZ_2025' });

    const result = await FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', pmWriter
    );

    expect(result.outputWrites[0].action).toBe('UNCHANGED');
    expect(put).not.toHaveBeenCalled();
  });

  it('raises an error when Aprimo read-back differs', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    preview.mockResolvedValueOnce({
      ...(await preview()), outputFieldCount: 1,
    });
    get.mockResolvedValueOnce({}).mockResolvedValueOnce({});
    put.mockResolvedValue(undefined);

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', '50001|TextEA|Project', pmWriter
    )).rejects.toThrow('read-back verification failed');
    expect(logger.error).toHaveBeenCalled();
  });

  it('fails closed for projects outside allowlist', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    process.env.FCU_WRITE_ALLOWED_PROJECT_IDS = '9000';

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    )).rejects.toThrow('not allowed');
    expect(put).not.toHaveBeenCalled();
  });

  it('fails closed in production', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    process.env.NODE_ENV = 'production';

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    )).rejects.toThrow('not allowed');
    expect(put).not.toHaveBeenCalled();
  });

  it('does not send unverified system-field PUTs', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    preview.mockResolvedValueOnce({
      ...(await preview()), outputFieldCount: 1,
    });

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development', 'name|Text|Task', pmWriter
    )).rejects.toThrow('System-field writes require');
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects missing Activity IDs before writing', async () => {
    process.env.FCU_ENABLE_OUTPUT_WRITES = 'true';
    preview.mockResolvedValueOnce({
      ...(await preview()), activityId: undefined,
    });

    await expect(FieldConcatOutputWriteService.execute(
      1000, 87701, 'development',
      '50001|TextEA|Project,50002|TextEA|Activity', pmWriter
    )).rejects.toThrow('Missing Activity ID');
    expect(put).not.toHaveBeenCalled();
  });
});
