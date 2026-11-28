// Hashing and random codes for the desk server.
//
// Hidden details are never stored as readable text. Each accepted answer phrase is kept
// as HMAC-SHA256(pepper, phrase). The pepper is a server secret (env DESK_PEPPER), so
// even someone who copies the database cannot test guesses offline: every guess has to
// go through the server, where the attempt limits apply.
//
// Claim codes and verification tokens are random and stored only as SHA-256 hashes, so a
// leaked database does not leak usable codes.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Normalize } from "./normalize.mjs";

export class Secrets {
  /**
   * The pepper used when DESK_PEPPER is not set. Fine for local development only.
   * A deployed desk must set its own long random DESK_PEPPER.
   */
  static DEV_PEPPER = "dev-only-pepper-not-for-deployment";

  /**
   * Hash one answer phrase with the desk's pepper.
   *
   * :param pepper: The server secret.
   * :param phrase: The phrase; it is normalised first.
   * :return: A hex digest.
   */
  static hashPhrase(pepper, phrase) {
    // Word order doesn't matter: "broken zip" and "zip broken" hash the same.
    return createHmac("sha256", pepper).update(Normalize.wordSet(phrase)).digest("hex");
  }

  /**
   * Hash every word set of an answer, to look them up in a set of accepted hashes.
   *
   * :param pepper: The server secret.
   * :param answer: The claimant's answer as typed.
   * :return: A Set of hex digests.
   */
  static hashAnswer(pepper, answer) {
    const out = new Set();
    for (const phrase of Normalize.phrases(answer)) {
      out.add(Secrets.hashPhrase(pepper, phrase));
    }
    return out;
  }

  /**
   * A random URL-safe token, such as a verification token or a session id.
   *
   * :param bytes: How many random bytes.
   * :return: The token text.
   */
  static token(bytes = 24) {
    return randomBytes(bytes).toString("base64url");
  }

  /**
   * A short claim code a person can read out at a desk, like "K7QM-4XPA".
   * No 0/O or 1/I/L, so it is hard to misread. About 41 bits of randomness.
   *
   * :return: The code.
   */
  static claimCode() {
    const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    const bytes = randomBytes(8);
    let code = "";
    for (let i = 0; i < 8; i += 1) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }

  /**
   * SHA-256 of a code or token, for storage.
   *
   * :param value: The code or token.
   * :return: A hex digest.
   */
  static sha256(value) {
    return createHash("sha256").update(String(value).toUpperCase().replace(/[^A-Z0-9_-]/g, "")).digest("hex");
  }

  /**
   * SHA-256 of a value exactly as given (case and symbols kept), for passwords.
   *
   * :param value: The value.
   * :return: A hex digest.
   */
  static sha256Exact(value) {
    return createHash("sha256").update(String(value)).digest("hex");
  }

  /**
   * Compare two hex digests in constant time.
   *
   * :param a: A hex digest.
   * :param b: A hex digest.
   * :return: True when they are equal.
   */
  static sameHash(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
      return false;
    }
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  }
}
