import { integrationsEnabled } from '../src/integrations/integrations-enabled';

const L = '/Applications/LocalScribe.app/Contents/Resources/cli/localscribe';

describe('integrationsEnabled', () => {
  it('enabled on loopback with launcher', () => {
    expect(integrationsEnabled({ HOST: '127.0.0.1', LOCALSCRIBE_CLI_LAUNCHER: L })).toBe(true);
  });
  it('disabled without launcher', () => {
    expect(integrationsEnabled({ HOST: '127.0.0.1' })).toBe(false);
    expect(integrationsEnabled({ HOST: '127.0.0.1', LOCALSCRIBE_CLI_LAUNCHER: '' })).toBe(false);
  });
  it('disabled on 0.0.0.0', () => {
    expect(integrationsEnabled({ HOST: '0.0.0.0', LOCALSCRIBE_CLI_LAUNCHER: L })).toBe(false);
  });
});
