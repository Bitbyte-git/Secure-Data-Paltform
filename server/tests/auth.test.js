import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "../src/utils/jwt.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";

describe("Authentication utilities", () => {
  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("Str0ngP@ssword!");
    assert.notEqual(hash, "Str0ngP@ssword!");
    assert.equal(await verifyPassword("Str0ngP@ssword!", hash), true);
    assert.equal(await verifyPassword("WrongPassword", hash), false);
  });

  it("signs and verifies access and refresh JWTs", () => {
    const mockUser = {
      _id: "507f1f77bcf86cd799439011",
      email: "admin@example.com",
      role: "admin",
    };

    const sessionId = "507f1f77bcf86cd799439012";
    const access = signAccessToken(mockUser, sessionId);
    const decodedAccess = verifyAccessToken(access);
    assert.equal(decodedAccess.sub, mockUser._id);
    assert.equal(decodedAccess.sid, sessionId);
    assert.equal(decodedAccess.role, "admin");

    const refresh = signRefreshToken(mockUser);
    const decodedRefresh = verifyRefreshToken(refresh);
    assert.equal(decodedRefresh.sub, mockUser._id);
    assert.equal(decodedRefresh.type, "refresh");
    assert.equal(hashToken(refresh).length, 64);
  });
});
