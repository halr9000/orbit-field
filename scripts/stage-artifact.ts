import { copyFileSync, existsSync, readFileSync } from 'node:fs';

const [reportPath, destination] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportPath, 'utf8').trim().split('\n').at(-1)!);
if (typeof report.path !== 'string' || !existsSync(report.path)) {
  throw new Error(report.error ?? 'Exact did not report an existing build artifact.');
}
if (destination) copyFileSync(report.path, destination);
else console.log(report.path);
