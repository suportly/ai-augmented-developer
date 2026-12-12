// Node >= 22.6 can load .ts natively and would bypass ts-node (breaking
// __dirname in specs); opt out there. Older Node rejects the flag.
const [major, minor] = process.versions.node.split('.').map(Number);
const nativeTs = major > 22 || (major === 22 && minor >= 6);

module.exports = {
  extension: ['ts'],
  spec: 'test/unit/**/*.spec.ts',
  require: ['ts-node/register'],
  // Specs that spawn subprocesses (syncVendor, vendorDrift) take 300-840 ms each and
  // intermittently exceeded the 2000 ms default on a loaded machine.
  timeout: 10000,
  ...(nativeTs ? { 'node-option': ['no-experimental-strip-types'] } : {}),
};
