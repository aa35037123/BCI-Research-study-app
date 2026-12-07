import { rmSync } from 'node:fs';
export default function teardown() {
  if (process.env.MOTOR_STUDY_E2E_CODES) rmSync(process.env.MOTOR_STUDY_E2E_CODES, { force: true });
}
