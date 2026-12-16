// The dashboard at `/` (BOB-50): what it derives from what was read. Pure: no
// React, no database. The rule is the screens' one (contract §5): a figure
// with no row is never painted as 0.
import { BOBEE_URL_VAR } from './bobee.ts'

type Env = Record<string, string | undefined>

// The bee opens BObee only where the box has its service configured.
export const bobeeConfigured = (env: Env = process.env) => !!env[BOBEE_URL_VAR]
