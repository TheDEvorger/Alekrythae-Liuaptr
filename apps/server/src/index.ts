import { ConfigError, loadConfig } from './config';
import { buildApp } from './app';
import { sharingStatusSchema } from './sharing';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`\n[Alekrythae-Liuaptr] ${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }

  if (process.send && config.teacher.localLaunch) {
    config.sharing = { state: 'preparing' };
    process.on('message', (message) => {
      const status = sharingStatusSchema.safeParse(message);
      if (status.success) config.sharing = status.data;
    });
  }

  const { app } = await buildApp(config);
  for (const warning of config.warnings) app.log.warn(warning);

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  // Closing the launcher also closes its server, including after a forced window close.
  if (process.send) process.once('disconnect', () => void shutdown('launcher disconnected'));

  await app.listen({ host: config.host, port: config.port });
}

void main();
