/* START: Application configuration */
export const APP_VERSION = "0.9.31";
// Set to { name, wallet, checkpoint } only after verifying all three public values out of band.
export const FOUNDING_PUBLICATION_SOURCE = {
  name: "k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey",
  wallet: "0xd406056470a454513946B05980E330AA3822C0cf",
  checkpoint: "bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia"
};
// Configure { name, fingerprint, checkpoint, sequence, schema } only after reviewing the
// dedicated audit stream and authenticating its public verifier and checkpoint out of band.
export const PRESERVATION_AUDIT_SOURCE = null;
// A reviewed { name, fingerprint, checkpoint, sequence, schema, text } can bootstrap from exact signed bytes.
export const PRESERVATION_AUDIT_SNAPSHOT = {
  "name": "k51qzi5uqu5dhpc3requmaqtpgqm4x58ju9ahhh1f45s9bjki9iuirmtcxzzqt",
  "checkpoint": "bafkreihu6ffybzarpdespodpkghqynfkzfrq4mcfa2bv6fyexuzwpxrqre",
  "sequence": 2,
  "schema": "pinhive-preservation-audit-v2",
  "fingerprint": "d98b72e7d5e36c281bec0519b04d48abb6d3fbc37f51579feb2dfd4a514332e9",
  "text": "{\"payload\":\"eyJzY2hlbWEiOiJwaW5oaXZlLXByZXNlcnZhdGlvbi1hdWRpdC12MiIsImZyZXNobmVzc1NlY29uZHMiOjg2NDAwLCJjb21wbGV0ZSI6dHJ1ZSwic2VxdWVuY2UiOjIsImlzc3VlZEF0IjoxNzk2ODc3MDAyLCJjb3BpZXMiOlt7InBhcnRpY2lwYW50IjoiOTRlNjZjMWUxMWVhNDc3ZGRmNzU1MzE2MWYyYTU1NDQiLCJjaWQiOiJiYWZrcmVpZHljZ3JvNXlleWxvbWxlcWt0M2I3eWJzbm95ZmJybmN3NDQzaTNzMmYzbXVvZGNheTRtcSIsImJ5dGVzIjo1MSwib2JzZXJ2ZWRBdCI6MTc5Njg3NzAwMX0seyJwYXJ0aWNpcGFudCI6IjY5NjE4YWQ0MGQ0YTg1OTJkYzg2OWM0Yzg1NGM0YjBmIiwiY2lkIjoiYmFma3JlaWR5Y2dybzV5ZXlsb21sZXFrdDNiN3lic25veWZicm5jdzQ0M2kzczJmM211b2RjYXk0bXEiLCJieXRlcyI6NTEsIm9ic2VydmVkQXQiOjE3OTY4NzcwMDJ9XX0\",\"key\":\"MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEt3hsxP6RPreYZmLr8g8O5Lm4Ow46Ozsrv08iZeSYprtzeaBczBCdtMVm5KE773JH_PohG2lByBYJj5nze4hC9g\",\"signature\":\"cpDza1tVADb40ofoLhgXsxckBETLYjySkaYwhj3jNU42hh7O0aj_u2IzCY3hR9Nqo5GNsuc_KMlS2icDPtWh_A\"}"
};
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
