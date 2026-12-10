import 'dotenv/config';
import { closeDb, getDb } from './database.js';
import { runDailySupervisionCycle } from './supervision.js';

/**
 * Worker CLI independiente del servidor web local de SIGED.
 * Puede ejecutarse diariamente mediante Programador de Tareas de Windows (Ejecutar-Supervision-Diaria.bat).
 */
async function main() {
  const force = process.argv.includes('--force');
  const db = getDb();
  try {
    const result = await runDailySupervisionCycle(db, {
      triggeredBy: 'Tarea Programada Independiente (CLI)',
      force,
    });
    console.log('[SIGED SUPERVISION]', JSON.stringify(result));
    process.exitCode = result.errores > 0 ? 1 : 0;
  } finally {
    closeDb();
  }
}

main().catch((err) => {
  console.error('[SIGED SUPERVISION] Error crítico:', err);
  closeDb();
  process.exit(1);
});

