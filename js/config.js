/* START: Application configuration */
export const APP_VERSION = "0.9.30";
// Set to { name, wallet, checkpoint } only after verifying all three public values out of band.
export const FOUNDING_PUBLICATION_SOURCE = {
  name: "k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey",
  wallet: "0xd406056470a454513946B05980E330AA3822C0cf",
  checkpoint: "bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia"
};
// Configure { name, fingerprint, checkpoint, sequence, schema } only after reviewing the
// dedicated audit stream and authenticating its public verifier and checkpoint out of band.
export const PRESERVATION_AUDIT_SOURCE = null;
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
