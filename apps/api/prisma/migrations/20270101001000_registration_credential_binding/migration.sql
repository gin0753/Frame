-- Preserve the credential snapshot across the mailbox-proof exchange. Older
-- grants (if any) deliberately cannot complete; requesting a fresh link binds
-- them to the current credential without modifying account data.
ALTER TABLE "RegistrationTransaction" ADD COLUMN "credentialDigest" CHAR(64) NOT NULL DEFAULT '';
ALTER TABLE "RegistrationTransaction" ALTER COLUMN "credentialDigest" DROP DEFAULT;
