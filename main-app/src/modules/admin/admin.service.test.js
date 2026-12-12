// Unit tests for the admin service: inviting an admin, accepting an invite and listing all orders.
// The database, the email queue and the other repositories are faked, so no real service is called.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("../../shared/config/db.js", () => ({ default: {
  $transaction: vi.fn(),
} }));

vi.mock("../users/users.repository.js", () => ({ default: {
  findOne: vi.fn(),
  create: vi.fn(),
} }));

vi.mock("../orders/orders.repository.js", () => ({ default: {
  findMany: vi.fn(),
} }));

vi.mock("./admin.repository.js", () => ({ default: {
  findOne: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
} }));

// The email is faked, so no email job is added to Redis
vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendAdminInviteEmail: vi.fn(),
}));

import bcrypt from "bcryptjs";
import prisma from "../../shared/config/db.js";
import usersRepository from "../users/users.repository.js";
import ordersRepository from "../orders/orders.repository.js";
import invitesRepository from "./admin.repository.js";
import { sendAdminInviteEmail } from "../../shared/queue/emailQueue.js";
import { hashToken } from "../../shared/utils/tokens.js";
import * as adminService from "./admin.service.js";

beforeEach(() => {
  vi.clearAllMocks();

  // The fake transaction runs the code inside it straight away
  prisma.$transaction.mockImplementation((callback) => callback({}));

  process.env.CLIENT_URL = "https://shop.example.com";
});

describe("inviteAdmin", () => {
  it("saves the invite and emails the link", async () => {
    usersRepository.findOne.mockResolvedValue(null);
    invitesRepository.create.mockResolvedValue({ id: 1 });

    await adminService.inviteAdmin(1, { email: "new@example.com" });

    // The invite is saved for this email, made by the super admin with ID 1
    const { data } = invitesRepository.create.mock.calls[0][0];
    expect(data.email).toBe("new@example.com");
    expect(data.invitedById).toBe(1);
    expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // The email carries the invite link
    expect(sendAdminInviteEmail).toHaveBeenCalledWith(
      "new@example.com",
      expect.stringContaining("https://shop.example.com/accept-invite?token="),
    );
  });

  it("stores only a hash of the token, never the token itself", async () => {
    usersRepository.findOne.mockResolvedValue(null);
    invitesRepository.create.mockResolvedValue({ id: 1 });

    await adminService.inviteAdmin(1, { email: "new@example.com" });

    // The token in the email is hashed before it is saved, like the password reset token
    const { data } = invitesRepository.create.mock.calls[0][0];
    const link = sendAdminInviteEmail.mock.calls[0][1];
    const rawToken = link.split("token=")[1];
    expect(data.tokenHash).toBe(hashToken(rawToken));
    expect(data.tokenHash).not.toBe(rawToken);
  });

  it("replaces an older invite sent to the same email", async () => {
    usersRepository.findOne.mockResolvedValue(null);
    invitesRepository.create.mockResolvedValue({ id: 2 });

    await adminService.inviteAdmin(1, { email: "new@example.com" });

    // The old invite is deleted first, so the old link stops working
    expect(invitesRepository.deleteMany).toHaveBeenCalledWith({
      where: { email: "new@example.com" },
    });
  });

  it("refuses an email that already has an account", async () => {
    usersRepository.findOne.mockResolvedValue({ id: 9 });

    const error = await adminService
      .inviteAdmin(1, { email: "taken@example.com" })
      .catch((err) => err);

    // An existing account gives a 409, and nothing is saved or emailed
    expect(error.statusCode).toBe(409);
    expect(invitesRepository.create).not.toHaveBeenCalled();
    expect(sendAdminInviteEmail).not.toHaveBeenCalled();
  });
});

describe("acceptInvite", () => {
  const input = { token: "a".repeat(64), name: "Ada", password: "StrongPass123" };

  it("creates the admin account with the role from the invite", async () => {
    invitesRepository.findOne.mockResolvedValueOnce({
      id: 5,
      email: "new@example.com",
      roleName: "admin",
    });
    usersRepository.findOne.mockResolvedValue(null);
    usersRepository.create.mockResolvedValue({ id: 20, roleName: "admin" });

    const admin = await adminService.acceptInvite(input);

    expect(admin).toEqual({ id: 20, roleName: "admin" });
    // The account uses the email and role from the invite, not from the request
    const { data } = usersRepository.create.mock.calls[0][0];
    expect(data.email).toBe("new@example.com");
    expect(data.roleName).toBe("admin");
    expect(data.name).toBe("Ada");
  });

  it("saves a hashed password, not the plain one", async () => {
    invitesRepository.findOne.mockResolvedValueOnce({
      id: 5,
      email: "new@example.com",
      roleName: "admin",
    });
    usersRepository.findOne.mockResolvedValue(null);
    usersRepository.create.mockResolvedValue({ id: 20 });

    await adminService.acceptInvite(input);

    // The saved password is a hash that matches the real password
    const { data } = usersRepository.create.mock.calls[0][0];
    expect(data.password).not.toBe("StrongPass123");
    expect(await bcrypt.compare("StrongPass123", data.password)).toBe(true);
  });

  it("looks the invite up by the token hash and only while it has not expired", async () => {
    invitesRepository.findOne.mockResolvedValueOnce({
      id: 5,
      email: "new@example.com",
      roleName: "admin",
    });
    usersRepository.findOne.mockResolvedValue(null);
    usersRepository.create.mockResolvedValue({ id: 20 });

    await adminService.acceptInvite(input);

    // The raw token is hashed before the lookup, and expired invites are not found
    const { where } = invitesRepository.findOne.mock.calls[0][0];
    expect(where.tokenHash).toBe(hashToken(input.token));
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
  });

  it("uses up the invite so the link works only once", async () => {
    invitesRepository.findOne.mockResolvedValueOnce({
      id: 5,
      email: "new@example.com",
      roleName: "admin",
    });
    usersRepository.findOne.mockResolvedValue(null);
    usersRepository.create.mockResolvedValue({ id: 20 });

    await adminService.acceptInvite(input);

    // The invite with ID 5 is deleted in the same step that creates the account
    expect(invitesRepository.delete).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 5 } }),
      expect.anything(),
    );
  });

  it("refuses a token that is wrong, used or expired", async () => {
    invitesRepository.findOne.mockResolvedValue(null);

    const error = await adminService.acceptInvite(input).catch((err) => err);

    // No invite found gives a 400, and no account is created
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Invite link is invalid or has expired");
    expect(usersRepository.create).not.toHaveBeenCalled();
  });

  it("refuses when the email got an account after the invite was sent", async () => {
    invitesRepository.findOne.mockResolvedValueOnce({
      id: 5,
      email: "new@example.com",
      roleName: "admin",
    });
    usersRepository.findOne.mockResolvedValue({ id: 9 });

    const error = await adminService.acceptInvite(input).catch((err) => err);

    // A second account for the same email is refused with a 409
    expect(error.statusCode).toBe(409);
    expect(usersRepository.create).not.toHaveBeenCalled();
  });
});

describe("getAllOrders", () => {
  it("returns every user's orders, newest first", async () => {
    ordersRepository.findMany.mockResolvedValue([{ id: 2 }, { id: 1 }]);

    const orders = await adminService.getAllOrders();

    expect(orders).toEqual([{ id: 2 }, { id: 1 }]);
    // No user filter, so every customer's orders are included
    expect(ordersRepository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: undefined,
        orderBy: { createdAt: "desc" },
      }),
    );
  });

  it("only returns orders with the given status when a status is sent", async () => {
    ordersRepository.findMany.mockResolvedValue([{ id: 2 }]);

    await adminService.getAllOrders({ status: "paid" });

    // The status is passed to the database as a filter
    expect(ordersRepository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "paid" } }),
    );
  });
});