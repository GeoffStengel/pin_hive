/* START: Application configuration */
export const APP_CONFIG = Object.freeze({
  catalogStorageKey: "pinhive-catalog-v1",
  requestStorageKey: "pinhive-requests-v2",
  preferencesStorageKey: "pinhive-preferences-v2",
  legacyPreferencesStorageKey: "pinhive-preferences-v1",
  maximumCidSizeMb: 100,
  defaultStorageMb: 250
});

export const MOOP_CONFIG = Object.freeze({
  chainId: 1,
  tokenAddress: "0x75965be2a4c8ba0e9003a512c1914b71e4101ef0",
  minimumTokens: 1n,
  decimals: 18
});
/* END: Application configuration */
