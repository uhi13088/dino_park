import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    // The local Docker database can be slow to resume. Several first-load
    // requests serialize on the same park lock, including the opening action.
    const local = process.env.NODE_ENV === 'development';
    super({
      log: local ? ['warn', 'error'] : ['error'],
      ...(local && { transactionOptions: { maxWait: 10_000, timeout: 20_000 } }),
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * 트랜잭션 헬퍼
   */
  async executeTransaction<T>(
    fn: (
      prisma: Omit<
        PrismaClient,
        '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
      >,
    ) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(fn);
  }
}
