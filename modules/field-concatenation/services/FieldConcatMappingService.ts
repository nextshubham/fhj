import logger from '../../../utils/logger';
import { FieldConcatMappingRepository } from '../repositories/FieldConcatMappingRepository';

export interface FieldConcatMappingContext {
  correlationId: string;
  fieldId: string;
  objectType: string;
}

export class FieldConcatMappingService {
  public static async resolve(
    actualType: string,
    actualValue: string,
    context: FieldConcatMappingContext
  ): Promise<string> {
    const startedAt = Date.now();
    const logContext = { ...context, actualType, stage: 'MAPPING_SHEET' };

    logger.info({
      msg: 'FCU mapping-sheet lookup started',
      options: logContext,
    });

    try {
      const mappedValue = await FieldConcatMappingRepository.findMappedValue(
        actualType,
        actualValue
      );
      const usedFallback = mappedValue === null || mappedValue === '';

      logger.info({
        msg: 'FCU mapping-sheet lookup completed',
        options: {
          ...logContext,
          outcome: usedFallback ? 'FALLBACK_NP' : 'FOUND',
          durationMs: Date.now() - startedAt,
        },
      });

      return usedFallback ? 'NP' : mappedValue;
    } catch (error) {
      logger.error({
        msg: 'FCU mapping-sheet lookup failed',
        options: {
          ...logContext,
          durationMs: Date.now() - startedAt,
          error: error instanceof Error ? error.message : String(error),
        },
      });

      throw new Error('Mapping sheet lookup failed');
    }
  }
}
