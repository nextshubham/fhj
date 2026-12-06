import { getPostgresPool } from '../../../database/postgresPool';

type MappingRow = {
  mapped_value: string | null;
};

export class FieldConcatMappingRepository {
  public static async findMappedValue(
    actualType: string,
    actualValue: string
  ): Promise<string | null> {
    const result = await getPostgresPool().query<MappingRow>(
      `
        SELECT mapped_value
        FROM public.field_concatenation_attachment_data_mapping
        WHERE actual_type = $1
          AND actual_value = $2
        ORDER BY id
        LIMIT 1
      `,
      [actualType, actualValue]
    );

    return result.rows[0]?.mapped_value ?? null;
  }
}
