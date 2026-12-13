// expo-file-system, expo-asset, expo-audio: nothing on the simulator's path should use them.
// Anything that does stops the run, so a gap is found instead of hidden.
const fail = (what) => {
  throw new Error(`${what} is not available in the simulator (phone files / audio). Add a fake for the code that reached it.`);
};
const handler = (name) => ({
  get: (_t, prop) => (prop === Symbol.toPrimitive || prop === 'then' ? undefined : fail(`${name}.${String(prop)}`)),
  construct: () => fail(`new ${name}`),
  apply: () => fail(`${name}()`),
});
const thing = (name) => new Proxy(function () {}, handler(name));
export const File = thing('File');
export const Directory = thing('Directory');
export const Paths = thing('Paths');
export const Asset = thing('Asset');
export const setAudioModeAsync = thing('setAudioModeAsync');
export const createAudioPlayer = thing('createAudioPlayer');
export default thing('module');
