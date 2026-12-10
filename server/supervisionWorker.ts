import 'dotenv/config';
import { getDb } from './database.js';
import { runDailySupervisionCycle } from './supervision.js';

/**
 * Worker CLI independiente de la aplicación de escritorio (SIGED.exe).
 * Puede ejecutarse diariamente mediante Programador de Tareas de Windows o cron en el servidor central.
 */
async function main() {
  const force = process.argv.includes('--force');
  const db = getDb();
  const result = await runDailySupervisionCycle(db, {
    triggeredBy: 'Tarea Programada Independiente (CLI)',
    force,
  });
  console.log('[SIGED SUPERVISION]', JSON.stringify(result));
  process.exit(result.errores > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('[SIGED SUPERVISION] Error crítico:', err);
  process.exit(1);
});
