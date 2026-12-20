/** Used until a physical scanner is chosen and configured. Never reports "ready". */
export function createNoScanner() {
  return {
    id: 'none',
    simulated: false,
    capabilities: { reportsPresence: false, reportsRemoval: false, providesConfidence: false, multiFrame: false },
    start(emit) {
      emit({ type: 'status', online: false, label: 'No scanner configured', tone: 'off' });
    },
    stop() {},
  };
}
