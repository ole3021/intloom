import { workflow } from '@intloom/loom-sdk';
import { inputSchema, invocation } from './adapter.js';

export default workflow(inputSchema)
  .step('initializer', { exec: invocation('initializer'), input: { transform: (_, step) => step.input } })
  .step('foundation', { exec: invocation('foundation'), input: { transform: (_, step) => step.input } })
  .step('advanced', { exec: invocation('advanced'), input: { transform: (_, step) => step.input } })
  .step('hardening', { exec: invocation('hardening'), input: { transform: (_, step) => step.input } })
  .build();
