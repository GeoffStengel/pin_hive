import manifest from "./kubo-compatibility.json" with { type: "json" };

// An exact qualified release opts into each capability independently.
export function kuboCompatibility(version, isolatedFixture = false) {
  if (typeof version !== "string" || !Object.hasOwn(manifest.versions, version)) return;
  const entry = manifest.versions[version];
  if (version === "0.36.0" && isolatedFixture === true) {
    return { ...entry, connectRead: true, terminalRead: true, terminalWrite: true };
  }
  if (entry.profile === "desktop-rpc-v1") return entry;
}
