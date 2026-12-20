import { createHash, randomUUID } from "node:crypto";
import { LoomError } from "../../errors.ts";
import type { SecretEntry } from "../credentials.ts";
import type { ProviderSession } from "../transport.ts";
import { listAccountModels } from "./models.ts";
import { renew, revoke, signIn, type Registration } from "./oauth.ts";

export function subscriptionSession(
  storage: {
    host(): SecretEntry;
    read(): Registration | undefined;
    save(value: Registration): void;
  },
  openBrowser?: (url: URL) => Promise<void>,
) {
  return {
    models: listAccountModels,
    session(): ProviderSession {
      const registration = storage.read();
      if (!registration?.session) return { status: "required" };
      // Older registrations lack loginId until their next successful sign-in.
      const { clientId, subject, loginId } = registration;
      const accountKey = createHash("sha256")
        .update(JSON.stringify([clientId, subject, loginId]))
        .digest("hex");
      return { status: "authorized", accountKey };
    },
    async login() {
      const host = storage.host();
      let hostId = host.getPassword();
      if (!hostId) {
        hostId = `urn:uuid:${randomUUID()}`;
        host.setPassword(hostId);
      }
      const registration = await signIn(hostId, storage.read(), openBrowser);
      storage.save(registration);
    },
    async logout() {
      const registration = storage.read();
      if (!registration) return;
      const revoked = await revoke(registration);
      // ChatGPT binds each client registration to a single verified subject.
      storage.save({
        clientId: registration.clientId,
        subject: registration.subject,
      });
      if (!revoked)
        throw new LoomError(
          "authorization",
          "Signed out locally. Remote revocation was not confirmed. Disconnect the app in ChatGPT Settings.",
        );
    },
    async token() {
      const registration = storage.read();
      if (!registration?.session)
        throw new LoomError(
          "authorization",
          "Authorize this Provider instance before use",
        );
      if (registration.session.expires < Date.now() + 60000) {
        registration.session = await renew(registration);
        storage.save(registration);
      }
      return registration.session.access;
    },
  };
}
