import {
  FieldConcatPmWriteClient,
} from '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';
import type {
  FieldConcatPmTransport,
} from '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

describe('FieldConcatPmWriteClient', () => {
  const get = jest.fn();
  const put = jest.fn();
  const transport: FieldConcatPmTransport = { get, put };
  const client = new FieldConcatPmWriteClient(transport);

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it.each([
    ['Project', 'api/projects/1000'],
    ['Activity', 'api/activities/1000'],
    ['Task', 'api/tasks/1000'],
  ] as const)('uses the confirmed %s PM endpoint', async (objectType, path) => {
    get.mockResolvedValue({ extendedAttributes: [] });
    await client.get(objectType, 1000, 'development');
    expect(get).toHaveBeenCalledWith(path, 'development');
  });

  it('unwraps an Axios-style response for compatibility', async () => {
    get.mockResolvedValue({ data: { projectId: 1000 } });

    await expect(client.get('Project', 1000, 'development'))
      .resolves.toEqual({ projectId: 1000 });
  });

  it('forwards structured EA arrays unchanged', async () => {
    put.mockResolvedValue(undefined);
    const body = {
      extendedAttributes: [
        { eaId: '50001', eaValue: 'A', attributeName: 'extrAttr50001' },
      ],
    };

    await client.put('Project', 1000, body, 'development');
    expect(put).toHaveBeenCalledWith('api/projects/1000', body, 'development');
  });

  it('forwards a Project title update as a regular Text field', async () => {
    put.mockResolvedValue(undefined);

    await client.put('Project', 1000, { title: 'TEST_PROJECT_TITLE' }, 'development');

    expect(put).toHaveBeenCalledWith(
      'api/projects/1000',
      { title: 'TEST_PROJECT_TITLE' },
      'development'
    );
  });

  it('passes raw Task field keys without adding an extrAttr prefix', async () => {
    await client.put('Task', 87701, { taskField: 'A' }, 'development');
    expect(put).toHaveBeenCalledWith(
      'api/tasks/87701',
      { taskField: 'A' },
      'development'
    );
  });

  it('rejects invalid IDs before contacting the PM API', async () => {
    await expect(client.get('Project', -1, 'development'))
      .rejects.toThrow('Invalid Project ID');
    await expect(client.put('Task', 0, {}, 'development'))
      .rejects.toThrow('Invalid Task ID');
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects an invalid GET response', async () => {
    get.mockResolvedValue([]);
    await expect(client.get('Activity', 123, 'development'))
      .rejects.toThrow('Invalid Activity GET response');
  });
});
