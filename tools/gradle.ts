// Cross-platform Gradle wrapper launcher: `vite-node tools/gradle.ts <task...>`.
// Uses the wrapper's absolute path: cmd.exe may not search the current directory.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const androidDir = fileURLToPath(new URL('../android/', import.meta.url));
const win = process.platform === 'win32';
const wrapper = join(androidDir, win ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(win ? `"${wrapper}"` : wrapper, process.argv.slice(2), {
  cwd: androidDir,
  stdio: 'inherit',
  shell: win,
});
process.exit(result.status ?? 1);
