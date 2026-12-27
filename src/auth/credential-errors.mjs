export class CredentialStateError extends Error {}

// No local identity available for discovery. Never use this for a rejected
// grant, an interrupted rotation, or a failed request to Swarm.
export class LocalAccessUnavailable extends CredentialStateError {}
