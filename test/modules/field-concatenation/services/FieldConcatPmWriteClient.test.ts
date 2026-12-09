import {
  FieldConcatPmWriteClient,
} from '../../../../modules/field-concatenation/services/FieldConcatPmWriteClient';

describe('FieldConcatPmWriteClient', () => {
  const get = jest.fn();
  const put = jest.fn();
  const client = new FieldConcatPmWriteClient({ get, put });

  beforeEach(() => jest.clearAllMocks());

  it('uses the Aprimo Project, Activity, and Task routes', async () => {
    get.mockResolvedValue({ data: { id: 1000 } });
    put.mockResolvedValue(undefined);

    await expect(client.get('Project', 1000, 'development'))
      .resolves.toEqual({ id: 1000 });
    await client.put('Activity', 700, { extrAttr50001: 'ABC' }, 'development');
    await client.put('Task', 800, { extrAttr50002: 'ABC' }, 'development');

    expect(get).toHaveBeenCalledWith('/api/projects/1000', 'development');
    expect(put).toHaveBeenCalledWith(
      '/api/activities/700', { extrAttr50001: 'ABC' }, 'development'
    );
    expect(put).toHaveBeenCalledWith(
      '/api/tasks/800', { extrAttr50002: 'ABC' }, 'development'
    );
  });

  it('rejects an invalid object ID', async () => {
    await expect(client.get('Task', 0, 'development'))
      .rejects.toThrow('Invalid Task ID');
  });
});
