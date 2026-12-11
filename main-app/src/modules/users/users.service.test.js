// Unit tests for the users service: register, login, forgot password and reset password.
// The database, the email queue, bcrypt and the token helpers are all faked,
// so each test decides what they return.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("./users.repository.js", () => ({ default: {
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
} }));

vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendWelcomeEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));

vi.mock("bcryptjs", () => ({ default: {
  hashSync: vi.fn(() => "dummy-hash"),
  hash: vi.fn(),
  compare: vi.fn(),
} }));

vi.mock("../../shared/utils/tokens.js", () => ({
  hashToken: vi.fn(),
  createResetToken: vi.fn(),
  signAccessToken: vi.fn(),
}));

import bcrypt from "bcryptjs";
import usersRepository from "./users.repository.js";
import {
  sendWelcomeEmail,
  sendPasswordResetEmail,
} from "../../shared/queue/emailQueue.js";
import {
  hashToken,
  createResetToken,
  signAccessToken,
} from "../../shared/utils/tokens.js";
import * as usersService from "./users.service.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("register", () => {
  it("creates the account with a hashed password and sends a welcome email", async () => {
    usersRepository.findOne.mockResolvedValue(null);
    bcrypt.hash.mockResolvedValue("hashed-pw");
    const created = { id: 1, name: "Ada", email: "ada@example.com" };
    usersRepository.create.mockResolvedValue(created);

    const result = await usersService.register({
      name: "Ada",
      email: "ada@example.com",
      password: "Password123",
    });

    expect(result).toEqual(created);
    // The plain password is never saved, only the hash
    expect(usersRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { name: "Ada", email: "ada@example.com", password: "hashed-pw" },
      }),
    );
    expect(sendWelcomeEmail).toHaveBeenCalledWith(created);
  });

  it("rejects an email that is already registered", async () => {
    usersRepository.findOne.mockResolvedValue({ id: 1 });

    await expect(
      usersService.register({
        name: "Ada",
        email: "ada@example.com",
        password: "Password123",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(usersRepository.create).not.toHaveBeenCalled();
    expect(sendWelcomeEmail).not.toHaveBeenCalled();
  });
});

describe("login", () => {
  it("returns a token and the user without the password", async () => {
    usersRepository.findOne.mockResolvedValue({
      id: 1,
      name: "Ada",
      email: "ada@example.com",
      password: "hashed-pw",
    });
    bcrypt.compare.mockResolvedValue(true);
    signAccessToken.mockReturnValue("jwt-token");

    const result = await usersService.login({
      email: "ada@example.com",
      password: "Password123",
    });

    expect(result.token).toBe("jwt-token");
    expect(result.user).toEqual({
      id: 1,
      name: "Ada",
      email: "ada@example.com",
    });
    expect(result.user.password).toBeUndefined();
  });

  it("rejects a wrong password", async () => {
    usersRepository.findOne.mockResolvedValue({
      id: 1,
      email: "ada@example.com",
      password: "hashed-pw",
    });
    bcrypt.compare.mockResolvedValue(false);

    await expect(
      usersService.login({ email: "ada@example.com", password: "wrong" }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(signAccessToken).not.toHaveBeenCalled();
  });

  it("rejects an unknown email with the same error as a wrong password", async () => {
    usersRepository.findOne.mockResolvedValue(null);
    bcrypt.compare.mockResolvedValue(false);

    await expect(
      usersService.login({ email: "nobody@example.com", password: "x" }),
    ).rejects.toMatchObject({ statusCode: 401, message: "Invalid credentials" });

    // The password is never checked when the email is unknown, but the error is the same
    expect(bcrypt.compare).toHaveBeenCalledWith("x", "dummy-hash");
  });
});

describe("forgotPassword", () => {
  it("saves the hashed token and sends the reset email", async () => {
    process.env.CLIENT_URL = "http://localhost:3000";
    const user = { id: 1, name: "Ada", email: "ada@example.com" };
    usersRepository.findOne.mockResolvedValue(user);
    const expiresAt = new Date("2030-01-01T00:00:00Z");
    createResetToken.mockReturnValue({
      rawToken: "raw-token",
      hashedToken: "hashed-token",
      expiresAt,
    });

    await usersService.forgotPassword({ email: "ada@example.com" });

    // The token is hashed before it is saved, so the link works once
    expect(usersRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        data: { resetToken: "hashed-token", resetTokenExpiry: expiresAt },
      }),
    );
    expect(sendPasswordResetEmail).toHaveBeenCalledWith(
      user,
      "http://localhost:3000/reset-password?token=raw-token",
    );
  });

  it("does nothing when the email is not registered", async () => {
    usersRepository.findOne.mockResolvedValue(null);

    const result = await usersService.forgotPassword({
      email: "nobody@example.com",
    });

    // Same quiet result either way, so nobody can find out which emails have accounts
    expect(result).toBeUndefined();
    expect(usersRepository.update).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });
});

describe("resetPassword", () => {
  it("saves the new password and clears the reset token", async () => {
    hashToken.mockReturnValue("hashed-token");
    usersRepository.findOne.mockResolvedValue({ id: 1 });
    bcrypt.hash.mockResolvedValue("new-hashed-pw");

    await usersService.resetPassword({
      token: "raw-token",
      password: "NewPassword123",
    });

    // The token from the link is hashed before it is looked up
    expect(usersRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ resetToken: "hashed-token" }),
      }),
    );
    // The link works once: the token is wiped after use
    expect(usersRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        data: {
          password: "new-hashed-pw",
          resetToken: null,
          resetTokenExpiry: null,
        },
      }),
    );
  });

  it("rejects an invalid or expired token", async () => {
    hashToken.mockReturnValue("hashed-token");
    usersRepository.findOne.mockResolvedValue(null);

    await expect(
      usersService.resetPassword({ token: "bad", password: "NewPassword123" }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(usersRepository.update).not.toHaveBeenCalled();
  });
});