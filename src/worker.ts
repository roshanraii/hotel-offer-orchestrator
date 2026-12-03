import { NativeConnection, Worker } from '@temporalio/worker';
import { config } from './config';
import { logger } from './logger';
import { retry } from './temporal/connect';
import * as activities from './temporal/activities';

async function main() {
  const connection = await retry('temporal', () => NativeConnection.connect({ address: config.temporalAddress }));
  const worker = await Worker.create({
    connection,
    namespace: config.temporalNamespace,
    taskQueue: config.taskQueue,
    workflowsPath: require.resolve('./temporal/workflows'),
    activities,
  });
  logger.info({ taskQueue: config.taskQueue }, 'worker started');
  await worker.run();
}

main().catch((err) => {
  logger.error({ err }, 'worker crashed');
  process.exit(1);
});
